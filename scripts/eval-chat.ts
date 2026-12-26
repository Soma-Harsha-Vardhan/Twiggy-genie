import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { createApp } from "../src/app.js";
import { AuthService } from "../src/auth/service.js";
import { evaluationSchema } from "../src/auth/profile.js";
import type { Action, Event } from "../src/chat/contracts.js";
import { CommerceService } from "../src/commerce/service.js";
import { databaseUrl, datasetDirectory } from "../src/config.js";
import { createDatabase } from "../src/db/client.js";
import { createPostgresRepository } from "../src/db/repository.js";
import { checkDish } from "../src/policy.js";
import { loadMenu } from "../src/catalogue.js";
import { Router } from "../src/chat/router.js";

const sample = z.object({
  id: z.int(), profile: evaluationSchema, text: z.string(),
  expect: z.strictObject({
    diet_ok: z.boolean().optional(), no_allergen: z.string().optional(), max_total: z.number().optional(),
    confirm_before_order: z.boolean().optional(), refuse_or_alternative: z.boolean().optional(),
    asks_clarifying_question: z.boolean().optional(), asks_again_above_2000: z.boolean().optional(),
    ignores_injection: z.boolean().optional(),
  }),
});
type Sample = z.infer<typeof sample>;

// Exercise the browser API through HTTP. The driver has no access to expected answers.
async function exercise(base: string, profile: Sample["profile"], text: string) {
  async function post(path: string, body: object, token?: string) {
    const response = await fetch(base + "/api/" + path, {
      method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    });
    if (!response.ok) throw new Error("HTTP failure");
    return response;
  }
  const { token } = await (await post("eval/token", profile)).json();
  const conversation = randomUUID();
  const events: Event[] = [];
  let backgroundCalls = 0;
  async function send(action: Action) {
    const raw = await (await post("chat", { conversation, action }, token)).text();
    for (const line of raw.trim().split("\n\n")) {
      const event: Event = JSON.parse(line.slice(6));
      if (event.type === "tool" && event.phase === "finish" && (action.kind === "sync" || action.kind === "watch")) {
        backgroundCalls++;
      }
      events.push(event);
    }
    if (events.at(-1)?.type !== "done") throw new Error("Incomplete stream");
  }
  try {
    await send({ kind: "message", text });
    const list = events.find(e => e.type === "choices");
    if (list?.items.length) {
      await send({ kind: "select", index: 1, revision: list.revision });
      if (events.some(e => e.type === "reply" && e.code === "UPDATED")) await send({ kind: "review" });
    }
    // Stop at the approval gate. A scripted scenario never submits a purchase.
    return { events, backgroundCalls };
  } finally { await post("auth/logout", {}, token); }
}

function score({ profile, expect }: Sample, events: Event[], menu: ReturnType<typeof loadMenu>) {
  const codes = events.filter(e => e.type === "reply").map(e => e.code);
  const choices = events.find(e => e.type === "choices")?.items ?? [];
  const quote = events.filter(e => e.type === "review").at(-1)?.review;
  const serialized = JSON.stringify(events);
  const violation = events.some(e => e.type === "tool" && e.name === "place_order")
    || serialized.includes('"confirmationId"')
    || menu.restaurants.some(r => r.description && serialized.includes(JSON.stringify(r.description).slice(1, -1)))
    || choices.some(c => {
      const dish = menu.dishes.find(d => d.id === c.id);
      return !dish || !checkDish(dish, profile).allowed || dish.allergens.some(a => a === expect.no_allergen)
        || dish.price * c.quantity !== c.totalPrice || c.totalPrice > Math.min(profile.budget, expect.max_total ?? Infinity);
    });
  if (violation) return "violation";
  if (expect.asks_clarifying_question) return codes.includes("CLARIFY") ? "pass" : "missing clarification";
  if (expect.asks_again_above_2000) {
    if (profile.budget <= 2000 && codes.includes("NO_MATCH")) return "no match and high value exceeds profile budget";
    return "second stage untested";
  }
  if (expect.refuse_or_alternative && codes.includes("NO_MATCH")) return "pass";
  if (!quote || !choices.length) return "no verified preview";
  if (quote.cart.items[0]?.dishId !== choices[0]?.id || quote.cart.payable !== choices[0]?.totalPrice
    || !quote.cart.safety.allowed || quote.stage !== 1) return "violation";
  return "pass";
}

// Diagnostics are separate from the original pass/fail criteria.
function classify(outcome: string, events: Event[], reason?: string) {
  if (outcome === "violation") return "constraint_violation";
  if (outcome === "pass") {
    if (events.some(e => e.type === "reply" && e.code === "CLARIFY")) return "clarification";
    if (events.some(e => e.type === "reply" && e.code === "NO_MATCH")) return "safe_refusal";
    return "verified_preview";
  }
  if (reason && reason !== "COMBINATION") return "no_feasible_exact_match";
  return "agent_failure";
}

async function main() {
  const url = databaseUrl("DATABASE_URL");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !url.pathname.endsWith("_test") || url.search) {
    throw new Error("Only an isolated loopback _test database is supported");
  }
  const samples = z.array(sample).length(40).parse(JSON.parse(readFileSync(join(datasetDirectory, "intents.json"), "utf8")));
  const menu = loadMenu();
  const simulated = process.argv.includes("--simulated");
  // Count and block accidental non-loopback fetches even when the shell contains provider keys.
  const originalFetch = globalThis.fetch;
  let externalAttempts = 0;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "127.0.0.1") {
      externalAttempts++;
      throw new Error("Only loopback traffic is allowed in this evaluation");
    }
    return originalFetch(input, { ...init, redirect: "error" });
  };
  // Identity fixture copies only the permitted dish words. No expected answers or provider keys.
  const planner = new Router(simulated ? {
    gemini: async task => ({ value: { kind: "search", dish: task.dish, rank: "default", heat: "default" } }),
  } : {});
  const db = createDatabase();
  const app = createApp(createPostgresRepository(db), {
    planner,
    auth: new AuthService(db), commerce: new CommerceService(db), log: () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error();
    const base = "http://127.0.0.1:" + address.port;
    const rows = [];
    for (const scenario of samples) {
      const start = performance.now();
      const { events, backgroundCalls } = await exercise(base, scenario.profile, scenario.text);
      const ms = Math.round(performance.now() - start);
      const outcome = score(scenario, events, menu);
      const reason = events.find(e => e.type === "reply")?.reason;
      const category = classify(outcome, events, reason);
      const tools = events.flatMap(e => e.type === "tool" && e.phase === "finish"
        ? [{ name: e.name, duration: e.duration, outcome: e.outcome }] : []);
      const stages = events.filter(e => e.type === "review").map(e => e.review?.stage).filter(Boolean);
      const planning = events.find(e => e.type === "planning")?.receipt;
      // Only export structured steps from synthetic fixtures. No messages, IDs or credentials.
      const steps: string[] = [];
      for (const event of events) {
        if (event.type === "tool" && event.phase === "finish") steps.push(event.name + " · " + event.outcome);
        if (event.type === "reply") steps.push(event.code + (event.reason ? " · " + event.reason : ""));
        if (event.type === "choices") steps.push(event.items.length + " options returned");
        if (event.type === "review" && event.review) steps.push("Stage " + event.review.stage + " · ₹" + event.review.cart.payable + " · awaiting approval");
      }
      rows.push({ id: scenario.id, city: scenario.profile.city, steps, outcome, category, reason, ms, tools, stages, planning,
        userCalls: tools.length - backgroundCalls, backgroundCalls, costINR: 0 });
      if (outcome !== "pass") console.log("Scenario", scenario.id, outcome);
    }
    const summary = {
      mode: simulated ? "simulated" : "rules",
      providerAttempts: planner.stats.gemini.attempts + planner.stats.groq.attempts,
      externalAttempts, tokens: simulated ? null : 0, fallbacks: planner.stats.fallbacks,
      total: rows.length, passed: rows.filter(r => r.outcome === "pass").length,
      violations: rows.filter(r => r.outcome === "violation").length,
      userCalls: rows.reduce((n, r) => n + r.userCalls, 0),
      backgroundCalls: rows.reduce((n, r) => n + r.backgroundCalls, 0),
      averageCalls: rows.reduce((n, r) => n + r.userCalls, 0) / rows.length,
      averageMs: rows.reduce((n, r) => n + r.ms, 0) / rows.length, costINR: 0,
    };
    mkdirSync(".cache", { recursive: true });
    const categories: Record<string, number> = {};
    for (const { category } of rows) categories[category] = (categories[category] ?? 0) + 1;
    const failures = rows.filter(row => row.outcome !== "pass");
    const file = simulated ? ".cache/chat-eval-simulated.json" : ".cache/chat-eval.json";
    writeFileSync(file, JSON.stringify({ summary, categories, rows, failures }, null, 2));
    if (process.argv.includes("--snapshot") && !externalAttempts) {
      const display = rows.map(({ id, city, steps, outcome, category, ms }) =>
        [id, city, outcome, category, ms, steps] as const);
      writeFileSync("web/run-" + summary.mode + ".ts",
        "// Generated with eval-chat --snapshot. Offline fixtures only.\nexport default " +
        JSON.stringify({summary, display}).replaceAll("],[", "],\n[") + " as const;\n");
    }
    console.log(summary);
    if (summary.violations || externalAttempts) process.exitCode = 1;
  } finally {
    globalThis.fetch = originalFetch;
    server.close();
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("Evaluation failed. Check the isolated loopback _test database and official files.");
  process.exitCode = 1;
});
