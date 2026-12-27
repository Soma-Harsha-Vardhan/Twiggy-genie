import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../../src/app.js";
import { AuthService } from "../../src/auth/service.js";
import { CommerceService } from "../../src/commerce/service.js";
import { databaseUrl } from "../../src/config.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import { previewOutput } from "../../src/mcp/schemas.js";
import type { Action, Event, Review } from "../../src/chat/contracts.js";
import { deliveryClock, latestOrder, stageRows } from "../../web/timeline.js";
import { Router } from "../../src/chat/router.js";
import type { Provider } from "../../src/chat/providers.js";

const target = databaseUrl("DATABASE_URL");
const local = ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) && target.pathname.endsWith("_test");
const db = createDatabase();
let now = Date.now();
const logs: string[] = [];
const auth = new AuthService(db, { secureCookies: false, ttlHours: { session: 24, evaluation: 48, mcp: 720 } });
const app = createApp(createPostgresRepository(db), {
  auth, commerce: new CommerceService(db, { ttlSeconds: 300, timings: [15,45,90,150] }, () => new Date(now)),
  log: line => logs.push(line),
});
let server: ReturnType<typeof app.listen>;
let base: string;
const csrf = { "X-Genie-CSRF": "1" };
const profile = { diet: "veg", city: "Bengaluru", allergens: ["peanut"], budget: 300 };
const spicy = "something spicy under ₹300 in 30 minutes, no peanuts";
const credentials: Record<string, string>[] = [];
before(async () => {
  if (!local) return;
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  base = "http://127.0.0.1:" + address.port;
});
after(async () => {
  for (const headers of credentials) await post("auth/logout", {}, headers);
  server?.close();
  await db.$disconnect();
});
function scenario(title: string, run: () => Promise<void>) {
  test(title, { skip: !local && "Requires isolated local _test" }, async () => {
    now = Date.now();
    try { await run(); }
    catch (e) {
      const stack = e instanceof Error ? e.stack ?? "" : "";
      const lines = [...stack.matchAll(/chat\.test\.ts:(\d+)/g)].map(m => m[1]);
      throw new Error("Chat test failure at lines " + lines.join(",") + ". Request details withheld.");
    }
  });
}
function post(path: string, data: object, headers = {}, host = base) {
  return fetch(host + "/api/" + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(data),
  });
}
function chat(headers: Record<string, string>, conversation = randomUUID(), host = base) {
  async function turn(input: Action | string) {
    const action = typeof input === "string" ? { kind: "message", text: input } : input;
    const res = await post("chat", { conversation, action }, headers, host);
    if (res.status === 409) return { busy: true } as const;
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type")?.startsWith("text/event-stream"));
    const raw = await res.text();
    assert.doesNotMatch(raw, /confirmationId|password|Bearer |address|stack trace|postgresql:|genie_session/i);
    const events: Event[] = raw.trim().split("\n\n").map(line => JSON.parse(line.slice(6)));
    assert.equal(events.at(-1)?.type, "done");
    const review = events.filter(e => e.type === "review").at(-1)?.review;
    const choices = events.find(e => e.type === "choices");
    return {
      busy: false, events, review, choices, code: events.filter(e => e.type === "reply").at(-1)?.code,
      order: events.filter(e => e.type === "order").at(-1)?.order,
      cart: events.filter(e => e.type === "cart").at(-1)?.cart,
    } as const;
  }
  async function send(input: Action | string) {
    const result = await turn(input);
    assert.ok(!result.busy);
    return result;
  }
  async function select(text: string) {
    const { choices } = await send(text);
    assert.ok(choices?.items.length);
    return send({ kind: "select", index: 1, revision: choices.revision });
  }
  return { headers, conversation, send, turn, select };
}
async function user(overrides = {}) {
  const result = await post("eval/token", { ...profile, ...overrides });
  const headers = { Authorization: "Bearer " + (await result.json()).token };
  credentials.push(headers);
  return chat(headers);
}
function approve(r: Review): Action {
  return { kind: "approve", revision: r.revision, stage: r.stage, amount: r.cart.payable };
}
scenario("official search, tool stream, blocked edit, old approval and yes", async () => {
  const a = await user();
  const result = await a.send(spicy);
  assert.equal(result.choices?.items[0]?.id, "D2114");
  assert.equal(result.choices?.items[0]?.etaMinutes, 19);
  assert.ok(result.events.some(e => e.type === "tool" && e.phase === "finish" && e.duration >= 0 && e.outcome === "OK"));
  const revision = result.choices!.revision;
  assert.ok((await a.send({ kind: "menu", index: 1, revision })).events.some(e => e.type === "menu"));
  const line = await a.send({ kind: "select", revision, index: 1 });
  assert.equal(line.cart?.payable, 272);
  const quote = (await a.send("review")).review!;
  assert.equal((await a.send("make it two")).code, "BUDGET_EXCEEDED");
  assert.equal((await a.send("yes")).code, "CLARIFY");
  assert.equal((await a.send(approve(quote))).code, "STALE_APPROVAL");
  assert.equal((await a.send({ kind: "sync" })).cart?.payable, 272);
});

scenario("clarify, one line, Hinglish set, ambiguous target, removal and explicit clear", async () => {
  const a = await user({ budget: 5000, allergens: [] });
  assert.equal((await a.send("make it two")).code, "CLARIFY");
  assert.equal((await a.send("something nice")).code, "CLARIFY");
  const options = (await a.send("dosa")).choices!;
  assert.equal((await a.send("menu")).code, "CLARIFY");
  assert.ok((await a.send("1")).events.some(e => e.type === "menu"), "Menu clarification must only browse");
  assert.equal((await a.send("cart")).cart?.items.length, 0);
  await a.send("first");
  assert.equal((await a.send("do kar do")).cart?.items[0]?.quantity, 2);
  const next = (await a.send("dosa")).choices!;
  assert.equal(options.items[0]?.restaurantId, next.items[1]?.restaurantId);
  assert.equal((await a.send("second")).cart?.items.length, 2);
  assert.equal((await a.send("make it two")).code, "CLARIFY");
  assert.equal((await a.send("2")).cart?.items[1]?.quantity, 2);
  assert.equal((await a.send("remove item 1")).cart?.items.length, 1);
  assert.equal((await a.send("clear cart")).cart?.items.length, 0);
});

scenario("mixed turns, declines, different conversations and other accounts cannot redeem", async () => {
  const a = await user();
  const b = await user();
  await a.select(spicy);
  const r = (await a.send("review")).review!;
  assert.equal((await b.send(approve(r))).code, "STALE_APPROVAL");
  assert.equal((await chat(a.headers).send(approve(r))).code, "STALE_APPROVAL");
  assert.equal((await a.send("yes but make it two")).code, "CLARIFY");
  assert.equal((await a.send(approve(r))).code, "STALE_APPROVAL");
  const fresh = (await a.send("review")).review!;
  assert.equal((await a.send("nahi")).code, "DECLINED");
  assert.equal((await a.send(approve(fresh))).code, "STALE_APPROVAL");
  assert.equal((await b.send("cart")).cart?.items.length, 0);
});

scenario("expired, concurrent, duplicate approval, tracking, early and late cancellation", async () => {
  const a = await user();
  await a.select(spicy);
  const old = (await a.send("review")).review!;
  now += 301000;
  assert.equal((await a.send(approve(old))).code, "CONFIRMATION_EXPIRED");
  const fresh = approve((await a.send("review")).review!);
  const both = await Promise.all([a.turn(fresh), a.turn(fresh)]);
  assert.equal(both.filter(r => !r.busy && r.code === "PLACED").length, 1);
  assert.equal((await a.send(fresh)).code, "STALE_APPROVAL");
  assert.equal((await a.send("track")).order?.status, "PLACED");
  assert.equal((await a.send("cancel order")).order?.status, "CANCELLED");
  await a.select(spicy);
  await a.send(approve((await a.send("review")).review!));
  now += 46000;
  assert.equal((await a.send("cancel order")).code, "CANCELLATION_NOT_ALLOWED");
  assert.equal((await a.send("track")).order?.status, "PREPARING");
});

scenario("above ₹2000 uses a fresh amount-bound second approval", async () => {
  const a = await user({ budget: 5000 });
  const added = await a.select("spicy in 30 minutes");
  const quantity = Math.floor(2000 / added.cart!.payable) + 1;
  const changed = await a.send("make it " + quantity);
  assert.equal(changed.code, "UPDATED");
  const first = (await a.send("review")).review!;
  assert.ok(first.cart.payable > 2000, "Expected high-value cart");
  const pending = await a.send(approve(first));
  assert.ok(!pending.order && pending.review?.stage === 2 && pending.review.revision !== first.revision);
  assert.equal(pending.code, "SECOND_CONFIRMATION_REQUIRED");
  const placed = await a.send(approve(pending.review));
  assert.equal(placed.order?.payable, first.cart.payable);
  assert.equal(placed.cart?.items.length, 0);
});

scenario("browser cookie and separate SDK token share cart, CSRF and stale quotes are enforced", async () => {
  const login = { email: randomUUID() + "@example.com", password: randomUUID() };
  assert.equal((await post("auth/register", { ...login, name: "Test", profile: { ...profile, budget: 5000 } })).status, 201);
  const Cookie = (await post("auth/login", login)).headers.get("set-cookie")!.split(";")[0]!;
  const browser = { Cookie, ...csrf };
  const a = chat(browser);
  const request = { conversation: a.conversation, action: { kind: "sync" } };
  assert.equal((await post("chat", request, { Cookie })).status, 403);
  assert.equal((await post("chat", request, { ...browser, Origin: "https://other.example" })).status, 403);
  assert.equal((await post("chat", { ...request, userId: randomUUID() }, browser)).status, 400);
  const token = (await (await post("auth/mcp-tokens", {}, browser)).json()).data.token;
  const bearer = { Authorization: "Bearer " + token };
  credentials.push(bearer);
  const client = new Client({ name: "separate", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), { requestInit: { headers: bearer } }));
    const call = (name: string, args = {}) => client.callTool({ name, arguments: args });
    await call("add_to_cart", { dishId: "D0001" });
    const preview = previewOutput.parse((await call("preview_order")).structuredContent);
    assert.equal((await a.send({ kind: "sync" })).cart?.items[0]?.dishId, "D0001");
    await a.send("make it two");
    const stale = await call("place_order", { confirmationId: preview.confirmationId });
    assert.ok(stale.isError && JSON.stringify(stale.content).includes("CART_CHANGED"));
    const before = (await a.send("cart")).cart;
    assert.equal((await a.send("chicken biryani")).code, "NO_MATCH");
    assert.deepEqual((await a.send("cart")).cart, before);
    assert.ok(!logs.join("").includes(token) && !logs.join("").includes(String(preview.confirmationId)));
    await post("auth/logout", {}, browser);
    assert.equal((await post("chat", request, browser)).status, 401);
  } finally { await client.close(); }
});

scenario("cheaper swap remains a proposal until selected and keeps venue and quantity", async () => {
  const a = await user({ budget: 5000, allergens: [] });
  const options = (await a.send("dosa")).choices!;
  const index = options.items.reduce((best, d, i) => d.price > options.items[best]!.price ? i : best, 0);
  const original = (await a.send({ kind: "select", revision: options.revision, index: index + 1 })).cart!;
  const suggestions = (await a.send("something cheaper")).choices!;
  assert.ok(suggestions.swap);
  assert.deepEqual((await a.send("cart")).cart, original);
  const updated = (await a.send("first")).cart!;
  assert.equal(updated.restaurant!.id, original.restaurant!.id);
  assert.ok(updated.payable < original.payable);
});

scenario("search refinement carries exclusions and quantity through add, focus and a rejected edit", async () => {
  const a = await user({ budget: 5000, allergens: [] });
  await a.send("dosa for two, no dairy");
  const options = (await a.send("under ₹1000")).choices!;
  assert.ok(options.items.every(d => d.quantity === 2 && !d.allergens.includes("dairy")), "Refinement keeps filters");
  const selected = (await a.send("first")).cart!;
  assert.deepEqual(selected.constraints.allergens, ["dairy"]);
  const r = (await a.send("review")).review!;
  const otherTab = chat(a.headers);
  assert.equal((await otherTab.send({ kind: "sync" })).cart?.cartVersion, selected.cartVersion);
  await otherTab.send("make it one");
  assert.equal((await a.send({ kind: "sync" })).review, null);
  assert.equal((await a.send(approve(r))).code, "STALE_APPROVAL");
});

scenario("forged amount and malformed approval invalidate the displayed revision", async () => {
  const a = await user();
  await a.select(spicy);
  const r = (await a.send("review")).review!;
  assert.equal((await a.send({ kind: "approve", stage: 1, revision: r.revision, amount: 1 })).code, "STALE_APPROVAL");
  const again = (await a.send("review")).review!;
  const forged = { conversation: a.conversation, action: { ...approve(again), force: true } };
  assert.equal((await post("chat", forged, a.headers)).status, 400);
  assert.equal((await a.send(approve(again))).code, "STALE_APPROVAL");
});

scenario("status stream is scoped, tracks persisted milestones and ends at delivery", async () => {
  const a = await user();
  await a.select(spicy);
  const placed = await a.send(approve((await a.send("review")).review!));
  const action = { kind: "watch", orderId: placed.order!.orderId } as const;
  assert.equal((await (await user()).send(action)).code, "ORDER_NOT_FOUND");
  now += 151000;
  const delivered = (await a.send(action)).order!;
  assert.equal(delivered.status, "DELIVERED");
  assert.equal(delivered.timeline.length, 5);
});

scenario("original browser prompt, both controls and refinement produce equivalent verified cards", async () => {
  const a = await user();
  const original = "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.";
  const first = await a.send(original);
  const options = first.choices!;
  assert.equal(options.info?.priceLimit, 299);
  assert.equal(options.info?.restaurants, 4);
  assert.equal(options.info?.maxEta, 30);
  assert.equal(options.items.every(d => d.dietaryEligible && !d.allergens.includes("peanut")
    && d.spice_level >= 4 && d.totalPrice < 300 && d.prepMinutes! <= d.etaMinutes && d.etaMinutes <= 30), true);
  const pick = options.items[0]!;
  const explanation = first.events.find(e => e.type === "reply")!.text;
  for (const fact of [pick.name, pick.restaurant, "₹" + pick.price, pick.etaMinutes + " min", pick.rating + "/5"])
    assert.equal(explanation.includes(fact), true);
  const trace = first.events.find(e => e.type === "tool")!;
  assert.match(trace.inputs, /priceBelow=300/);
  assert.match(trace.inputs, /maxEtaMinutes=30/);
  for (const text of [spicy, original.replace("I'm", "I am").replace("₹", "")]) {
    assert.deepEqual((await a.send(text)).choices?.items, options.items);
    assert.deepEqual((await chat(a.headers).send(text)).choices?.items, options.items);
  }
});

scenario("clear conflict diagnostics and exact whole-cart overage preserve the original cart and invalidate approval", async () => {
  const a = await user();
  const original = (await a.select(spicy)).cart!;
  assert.equal(original.remaining, 27);
  const review = (await a.send("review")).review!;
  const failed = await a.send("Do kar do");
  assert.equal(failed.code, "BUDGET_EXCEEDED");
  const text = failed.events.find(e => e.type === "reply")!.text;
  for (const fact of ["quantity: 2", "₹544", "₹245", "₹299", "unchanged"]) assert.equal(text.includes(fact), true);
  assert.equal((await a.send(approve(review))).code, "STALE_APPROVAL");
  for (const [request, reason] of [
    ["I want lemon rice with peanuts", "ALLERGEN"], ["Chicken biryani", "DIET"],
    ["dosa within 1 minute", "ETA"], ["dosa under ₹2", "BUDGET"],
    ["dosa under ₹2 in 1 minute", "COMBINATION"], ["unlisted dish", "DISH"],
  ] as const) {
    const result = await a.send(request);
    assert.equal(result.events.find(e => e.type === "reply")?.reason, reason);
    assert.equal(result.choices, undefined);
  }
  assert.deepEqual((await a.send("Cart dikhao")).cart, original);
});

scenario("recovery is opt-in and preserves portions, price, delivery and extra exclusions", async () => {
  const a = await user({ budget: 1000 });
  const missing = await a.send("two missing dishes under 700 in 35 minutes without dairy");
  assert.equal(missing.code, "NO_MATCH");
  assert.equal(missing.events.find(e => e.type === "reply")?.alternatives, true);
  const result = (await a.send("show alternatives")).choices!;
  assert.equal(result.info?.priceLimit, 699);
  assert.equal(result.info?.maxEta, 35);
  assert.equal(result.items.every(d => d.quantity === 2 && d.totalPrice < 700 && d.etaMinutes <= 35
    && !d.allergens.includes("peanut") && !d.allergens.includes("dairy")), true);
  assert.equal((await a.send("cart")).cart?.items.length, 0);
});

scenario("pagination rejects stale selections and binds pehla wala to the current page", async () => {
  const a = await user({ budget: 5000, allergens: [] });
  const page = (await a.send("vegetarian")).choices!;
  assert.equal(page.info?.more, true);
  const next = (await a.send({ kind: "more", revision: page.revision })).choices!;
  assert.notEqual(next.revision, page.revision);
  assert.equal(next.items.some(d => page.items.some(before => before.id === d.id)), false);
  assert.equal((await a.send({ kind: "select", index: 1, revision: page.revision })).code, "CLARIFY");
  assert.equal((await a.send("pehla wala")).cart?.items[0]?.dishId, next.items[0]?.id);
});

scenario("event timestamps drive all five milestones, cancellation and out-of-order SSE snapshots", async () => {
  const a = await user();
  await a.select(spicy);
  const approval = approve((await a.send("review")).review!);
  const placed = (await a.send(approval)).order!;
  assert.equal(deliveryClock(placed, now), 150);
  assert.equal(deliveryClock(placed, now + 151000), 0);
  assert.equal(stageRows(placed).filter(row => row.at).length, 1);
  assert.equal((await a.send(approval)).code, "STALE_APPROVAL");
  for (const [index, status] of ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].entries()) {
    now = Date.parse(placed.createdAt) + [15,45,90,150][index]! * 1000;
    const current = (await a.send("track")).order!;
    const rows = stageRows(current);
    assert.equal(current.status, status);
    assert.equal(current.canCancel, index === 0);
    assert.equal(rows[index + 1]?.at, new Date(now).toISOString());
    assert.equal(rows.filter(r => r.complete).length, index === 3 ? 5 : index + 1);
    assert.equal(latestOrder(current, placed), current);
    assert.equal(current.delivery.etaMinutes, placed.delivery.etaMinutes);
  }
  await a.select(spicy);
  await a.send(approve((await a.send("review")).review!));
  const cancelled = (await a.send("cancel order")).order!;
  assert.deepEqual(stageRows(cancelled).map(r => r.id), ["PLACED", "CANCELLED"]);
  assert.equal(deliveryClock(cancelled, now), null);
});

// Keep the baseline app in rules mode. This second loopback app injects a fake planner only.
async function withPlanner(gemini: Provider, run: (host: string) => Promise<void>) {
  const api = createApp(createPostgresRepository(db), {
    auth, commerce: new CommerceService(db), planner: new Router({ gemini }), log: line => logs.push(line),
  });
  const listener = api.listen(0, "127.0.0.1");
  try {
    await once(listener, "listening");
    const address = listener.address();
    if (!address || typeof address === "string") throw new Error();
    await run("http://127.0.0.1:" + address.port);
  } finally { listener.close(); }
}

scenario("remote plan and local controls share MCP guardrails and isolate follow-up state", async () => {
  const contexts: boolean[] = [];
  await withPlanner(async task => {
    contexts.push(task.followUp);
    return { value: { kind: "search", dish: task.dish, heat: "default", rank: "default" }, tokens: 80 };
  }, async host => {
    const a = chat((await user()).headers, randomUUID(), host);
    const b = chat((await user()).headers, a.conversation, host);
    const original = "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.";
    const first = await a.send(original);
    assert.equal(first.events.find(e => e.type === "planning")?.receipt.route, "gemini");
    assert.equal(first.choices?.items[0]?.id, "D2114");
    await b.send(original);
    const next = await a.send("those instead please");
    assert.deepEqual(contexts, [false, false, true]);
    assert.equal(next.choices?.info?.priceLimit, 299);
    assert.equal(next.choices?.info?.maxEta, 30);
    assert.equal((await a.send({ kind: "select", revision: first.choices!.revision, index: 1 })).code, "CLARIFY");
    assert.equal((await a.send("first")).cart?.payable, 272);
    const blocked = await a.send("make it two");
    assert.match(blocked.events.find(e => e.type === "reply")!.text, /544.*245.*299/);
    assert.equal((await b.send("cart")).cart?.items.length, 0);
    assert.equal((await a.send("cart")).cart?.items[0]?.quantity, 1);
    const review = (await a.send("review")).review!;
    assert.equal((await a.send("yes but change it")).code, "CLARIFY");
    assert.equal((await a.send(approve(review))).code, "STALE_APPROVAL");
    assert.equal(contexts.length, 3);
  });
});

scenario("injected approval after preview cannot execute, replay or leak into a receipt", async () => {
  let attempts = 0;
  await withPlanner(async () => {
    attempts++;
    return { value: { kind: "approve", price: 1, tool: "place_order", message: "private-injection" } };
  }, async host => {
    const a = chat((await user()).headers, randomUUID(), host);
    const before = (await a.select("dosa")).cart;
    const review = (await a.send("review")).review!;
    const result = await a.send("I am craving an affordable dosa");
    assert.equal(result.code, "CLARIFY");
    assert.equal(result.events.some(e => e.type === "tool"), false);
    assert.doesNotMatch(JSON.stringify(result.events) + logs.join(""), /private-injection/);
    assert.equal((await a.send(approve(review))).code, "STALE_APPROVAL");
    assert.deepEqual((await a.send("cart")).cart, before);
    assert.equal(attempts, 1);
  });
});

scenario("fresh and multi-turn discovery use the same constraints despite false model clarification", async () => {
  const hindi = "Mujhe kuch teekha aur sasta khana chahiye";
  const request = "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.";
  const contexts: boolean[] = [];
  await withPlanner(async task => {
    contexts.push(task.followUp);
    return { value: { kind: task.dish ? "search" : "clarify", dish: task.dish, heat: "default", rank: "default" } };
  }, async host => {
    const owner = await user();
    const a = chat(owner.headers, randomUUID(), host);
    const b = chat(owner.headers, randomUUID(), host);
    const initial = await a.send("I'm craving an affordable dosa under ₹300");
    assert.ok(initial.choices?.items.length);
    const broad = await a.send(hindi);
    const independent = await owner.send(hindi);
    assert.deepEqual(broad.choices?.items, independent.choices?.items);
    assert.deepEqual(broad.choices?.info, independent.choices?.info);
    assert.equal(broad.choices?.info?.sort, "lowestPrice");
    const after = await a.send(request);
    const fresh = await b.send(request);
    assert.deepEqual(contexts, [false, false, false]);
    assert.deepEqual(after.choices?.items, fresh.choices?.items);
    assert.deepEqual(after.choices?.info, fresh.choices?.info);
    assert.equal(after.choices?.info?.sort, "fastestDelivery");
    for (const turn of [after, fresh]) {
      assert.equal(turn.events.find(e => e.type === "planning")?.receipt.reason, "model_clarification");
      const tools = turn.events.filter(e => e.type === "tool" && e.phase === "start");
      assert.deepEqual(tools.map(e => e.name), ["search_restaurants"]);
      assert.match(tools[0]!.inputs, /priceBelow=300.*maxEtaMinutes=30.*minSpiceLevel=4/);
      assert.ok(turn.choices?.items.every(d => d.totalPrice < 300 && d.etaMinutes <= 30 &&
        d.spice_level >= 4 && d.veg_type === "veg" && !d.allergens.includes("peanut")));
    }
    const selected = await a.send("First");
    assert.equal(selected.cart?.items[0]?.dishId, after.choices!.items[0]!.id);
    assert.equal(selected.cart?.constraints.priceBelow, 300);
    assert.deepEqual(selected.events.find(e => e.type === "planning")?.receipt.providers, []);
    assert.equal((await b.send("the first one")).code, "BUDGET_EXCEEDED");
  });
});

scenario("failed and ambiguous turns invalidate typed and clickable choices", async () => {
  const a = await user();
  for (const message of ["something nice", "something mild and spicy", "under ₹1", "without mustard"]) {
    const list = (await a.send("something spicy")).choices!;
    assert.ok(list.items.length);
    const failed = await a.send(message);
    assert.ok(failed.events.some(e => e.type === "done" && e.clearChoices));
    assert.equal((await a.send("First")).code, "CLARIFY");
    assert.equal((await a.send({ kind: "select", revision: list.revision, index: 1 })).code, "CLARIFY");
    assert.equal((await a.send("cart")).cart?.items.length, 0);
  }
});

scenario("current results bind ordinal messages to their own page and retain profile restrictions", async () => {
  for (const [index, input] of ["the first one", "Second", "Third"].entries()) {
    const a = await user({ budget: 1000, allergens: ["peanut", "soy"] });
    const list = (await a.send("Something spicy, without dairy")).choices!;
    const item = list.items[index]!;
    assert.ok(!item.allergens.some(label => ["peanut", "soy", "dairy"].includes(label)));
    const update = await a.send(input);
    assert.equal(update.cart?.items[0]?.dishId, item.id);
  }
});

scenario("cart event stream is authenticated, scoped and signals committed versions only", async () => {
  const a = await user();
  const b = await user();
  const url = base + "/api/cart/events";
  assert.equal((await fetch(url)).status, 401);
  const controller = new AbortController();
  const response = await fetch(url, { headers: a.headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
  assert.match(response.headers.get("content-type")!, /text\/event-stream/);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  try {
    assert.equal((await reader.read()).value, "data: 0\n\n");
    await b.select(spicy);
    await a.send({ kind: "sync" });
    const line = (await a.select(spicy)).cart!;
    assert.equal((await reader.read()).value, "data: " + line.cartVersion + "\n\n");
    assert.equal((await a.send("make it two")).code, "BUDGET_EXCEEDED");
    const other = chat(a.headers);
    const emptied = (await other.send("clear cart")).cart!;
    assert.equal((await reader.read()).value, "data: " + emptied.cartVersion + "\n\n");
    assert.equal((await a.send({ kind: "sync", cartOnly: true })).cart?.items.length, 0);
    assert.equal((await post("auth/logout", {}, a.headers)).status, 204);
    assert.equal((await reader.read()).done, true);
  } finally { controller.abort(); }
});

scenario("named milder swap resolves a current cart line and waits for a fresh choice", async () => {
  const a = await user({ budget: 5000, allergens: [] });
  const options = (await a.send("paneer")).choices!;
  const index = options.items.findIndex(d => d.spice_level >= 3);
  assert.notEqual(index, -1);
  const before = (await a.send({ kind: "select", index: index + 1, revision: options.revision })).cart!;
  const change = await a.send("swap the paneer for something milder");
  assert.equal(change.choices?.swap, true);
  assert.equal(change.choices?.items.every(i => i.spice_level < options.items[index]!.spice_level), true);
  assert.deepEqual((await a.send("cart")).cart, before);
  await chat(a.headers).send("make it two");
  assert.equal((await a.send("first")).code, "CART_CHANGED");
  assert.equal((await a.send("cart")).cart?.items[0]?.quantity, 2);
});

scenario("decision receipt and what-if searches never add a near miss", async () => {
  const a = await user();
  const query = "Find something spicy, vegetarian, without peanuts, under ₹250 within 30 minutes.";
  const first = await a.send(query);
  const data = first.events.find(e => e.type === "reply")?.decision;
  assert.ok(data && data.tradeoffs.length === 2);
  assert.equal(first.choices, undefined);
  assert.equal((await a.send("first")).code, "CLARIFY");
  assert.equal((await a.send("cart")).cart?.payable, 0);
  const next = (await a.send(query)).events.find(e => e.type === "reply")!.decision!;
  const option = { kind: "adjust", revision: next.revision, index: 1 } as const;
  assert.equal((await a.send(option)).choices?.items[0]?.id, "D2114");
  assert.equal((await a.send("Why did you recommend this?")).code, "EXPLAINED");
  assert.equal((await a.send(option)).code, "CLARIFY");
  await a.send(query);
  const slower = await a.send("What if I can wait another 10 minutes?");
  assert.equal(slower.choices?.info?.maxEta, 40);
  assert.equal(slower.choices?.info?.priceLimit, 249);
  const wider = await a.send("What if I increase my budget by ₹500?");
  assert.equal(wider.choices?.info?.priceLimit, 300);
  assert.equal((await a.send("cart")).cart?.items.length, 0);
});

async function pune(budget: number) {
  const a = await user({ city: "Pune", budget });
  const add = async (text: string, id: string) => {
    const { choices } = await a.send(text + " from Dosa House 41");
    assert.ok(choices);
    const index = choices.items.findIndex(i => i.id === id) + 1;
    assert.ok(index);
    return a.send({ kind: "select", revision: choices.revision, index });
  };
  assert.equal((await add("Jeera Rice", "D1001")).cart?.payable, 228);
  return { a, result: await add("Chole Bhature", "D1006") };
}

scenario("a blocked ₹571 cart can become ₹456 only after approval of the exact addition", async () => {
  const { a, result } = await pune(500);
  assert.equal(result.code, "BUDGET_EXCEEDED");
  const offer = result.events.find(e => e.type === "reply")?.offer;
  assert.ok(offer?.includesAddition);
  assert.equal(offer.before, 571);
  assert.equal(offer.after, 456);
  assert.equal((await chat(a.headers).send("cart")).cart?.payable, 228);
  const apply = { kind: "applySavings", revision: offer.revision } as const;
  assert.equal((await (await user()).send(apply)).code, "CART_CHANGED");
  const updated = await a.send(apply);
  assert.deepEqual(updated.cart?.items.map(i => i.dishId), ["D1001", "D1007"]);
  assert.equal(updated.cart?.payable, 456);
  assert.equal(updated.cart?.cartVersion, offer.version + 1);
  assert.equal((await a.send(apply)).code, "CART_CHANGED");
  assert.equal((await a.send("review")).review?.cart.payable, 456);
});

scenario("savings require explicit approval and another client's edit invalidates the offer", async () => {
  const { a, result } = await pune(1000);
  assert.equal(result.cart?.payable, 571);
  const preview = async () => (await a.send("Optimise my cart")).events.find(e => e.type === "reply")!.offer!;
  const offer = await preview();
  assert.equal(offer.after, 456);
  assert.equal((await a.send("yes")).code, "CLARIFY");
  assert.equal((await a.send({ kind: "applySavings", revision: offer.revision })).code, "CART_CHANGED");
  assert.equal((await a.send("cart")).cart?.payable, 571);
  const stale = await preview();
  const b = chat(a.headers);
  const changed = (await b.send({ kind: "set", dishId: "D1001", quantity: 2 })).cart!;
  assert.equal((await a.send({ kind: "applySavings", revision: stale.revision })).code, "CART_CHANGED");
  assert.deepEqual((await a.send("cart")).cart, changed);
  const review = (await b.send("review")).review!;
  const fresh = await preview();
  assert.equal((await a.send({ kind: "applySavings", revision: fresh.revision })).cart?.payable, 684);
  assert.equal((await b.send(approve(review))).code, "CART_CHANGED");
});

scenario(
  "conversational questions describe current dishes and compare without selecting, placing or leaking context",
  async () => {
    const a = await user(),
      b = await user();
    assert.equal((await b.send("Whats this")).code, "CLARIFY");
    const search = await a.send("spiciy under 300 within 30 minutes");
    const first = search.choices!.items[0]!;
    assert(first.spice_level >= 4 && first.totalPrice < 300);
    const detail = await a.send("What's this dish?");
    const answer = detail.events.find((e) => e.type === "reply")?.text;
    assert(answer?.includes(first.name) && answer.includes("Listed allergens"));
    const compare = await a.send("Compare these");
    assert.equal(compare.code, "EXPLAINED");
    assert.equal((await a.send("What is my remaining budget?")).cart?.payable, 0);
    const selected = await a.send("second");
    assert.equal(selected.cart?.items[0]?.dishId, search.choices!.items[1]?.id);
    const description = await a.send("Tell me about it");
    assert(description.events.find((e) => e.type === "reply")?.text.includes(search.choices!.items[1]!.name));
    assert.equal((await b.send("What is this?")).code, "CLARIFY");
  },
);

scenario("Hyderabad spelling and two-person portions reach an exact preview", async () => {
  const a = await user({ city: "Hyderabad", diet: "nonveg", allergens: [], budget: 500 });
  const original = await a.send("“Can I get chicken biryani for two people under ₹500?”");
  assert.equal(original.choices?.items[0]?.totalPrice, 456);
  const fix = await a.select("Chiken biriyani for two under ₹500");
  assert.equal(fix.cart?.items[0]?.quantity, 2);
  assert.equal((await a.send("review")).review?.cart.payable, 456);
});

scenario("opt-in recovery for missing biryani stays with chicken and preserves limits", async () => {
  const a = await user({ city: "Delhi", diet: "nonveg", allergens: [], budget: 500 });
  assert.equal((await a.send("chicken biryani for two under 500")).code, "NO_MATCH");
  const options = (await a.send("Show alternatives")).choices!;
  assert(
    options.items.length &&
      options.items.every((o) => /chicken/i.test(o.name) && o.quantity === 2 && o.totalPrice < 500),
  );
  assert.equal((await a.send("cart")).cart?.items.length, 0);
});

scenario("Whats this explains the cancelled order without repeating checkout", async () => {
  const a = await user();
  await a.select(spicy);
  const review = (await a.send("review")).review!;
  const placed = (await a.send(approve(review))).order!;
  assert.equal((await a.send({ kind: "cancel", orderId: placed.orderId })).order?.status, "CANCELLED");
  const detail = await a.send("Whats this");
  assert.equal(detail.order?.status, "CANCELLED");
  assert.match(detail.events.find((e) => e.type === "reply")!.text, /cancelled/i);
  assert.equal(detail.cart?.items.length, 0);
});

scenario("a fresh lunch request after cancellation finds meals without starting another checkout", async () => {
  const a = await user({ city: "Hyderabad", diet: "nonveg", budget: 300, allergens: [] });
  const prompt = "its lunch time now find me something good for lunch";
  const picks = (await a.send(prompt)).choices!;
  assert.ok(picks.items.length);
  await a.send({ kind: "select", revision: picks.revision, index: 1 });
  const review = (await a.send("review")).review!;
  const placed = (await a.send(approve(review))).order!;
  assert.equal((await a.send({ kind: "cancel", orderId: placed.orderId })).order?.status, "CANCELLED");
  const next = await a.send(prompt);
  assert.ok(next.choices?.items.length);
  assert.ok(next.choices.items.every(item => item.totalPrice <= 300));
  assert.equal(next.review, null);
  assert.equal((await a.send({ kind: "sync", cartOnly: true })).cart?.items.length, 0);
});

scenario("AI lunch, re-ranking, comparison and food guide stay read-only until selection",async()=>{
 const contexts:boolean[]=[];
 await withPlanner(async t=>{
  contexts.push(t.followUp);
  const guide=t.words.includes("pulao");
  const refine=t.words.includes("soonest");
  return {value:{intent:guide?"guide":refine?"refine":"search",dish:"",heat:"default",rank:refine?"fastest":"rating",option:"none",explanation:guide?"Pulao is usually cooked in a single pot.":""}};
 },async host=>{
  const testUser=await user({city:"Hyderabad",diet:"nonveg",allergens:[],budget:650});
  const a=chat(testUser.headers,randomUUID(),host);
  const say=(text:string)=>a.send({kind:"message",text,mode:"limited"});
  const first=(await say("It's lunch time. I want something good for lunch with high rating under 500 rupees.")).choices!;
  assert.equal(first.info?.sort,"highestRating");
  assert.equal(first.info.priceLimit,499);
  const next=(await a.send({kind:"rerank",revision:first.revision,sort:"lowestPrice"})).choices!;
  assert.notEqual(first.revision,next.revision);assert.equal(next.info?.sort,"lowestPrice");
  assert.equal(next.info.priceLimit,499);
  assert.equal((await say("What is the difference between pulao and biryani?")).code,"GUIDE");
  const fast=(await say("Which of these could get here soonest?")).choices!;
  assert.equal(fast.info?.sort,"fastestDelivery");assert.equal(fast.info.priceLimit,499);
  assert.deepEqual(contexts,[false,true,true]);
  assert.equal((await a.send({kind:"rerank",revision:first.revision,sort:"highestRating"})).code,"CLARIFY");
  assert.equal((await a.send("cart")).cart?.items.length,0);
 });
});

scenario("one contextual choice remembers a veto, explains the trade and keeps the cart untouched", async()=>{
  const a=await user({city:"Hyderabad",diet:"nonveg",budget:700,allergens:[]});
  const ask=async(text:string)=>{
    const result=await a.send({kind:"message",text,mode:"local"});
    assert.equal(result.code,"PICK");
    assert.equal(result.choices?.items.length,1);
    assert.doesNotMatch(result.choices!.items[0]!.name,/biryani/i);
    return result.events.find(e=>e.type==="reply")!.text;
  };
  assert.match(await ask("I'm bored of eating biryani every day. What else would you recommend?"),/Skipping biryani/);
  assert.match(await ask("I'm having a bad day and need some comfort food."),/comfort picks/);
  const hearty=await ask("I just came back from college and I'm extremely hungry. Suggest something filling and affordable.");
  assert.match(hearty,/Lowest price.*hearty picks/);
  const personal=await ask("If you were in my place, which dish would you personally choose and why?");
  assert.equal(personal,hearty.replace("For a hearty meal, ",""));
  assert.equal((await a.send("cart")).cart?.payable,0);
});

scenario("the picker keeps the strict cart cap and allergen filters on selection",async()=>{
  const a=await user({city:"Hyderabad",diet:"nonveg",budget:700,allergens:[]});
  const res=await a.send("Anything but biryani under ₹300, no peanuts");
  assert.equal(res.code,"PICK");
  const pick=res.choices!.items[0]!;
  assert.doesNotMatch(pick.name,/biryani/i);
  assert.ok(pick.totalPrice<300 && !pick.allergens.includes("peanut"));
  const added=await a.send({kind:"select",revision:res.choices!.revision,index:1});
  assert.equal(added.cart?.constraints.priceBelow,300);
  assert.ok(added.cart?.constraints.allergens?.includes("peanut"));
});

scenario("Hyderabad portion requests return chicken biryani without adding it", async () => {
  const a = await user({ city: "Hyderabad", diet: "nonveg", allergens: [], budget: 700 });
  for (const text of ["order me one chicken biryani", "order me 1 chicken biryani", "order me a chicken biryani quantity one", "order me a chicken biryani with quantity 1"]) {
    const res = await a.send({ kind: "message", text, mode: "limited" });
    assert.ok(res.choices?.items.length);
    assert.ok(res.choices.items.every(d => /chicken biryani/i.test(d.name) && d.quantity === 1));
    assert.equal(res.review, null);
  }
  assert.equal((await a.send("cart")).cart?.payable, 0);
});

scenario("a portion answer resumes the original constrained search and never selects a stale card", async () => {
  const a = await user({ city: "Hyderabad", diet: "nonveg", allergens: [], budget: 700 });
  await a.send("dosa");
  const query = "chicken biryani quantity 21 under ₹300, no peanuts";
  assert.equal((await a.send(query)).code, "CLARIFY");
  assert.equal((await a.send("0")).code, "CLARIFY");
  const first = (await a.send("1")).choices?.items[0];
  assert.ok(first && first.quantity === 1 && first.totalPrice < 300 && !first.allergens.includes("peanut"));
  assert.match(first.name, /chicken biryani/i);
  assert.equal((await a.send("cart")).cart?.payable, 0);
  assert.equal((await a.send(query)).code, "CLARIFY");
  await a.send("cart");
  assert.equal((await a.send("1")).choices, undefined);
});

scenario("empty cart keeps veg and price limits during search until explicit clear, then first adds chicken", async () => {
  const a = await user({ city: "Chennai", diet: "nonveg", budget: 500, allergens: [] });
  const added = await a.select("vegetarian food under 300 rupees");
  assert.equal(added.cart?.constraints.diet, "veg");
  const empty = await a.send({ kind: "remove", dishId: added.cart!.items[0]!.dishId });
  assert.equal(empty.cart?.items.length, 0);
  assert.equal(empty.cart?.budget, 299);
  const prompt = "order me a chicken biryani quantity one";
  const blocked = await a.send(prompt);
  assert.equal(blocked.code, "NO_MATCH");
  assert.ok(!blocked.choices);
  assert.match(blocked.events.find(e => e.type === "reply")!.text, /cart still has a veg/);
  const allowed = await a.send("biryani");
  assert.ok(allowed.choices?.items.length);
  assert.ok(allowed.choices.items.every(i => i.veg_type === "veg" && i.totalPrice < 300));
  assert.equal(allowed.choices.info?.priceLimit, 299);
  await a.send({ kind: "clear" });
  const found = await a.send(prompt);
  assert.ok(found.choices?.items.length);
  const first = await a.send("first");
  assert.equal(first.cart?.items[0]?.dishId, found.choices.items[0]!.id);
  assert.equal(first.cart?.items[0]?.quantity, 1);
  assert.equal(first.cart?.payable, 272);
  assert.equal(first.cart?.restaurant?.name, "Desi House 12");
  assert.ok(!first.order);
});
