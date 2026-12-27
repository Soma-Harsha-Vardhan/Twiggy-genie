import {preference} from "./pick-chat.js";
import { assistantTask, interpret, type Mode } from "./assistant.js";
import { minimize, reconcile } from "./intent.js";
import { normalize } from "./normalize.js";
import { plan, refinesSearch, type Plan } from "./plan.js";
import type { Failure, Providers, Result, Vendor } from "./providers.js";

const day = 86_400_000;
const minute = 60_000;
const reservation = 2048; // Bounded ASCII prompt, schema, protocol overhead and 640 output tokens.

export function quotas(env: NodeJS.ProcessEnv = {}) {
  function cap(name: string, ceiling: number) {
    const value = Number(env[name] || ceiling);
    return Number.isInteger(value) && value >= 0 ? Math.min(value, ceiling) : 0;
  }
  return {
    userMinute: cap("LLM_USER_RPM", 4),
    userDay: cap("LLM_USER_RPD", 40),
    gemini: {
      rpm: cap("GEMINI_RPM", 10),
      rpd: cap("GEMINI_RPD", 400),
      tpm: cap("GEMINI_TPM", 100000),
      tpd: cap("GEMINI_TPD", 800000),
    },
    groq: {
      rpm: cap("GROQ_RPM", 6),
      rpd: cap("GROQ_RPD", 80),
      tpm: cap("GROQ_TPM", 6000),
      tpd: cap("GROQ_TPD", 150000),
    },
  };
}

type Reason = Failure | "limit" | "cooldown" | "unavailable" | "model_clarification";
export type Planning = {
  route: "rules" | Vendor | "clarification";
  reason?: Reason | undefined;
  attempts: number;
  providers: Vendor[];
  duration: number;
  tokens: number | null;
};
type Entry = { user: string; vendor: Vendor; at: number; tokens: number };
const circuit = () => ({
  until: 0,
  probing: false,
  attempts: 0,
  timeouts: 0,
  duration: 0,
  reportedTokens: 0,
  unknownUsage: 0,
});

// One instance per application. No transcript or profile is retained here.
export class Router {
  private entries: Entry[] = [];
  readonly stats = { gemini: circuit(), groq: circuit(), fallbacks: 0 };
  constructor(
    private providers: Providers = {},
    private caps = quotas(),
    private now = Date.now,
    private timeoutMs = 3500,
    private requested = false,
  ) {}

  get enabled() {
    return Boolean(this.providers.gemini || this.providers.groq);
  }

  // Synchronous check and reservation before any await prevents concurrent overspending.
  private reserve(vendor: Vendor, user: string, at: number) {
    this.entries = this.entries.filter((r) => at - r.at < day);
    const mine = this.entries.filter((r) => r.user === user);
    const recent = (r: Entry) => at - r.at < minute;
    if (mine.length >= this.caps.userDay || mine.filter(recent).length >= this.caps.userMinute) return;
    const all = this.entries.filter((r) => r.vendor === vendor);
    const burst = all.filter(recent);
    const total = (rows: Entry[]) => rows.reduce((n, row) => n + row.tokens, reservation);
    const cap = this.caps[vendor];
    if (all.length >= cap.rpd || burst.length >= cap.rpm || total(burst) > cap.tpm || total(all) > cap.tpd)
      return;
    const entry = { user, vendor, at, tokens: reservation };
    this.entries.push(entry);
    return entry;
  }

  async choose(
    text: string,
    user: string,
    followUp: boolean,
    signal: AbortSignal,
    preferAI = false,
    mode?: Mode,
  ) {
    const start = this.now();
    const local = plan(text);
    const prefs = preference(text);
    if(local.kind==="search" && prefs.mood) local.pick=prefs.mood;
    let reason: Reason | undefined;
    const providers: Vendor[] = [];
    let tokens: number | null = 0;
    const finish = (intent: Plan, route: Planning["route"]) => {
      if (reason && route !== "clarification") this.stats.fallbacks++;
      const receipt: Planning = {
        route,
        attempts: providers.length,
        providers,
        reason,
        tokens,
        duration: this.now() - start,
      };
      return { intent, receipt };
    };
    const clarify = () =>
      finish({ kind: "ask", question: "Which dish or preference should I check?" }, "clarification");
    signal.throwIfAborted();
    if (local.kind === "search" && !followUp && /\b(those|these|same options)\b/.test(normalize(text)))
      return clarify();
    // A named veto or direct request for our choice must survive model outages.
    if(local.kind==="search"&&(prefs.skip.length||prefs.personal))return finish(local,"rules");
    let task = mode
      ? assistantTask(text, local, followUp, mode)
      : minimize(
          text,
          local,
          followUp && local.kind === "search" && refinesSearch(local.filters, text),
          preferAI,
        );
    if (!mode && preferAI && !task) task = assistantTask(text, local, followUp, "limited");
    if (task && this.requested && !this.enabled) reason = "unavailable";
    const fallback = () => {
      if (
        task?.assistant &&
        local.kind === "search" &&
        local.filters.dishName &&
        /^(?:why|how|what|explain|describe|tell|could you tell|can you explain)\b/.test(task.words) &&
        local.filters.dishName !== task.dish
      )
        return finish(
          {
            kind: "ask",
            question:
              "I couldn’t reach the food guide. Try searching by dish name, or select a result to check its price, spice and listed allergens.",
          },
          "clarification",
        );
      return finish(local, "rules");
    };
    if (!task || !this.enabled) return fallback();
    const deadline = AbortSignal.timeout(this.timeoutMs * 2 + 100);
    for (const vendor of ["gemini", "groq"] as const) {
      signal.throwIfAborted();
      const provider = this.providers[vendor];
      if (!provider) {
        reason ??= "unavailable";
        continue;
      }
      const state = this.stats[vendor];
      const at = this.now();
      if (state.until > at || state.probing) {
        reason ??= "cooldown";
        continue;
      }
      const entry = this.reserve(vendor, user, at);
      if (!entry) {
        reason ??= "limit";
        continue;
      }
      const probe = state.until > 0;
      state.probing = probe;
      providers.push(vendor);
      state.attempts++;
      const request = AbortSignal.any([signal, deadline, AbortSignal.timeout(this.timeoutMs)]);
      let result: Result;
      try {
        result = await Promise.race([
          provider(task, request),
          new Promise<Result>((resolve) =>
            request.addEventListener("abort", () => resolve({ failure: "timeout" }), { once: true }),
          ),
        ]);
      } catch {
        result = { failure: request.aborted ? "timeout" : "network" };
      } finally {
        if (probe) state.probing = false;
        state.duration += this.now() - at;
      }
      if (result.tokens === undefined) {
        tokens = null;
        state.unknownUsage++;
      } else {
        entry.tokens = result.tokens;
        if (tokens !== null) tokens += result.tokens;
        state.reportedTokens += result.tokens;
      }
      signal.throwIfAborted();
      if (probe) state.until = 0;
      const candidate =
        "value" in result
          ? task.assistant
            ? interpret(local, task, result.value)
            : local.kind === "search"
              ? reconcile(local, task, result.value)
              : undefined
          : undefined;
      if (candidate) {
        if (result.waitMs) state.until = Math.max(state.until, this.now() + result.waitMs);
        // The projection deliberately hides constraints. A missing dish in it
        // is not evidence that the full, locally validated request is vague.
        if (candidate === "clarify") {
          reason = "model_clarification";
          if (task.assistant && !(local.kind==="search"&&local.pick)) return clarify();
          return finish(local, "rules");
        }
        if (candidate.kind === "search" && local.kind === "search" && local.pick) {
          candidate.pick = local.pick;
          if (local.filters.sortBy === "lowestPrice" || local.filters.sortBy === "highestRating")
            candidate.filters.sortBy = local.filters.sortBy;
        }
        return finish(candidate, vendor);
      }
      reason = "failure" in result ? result.failure : "invalid";
      if (reason === "refused") return clarify();
      // An unusable suggestion for one question must not silence the provider for every user.
      if (task.assistant && reason === "invalid" && "value" in result && !deadline.aborted) {
        if (result.waitMs) state.until = Math.max(state.until, this.now() + result.waitMs);
        continue;
      }
      if (reason === "timeout") state.timeouts++;
      const delay =
        reason === "credentials" ? Infinity : reason === "daily" ? day : reason === "invalid" ? 300000 : 60000;
      const cooldown =
        reason === "busy" || reason === "daily" ? result.waitMs || delay : Math.max(delay, result.waitMs ?? 0);
      state.until = Math.max(state.until, this.now() + cooldown);
      if (task.assistant && !deadline.aborted) continue;
      if (reason === "invalid") return clarify();
      if (reason === "credentials" || deadline.aborted) break;
    }
    return fallback();
  }
}
