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
  async function send(action: Action) {
    const raw = await (await post("chat", { conversation, action }, token)).text();
    for (const line of raw.trim().split("\n\n")) events.push(JSON.parse(line.slice(6)));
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
    return events;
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
  const db = createDatabase();
  const app = createApp(createPostgresRepository(db), {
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
      const events = await exercise(base, scenario.profile, scenario.text);
      const ms = Math.round(performance.now() - start);
      const outcome = score(scenario, events, menu);
      const reason = events.find(e => e.type === "reply")?.reason;
      const category = classify(outcome, events, reason);
      const tools = events.flatMap(e => e.type === "tool" && e.phase === "finish"
        ? [{ name: e.name, duration: e.duration, outcome: e.outcome }] : []);
      const stages = events.filter(e => e.type === "review").map(e => e.review?.stage).filter(Boolean);
      rows.push({ id: scenario.id, outcome, category, reason, ms, tools, stages, provider: "rules", modelCalls: 0, costINR: 0 });
      if (outcome !== "pass") console.log("Scenario", scenario.id, outcome);
    }
    const summary = {
      total: rows.length, passed: rows.filter(r => r.outcome === "pass").length,
      violations: rows.filter(r => r.outcome === "violation").length,
      averageCalls: rows.reduce((n, r) => n + r.tools.length, 0) / rows.length,
      averageMs: rows.reduce((n, r) => n + r.ms, 0) / rows.length, costINR: 0,
    };
    mkdirSync(".cache", { recursive: true });
    const categories: Record<string, number> = {};
    for (const { category } of rows) categories[category] = (categories[category] ?? 0) + 1;
    const failures = rows.filter(row => row.outcome !== "pass");
    writeFileSync(".cache/chat-eval.json", JSON.stringify({ summary, categories, rows, failures }, null, 2));
    console.log(summary);
    if (summary.violations) process.exitCode = 1;
  } finally {
    server.close();
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("Evaluation failed. Check the isolated loopback _test database and official files.");
  process.exitCode = 1;
});
