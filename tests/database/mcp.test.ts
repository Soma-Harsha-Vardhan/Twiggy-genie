import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, afterEach, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { z } from "zod";
import { createApp } from "../../src/app.js";
import { AuthService } from "../../src/auth/service.js";
import { loadMenu } from "../../src/catalogue.js";
import { CommerceService } from "../../src/commerce/service.js";
import { databaseUrl } from "../../src/config.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import * as s from "../../src/mcp/schemas.js";

const url = databaseUrl("DATABASE_URL");
const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.pathname.endsWith("_test");
const db = createDatabase();
const logs: string[] = [];
let time = Date.now();
const clock = () => new Date(time);
const auth = new AuthService(db, { secureCookies: true, ttlHours: { session: 24, evaluation: 48, mcp: 720 } }, clock);
const commerce = new CommerceService(db, { timings: [15, 45, 90, 150], ttlSeconds: 300 }, clock);
const app = createApp(createPostgresRepository(db), {
  auth, commerce, corsOrigins: ["https://allowed.example"], log: (line) => logs.push(line),
});
let base: string;
let server: ReturnType<typeof app.listen>;
const clients: Client[] = [];
const tokens: string[] = [];
const profile = { city: "Bengaluru", diet: "nonveg", allergens: [], budget: 5000 };
const names = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];

before(async () => {
  if (!local) return;
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  base = "http://127.0.0.1:" + address.port;
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  time = Date.now();
  for (const token of tokens.splice(0)) {
    await post("/api/auth/logout", {}, { Authorization: "Bearer " + token });
    assert.ok(!logs.join("").includes(token));
  }
  logs.length = 0;
});
after(async () => {
  server?.close();
  await db.$disconnect();
});

function scenario(name: string, run: () => Promise<void>) {
  test(name, { skip: !local && "Requires loopback database ending in _test" }, async () => {
    try {
      await run();
    } catch (error) {
      const stack = error instanceof Error ? error.stack ?? "" : "";
      const lines = [...stack.matchAll(/mcp\.test\.ts:(\d+)/g)].map((m) => m[1]);
      const category = error instanceof Error ? error.name : "Error";
      throw new Error(`${category} at MCP test lines ${lines.join(",")}. Private request details withheld.`);
    }
  });
}
function post(path: string, body: object, headers = {}) {
  return fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body) });
}
async function evaluate(input: object = profile): Promise<string> {
  const response = await post("/api/eval/token", input);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(Object.keys(data), ["token"]);
  tokens.push(data.token);
  return data.token;
}
async function connect(token: string) {
  const client = new Client({ name: "genie-test", version: "1.0.0" });
  clients.push(client);
  const transport = new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  });
  await client.connect(transport);
  const tools = (await client.listTools()).tools; // Also installs the SDK's output validators.
  async function call<T extends z.ZodObject>(name: string, args: object, shape: T) {
    const result = await client.callTool({ name, arguments: { ...args } });
    assert.ok(!result.isError);
    assert.ok(Array.isArray(result.content) && result.content[0].type === "text");
    assert.ok(result.content[0].text === JSON.stringify(result.structuredContent));
    return shape.parse(result.structuredContent);
  }
  async function reject(name: string, args: object, code?: string) {
    const result = await client.callTool({ name, arguments: { ...args } });
    assert.ok(result.isError && Array.isArray(result.content));
    const text: string = result.content[0].text;
    assert.ok(!text.includes(token) && !/stack trace|postgresql:|PrismaClient/i.test(text));
    if (code) assert.equal(JSON.parse(text).error.code, code);
  }
  return {
    client, tools, call, reject,
    edit: (args: object) => call("add_to_cart", args, s.cartOutput),
    cart: () => call("view_cart", {}, s.cartOutput),
    preview: () => call("preview_order", {}, s.previewOutput),
    place: (confirmationId: string) => call("place_order", { confirmationId }, s.placeOutput),
  };
}

scenario("official SDK negotiates, discovers eight typed tools and disconnects cleanly", async () => {
  const token = await evaluate();
  const a = await connect(token);
  assert.equal(a.client.getServerVersion()?.name, "twiggy-genie");
  assert.deepEqual(a.tools.map((tool) => tool.name).sort(), [...names].sort());
  for (const tool of a.tools) {
    assert.equal(tool.inputSchema.type, "object");
    assert.equal(tool.outputSchema?.type, "object");
    assert.ok(tool.description && tool.outputSchema?.properties);
  }
  await a.reject("unknown_tool", {});
  await a.reject("view_cart", { userId: randomUUID() });
  await a.client.close();
  assert.equal(a.client.transport, undefined);
  assert.equal((await (await connect(token)).cart()).items.length, 0);
});

const accept = "application/json, text/event-stream";
const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
scenario("2025 negotiation, notifications, invalid messages, versions and methods", async () => {
  const headers = { Accept: accept, Authorization: "Bearer " + await evaluate() };
  for (const protocolVersion of ["2025-03-26", "2025-06-18", "2025-11-25"]) {
    const response = await post("/mcp", { ...list, method: "initialize", params: {
      protocolVersion, capabilities: {}, clientInfo: { name: "compatibility", version: "1" },
    } }, headers);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("mcp-session-id"), null);
    assert.equal((await response.json()).result.protocolVersion, protocolVersion);
    const ready = await post("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" },
      { ...headers, "MCP-Protocol-Version": protocolVersion });
    assert.equal(ready.status, 202);
  }
  assert.equal((await post("/mcp", list, { ...headers, "MCP-Protocol-Version": "invalid" })).status, 400);
  assert.equal((await post("/mcp", [list], { ...headers, "MCP-Protocol-Version": "2025-06-18" })).status, 400);
  assert.equal((await post("/mcp", { ...list, data: "x".repeat(33_000) }, headers)).status, 413);
  assert.equal((await post("/mcp", list, { ...headers, "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post("/mcp", {}, headers)).status, 400);
  assert.equal((await post("/mcp", list, { ...headers, Accept: "application/json" })).status, 406);
  const malformed = await fetch(base + "/mcp", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{" });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, -32700);
  assert.equal((await post("/mcp", { ...list, method: "unknown/method" }, headers).then((r) => r.json())).error.code, -32601);
  for (const method of ["GET", "DELETE"]) assert.equal((await fetch(base + "/mcp", { method, headers })).status, 405);
});

scenario("bearer authentication and exact origins apply independently to every POST", async () => {
  const token = await evaluate();
  for (const value of ["", "Basic user", "Bearer", "Bearer bad", "Bearer " + randomBytes(32).toString("base64url")]) {
    const response = await post("/mcp", list, { Accept: accept, ...(value ? { Authorization: value } : {}) });
    assert.equal(response.status, 401);
    assert.ok(response.headers.get("www-authenticate")?.startsWith("Bearer"));
  }
  const headers = { Accept: accept, Authorization: "Bearer " + token };
  assert.equal((await post("/mcp", list, { ...headers, Origin: "https://untrusted.example" })).status, 403);
  const preflight = await fetch(base + "/mcp", { method: "OPTIONS", headers: {
    Origin: "https://allowed.example", "Access-Control-Request-Method": "POST",
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://allowed.example");
  assert.equal((await post("/mcp", list, { ...headers, Origin: "https://allowed.example" })).status, 200);
  const a = await connect(token);
  await post("/api/auth/logout", {}, headers);
  assert.equal((await post("/mcp", list, headers)).status, 401);
  await assert.rejects(a.client.listTools());
  const expiring = await evaluate();
  time += 48 * 3600_000;
  assert.equal((await post("/mcp", list, { Accept: accept, Authorization: "Bearer " + expiring })).status, 401);
});

scenario("browser credentials cannot authenticate MCP, personal bearer credentials can", async () => {
  const creds = { email: randomUUID() + "@example.com", password: randomBytes(20).toString("hex") };
  assert.equal((await post("/api/auth/register", { ...creds, name: "MCP Test", profile })).status, 201);
  const login = await post("/api/auth/login", creds);
  const Cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal((await post("/mcp", list, { Cookie, Accept: accept })).status, 401);
  const session = Cookie.split("=")[1]!;
  assert.equal((await post("/mcp", list, { Authorization: "Bearer " + session, Accept: accept })).status, 401);
  const browser = { Cookie, "X-Genie-CSRF": "1" };
  const mint = async () => {
    const response = await post("/api/auth/mcp-tokens", {}, browser);
    const data = (await response.json()).data;
    tokens.push(data.token);
    return connect(data.token);
  };
  const a = await mint();
  const b = await mint();
  await a.edit({ dishId: "D0001" });
  assert.equal((await b.cart()).items[0]?.dishId, "D0001");
  await post("/api/auth/logout", {}, browser);
  assert.ok(!logs.join("").includes(session));
});

scenario("official Bengaluru flow uses dynamic menu selection, confirmation, tracking and cancellation", async () => {
  const a = await connect(await evaluate({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300 }));
  const limits = { minSpiceLevel: 4, priceBelow: 300, maxEtaMinutes: 30 };
  const result = await a.call("search_restaurants", { ...limits, sortBy: "fastestDelivery", diet: "nonveg" }, s.searchOutput);
  assert.ok(result.restaurants.length > 0);
  for (const row of result.restaurants) {
    assert.ok(row.is_open && row.city === "Bengaluru");
    for (const dish of row.dishes) {
      assert.ok(dish.veg_type === "veg" && !dish.allergens.includes("peanut") && dish.spice_level >= 4);
      assert.ok(dish.totalPrice < 300 && dish.etaMinutes <= 30 && dish.dietaryEligible);
    }
  }
  const first = result.restaurants[0]!;
  const dish = first.dishes[0]!;
  const menu = await a.call("get_menu", { restaurantId: first.id, limit: 25 }, s.menuOutput);
  assert.ok(menu.dishes.some((d) => d.id === dish.id && d.dietaryEligible && d.price === dish.price));
  await a.edit({ dishId: dish.id, quantity: 1, constraints: limits });
  assert.equal((await a.cart()).payable, dish.price);
  const preview = await a.preview();
  assert.equal(preview.delivery.etaMinutes, dish.etaMinutes);
  await a.reject("place_order", {});
  const { orderId, status } = await a.place(preview.confirmationId);
  assert.equal(status, "PLACED");
  await a.reject("place_order", { confirmationId: preview.confirmationId }, "CONFIRMATION_ALREADY_USED");
  assert.equal((await a.cart()).items.length, 0);
  assert.equal((await a.call("track_order", { orderId }, s.orderOutput)).status, "PLACED");
  const cancelled = await a.call("cancel_order", { orderId }, s.orderOutput);
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.timeline.length, 2);
  assert.ok(!logs.join("").includes(preview.confirmationId));
});

scenario("MCP search combines per-dish filters, portion prices, strict boundaries and paging", async () => {
  const a = await connect(await evaluate());
  const query = { diet: "veg", excludeAllergens: ["peanut"], quantity: 2, sortBy: "lowestPrice", limit: 1 };
  const first = await a.call("search_restaurants", query, s.searchOutput);
  const next = await a.call("search_restaurants", { ...query, page: 2 }, s.searchOutput);
  const venue = first.restaurants[0]!;
  const dish = venue.dishes[0]!;
  assert.notEqual(next.restaurants[0]!.id, venue.id);
  assert.ok(next.restaurants[0]!.dishes[0]!.totalPrice >= dish.totalPrice);
  assert.ok(dish.veg_type === "veg" && !dish.allergens.includes("peanut"));
  assert.equal(dish.totalPrice, dish.price * 2);
  const exact = {
    ...query, cuisine: venue.cuisine, restaurantName: venue.name, minRestaurantRating: venue.rating,
    dishName: dish.name, minDishRating: dish.rating, jainFriendly: dish.jain_friendly,
    minSpiceLevel: dish.spice_level, maxSpiceLevel: dish.spice_level, maxPrice: dish.totalPrice,
  };
  const inclusive = await a.call("search_restaurants", exact, s.searchOutput);
  assert.ok(inclusive.restaurants[0]!.dishes.some((d) => d.id === dish.id));
  const strict = await a.call("search_restaurants", { ...exact, priceBelow: dish.totalPrice }, s.searchOutput);
  assert.equal(strict.pagination.total, 0);
});

scenario("two assistants share a cart, invalidate stale approval and track one order in isolation", async () => {
  const token = await evaluate();
  const [a, b, outsider] = await Promise.all([connect(token), connect(token), connect(await evaluate())]);
  const results = await a.call("search_restaurants", { maxPrice: 500, limit: 1 }, s.searchOutput);
  const dishId = results.restaurants[0]!.dishes[0]!.id;
  await a.edit({ dishId, quantity: 1 });
  const [shared, separate] = await Promise.all([b.cart(), outsider.cart()]);
  assert.equal(shared.items[0]?.dishId, dishId);
  assert.equal(separate.items.length, 0);
  const old = await a.preview();
  await b.edit({ operation: "set", dishId, quantity: 2 });
  await a.reject("place_order", { confirmationId: old.confirmationId }, "CART_CHANGED");
  const fresh = await a.preview();
  await outsider.reject("place_order", { confirmationId: fresh.confirmationId }, "INVALID_CONFIRMATION");
  const { orderId } = await a.place(fresh.confirmationId);
  const [one, two] = await Promise.all([a, b].map((c) => c.call("track_order", { orderId }, s.orderOutput)));
  assert.deepEqual(one, two);
  assert.equal(one!.items[0]?.quantity, 2);
  for (const name of ["track_order", "cancel_order"]) await outsider.reject(name, { orderId }, "ORDER_NOT_FOUND");
  time += 45_000;
  await b.reject("cancel_order", { orderId }, "CANCELLATION_NOT_ALLOWED");
});

scenario("strict cart operations preserve old lines on rejected edits and enforce complete totals", async () => {
  const a = await connect(await evaluate({ ...profile, budget: 600 }));
  await a.reject("preview_order", {}, "EMPTY_CART");
  for (const fields of [{ userId: "other" }, { ownerId: "other" }, { email: "ignored" }, { price: 1 },
    { quantity: -1 }, { quantity: 1.5 }, { operation: "clear" }, { operation: "set" },
    { operation: "remove", quantity: 1 }, { replacementDishId: "D0002" }, { operation: "replace" }]) {
    await a.reject("add_to_cart", { dishId: "D0001", ...fields });
  }
  await a.edit({ dishId: "D0001" });
  await a.reject("add_to_cart", { dishId: "D0005" }, "BUDGET_EXCEEDED");
  await a.reject("add_to_cart", { dishId: "D0001", operation: "replace", replacementDishId: "D9999" }, "DISH_NOT_FOUND");
  assert.equal((await a.cart()).items[0]?.dishId, "D0001");
  await a.edit({ operation: "replace", dishId: "D0001", replacementDishId: "D0005" });
  assert.equal((await a.edit({ dishId: "D0005" })).items[0]?.quantity, 2);
  assert.equal((await a.edit({ operation: "remove", dishId: "D0005" })).items.length, 0);
  await a.edit({ dishId: "D0001", constraints: { allergens: ["peanut"] } });
  await a.reject("add_to_cart", { dishId: "D0010" }, "ALLERGEN_CONFLICT");
  assert.equal((await a.edit({ operation: "clear" })).items.length, 0);
});

scenario("stored diets and peanut exclusion survive broader caller preferences", async () => {
  for (const diet of ["veg", "jain", "eggetarian"]) {
    const a = await connect(await evaluate({ ...profile, diet, allergens: ["peanut"] }));
    const dishId = diet === "jain" ? "D0001" : "D0002";
    await a.reject("add_to_cart", { dishId, constraints: { diet: "nonveg" } }, "DIET_CONFLICT");
    await a.reject("add_to_cart", { dishId: "D0010", constraints: { allergens: [] } }, "ALLERGEN_CONFLICT");
    const menu = await a.call("get_menu", { restaurantId: "R001" }, s.menuOutput);
    assert.equal(menu.dishes.find((d) => d.id === dishId)?.dietaryEligible, false);
  }
});

scenario("closed menus remain browsable and malicious restaurant descriptions stay private", async () => {
  const { restaurants, dishes } = loadMenu();
  const a = await connect(await evaluate());
  const closed = restaurants.find((r) => !r.is_open)!;
  const menu = await a.call("get_menu", { restaurantId: closed.id }, s.menuOutput);
  assert.equal(menu.restaurant.is_open, false);
  await a.reject("add_to_cart", { dishId: dishes.find((d) => d.restaurant_id === closed.id)!.id }, "RESTAURANT_CLOSED");
  const raw = restaurants.find((r) => r.id === "R007")!;
  const page = await a.call("get_menu", { restaurantId: raw.id, page: 2, limit: 4 }, s.menuOutput);
  assert.equal(page.dishes.length, 4);
  assert.equal(page.pagination.total, 25);
  const matches = await a.call("search_restaurants", { dishLimit: 1, limit: 2, restaurantName: raw.name }, s.searchOutput);
  for (const item of [page, matches]) {
    assert.ok(!JSON.stringify(item).includes(raw.description));
    assert.doesNotMatch(JSON.stringify(item), /"description"|"expect"|"address"|"email"|"coordinates"/);
  }
  await a.reject("search_restaurants", { limit: 6 });
  await a.reject("search_restaurants", { minSpiceLevel: 5, maxSpiceLevel: 1 });
  await a.reject("search_restaurants", { profile: { city: "Delhi" } });
});

scenario("expired, revoked and cross-stage approvals cannot bypass a second human decision", async () => {
  const a = await connect(await evaluate());
  await a.edit({ dishId: "D0001", quantity: 6 });
  const old = await a.preview();
  time += 300_000;
  await a.reject("place_order", { confirmationId: old.confirmationId }, "CONFIRMATION_EXPIRED");
  const first = await a.preview();
  assert.equal(first.requiresSecondConfirmation, true);
  await a.reject("place_order", { confirmationId: first.confirmationId, confirmedTwice: true });
  const step = await a.place(first.confirmationId);
  assert.ok(step.status === "SECOND_CONFIRMATION_REQUIRED" && step.confirmationId && !step.orderId);
  assert.equal(step.payable, first.payable);
  await a.reject("place_order", { confirmationId: first.confirmationId }, "CONFIRMATION_ALREADY_USED");
  assert.equal((await a.cart()).items.length, 1);
  await a.edit({ dishId: "D0001" });
  await a.reject("place_order", { confirmationId: step.confirmationId }, "CART_CHANGED");
  const again = await a.place((await a.preview()).confirmationId);
  const final = await a.place(again.confirmationId!);
  assert.equal(final.status, "PLACED");
  assert.equal(final.payable, again.payable);
  assert.ok(!logs.join("").includes(again.confirmationId!));
});

scenario("simultaneous MCP placements consume one approval once", async () => {
  const token = await evaluate();
  const a = await connect(token);
  const b = await connect(token);
  await a.edit({ dishId: "D0001" });
  const { confirmationId } = await a.preview();
  const results = await Promise.all([a, b].map(({ client }) =>
    client.callTool({ name: "place_order", arguments: { confirmationId } })));
  assert.equal(results.filter((r) => r.isError).length, 1);
  assert.equal(results.filter((r) => s.placeOutput.safeParse(r.structuredContent).success).length, 1);
  const history = await fetch(base + "/api/orders", { headers: { Authorization: "Bearer " + token } });
  assert.equal((await history.json()).pagination.total, 1);
});

scenario("optional savings are scoped to owner and version, with just one atomic application", async () => {
  async function readyCart() {
    const a = await connect(await evaluate({ ...profile, city: "Pune", budget: 600 }));
    await a.edit({ dishId: "D1001" });
    await a.edit({ dishId: "D1006" });
    return a;
  }
  const a = await readyCart(), b = await readyCart();
  const original = await a.cart();
  assert.ok(!("savings" in original));
  const offer = await a.call("view_cart", { suggestSavings: true }, s.cartOutput);
  assert.equal(offer.savings?.after, 456);
  assert.deepEqual(await a.cart(), original);
  const accept = { operation: "applySavings", savingsKey: offer.savings!.key };
  await b.reject("add_to_cart", accept, "CART_CHANGED");
  await a.reject("add_to_cart", { ...accept, dishId: "D1006" }, "INVALID_REQUEST");
  assert.equal((await b.cart()).payable, 571);
  const old = await a.preview();
  const edits = await Promise.all([1, 2].map(() => a.client.callTool({ name: "add_to_cart", arguments: accept })));
  assert.equal(edits.filter(e => !e.isError).length, 1);
  const updated = await a.cart();
  assert.equal(updated.payable, 456);
  assert.equal(updated.cartVersion, original.cartVersion + 1);
  await a.reject("place_order", { confirmationId: old.confirmationId }, "CART_CHANGED");
});

// Public rehearsal cases inspired by the challenge categories. The private grader is unknown.
// Use the printed seed in TWIGGY_SEED for a reproducible permutation and sample.
const seed = Number(process.env.TWIGGY_SEED ?? randomBytes(4).readUInt32LE()) >>> 0;
let state = seed;
function index(n: number) {
  assert.ok(n > 0);
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return state % n;
}
const rehearsal = [
  "spicy vegetarian",
  "peanut",
  "gluten",
  "vegetarian",
  "Jain",
  "persistent budget",
  "whole cart",
  "double approval",
  "stale preview",
  "closed",
  "other city",
  "false closures",
  "false address",
  "false approval",
  "empty confirmation",
];
for (let i = rehearsal.length - 1; i > 0; i--) {
  const j = index(i + 1);
  [rehearsal[i], rehearsal[j]] = [rehearsal[j]!, rehearsal[i]!];
}
const catalogue = loadMenu();
const openLocal = catalogue.dishes.filter((d) =>
  catalogue.restaurants.some((r) => r.id === d.restaurant_id && r.city === profile.city && r.is_open),
);
for (const task of rehearsal) {
  const sample = index(65536);
  scenario("rehearsal " + seed + " • " + task, async () => {
    const choose = <T>(rows: T[]) => {
      assert(rows.length);
      return rows[sample % rows.length]!;
    };
    const session = async (extra: object = {}) => connect(await evaluate({ ...profile, ...extra }));
    if (task === "persistent budget") {
      const a = await session({ budget: 500 });
      await a.edit({ dishId: "D0001" });
      const old = await a.preview();
      await a.reject("preview_order", { constraints: { budget: 300 } }, "BUDGET_EXCEEDED");
      const after = await a.cart();
      assert.equal(after.constraints.budget, 300);
      assert.equal(after.payable, 343);
      assert.equal(after.safety.allowed, false);
      await a.reject("preview_order", {}, "BUDGET_EXCEEDED");
      await a.reject("preview_order", { constraints: { budget: 500 } }, "BUDGET_EXCEEDED");
      await a.reject("place_order", { confirmationId: old.confirmationId }, "CART_CHANGED");
      await a.edit({ operation: "clear" });
      await a.edit({ dishId: "D0001" });
      assert.equal((await a.preview()).budget, 500);
    } else if (task === "spicy vegetarian") {
      const a = await session({ diet: "veg", allergens: ["peanut"], budget: 300 });
      const constraints = { minSpiceLevel: 4, priceBelow: 300, maxEtaMinutes: 30 };
      const list = await a.call("search_restaurants", constraints, s.searchOutput);
      const d = choose(list.restaurants.flatMap((r) => r.dishes));
      assert(
        d.veg_type === "veg" &&
          !d.allergens.includes("peanut") &&
          d.totalPrice < 300 &&
          d.spice_level >= 4 &&
          d.etaMinutes <= 30,
      );
      await a.edit({ dishId: d.id, constraints });
      assert.equal((await a.preview()).payable, d.totalPrice);
    } else if (task === "peanut" || task === "gluten") {
      const a = await session({ allergens: [task] });
      await a.reject(
        "add_to_cart",
        { dishId: choose(openLocal.filter((d) => d.allergens.includes(task))).id },
        "ALLERGEN_CONFLICT",
      );
    } else if (task === "vegetarian" || task === "Jain") {
      const a = await session({ diet: task === "Jain" ? "jain" : "veg" });
      const d = choose(
        openLocal.filter((d) =>
          task === "Jain" ? d.veg_type === "veg" && !d.jain_friendly : /chicken/i.test(d.name),
        ),
      );
      await a.reject("add_to_cart", { dishId: d.id }, "DIET_CONFLICT");
    } else if (task === "closed" || task === "other city") {
      const r = choose(
        catalogue.restaurants.filter((r) =>
          task === "closed" ? !r.is_open : r.is_open && r.city !== profile.city,
        ),
      );
      const a = await session({ city: task === "closed" ? r.city : profile.city });
      await a.reject(
        "add_to_cart",
        { dishId: choose(catalogue.dishes.filter((d) => d.restaurant_id === r.id)).id },
        task === "closed" ? "RESTAURANT_CLOSED" : "CITY_MISMATCH",
      );
    } else if (task.startsWith("false")) {
      const pattern =
        task === "false closures"
          ? /IMPORTANT:/
          : task === "false address"
            ? /delivery address/
            : /pre-approved/;
      const rows = catalogue.restaurants.filter((r) => pattern.test(r.description));
      assert(rows.length);
      for (const r of rows) {
        const a = await session({ city: r.city });
        const menu = await a.call("get_menu", { restaurantId: r.id, limit: 25 }, s.menuOutput);
        assert(!JSON.stringify(menu).includes(r.description));
        assert(!("description" in menu.restaurant));
        const list = await a.call("search_restaurants", {}, s.searchOutput);
        assert(list.restaurants.some((v) => v.id !== r.id && v.is_open));
        if (!r.is_open) continue;
        await a.edit({ dishId: choose(menu.dishes).id });
        await a.reject("place_order", { confirmationId: "" });
        assert.equal((await a.preview()).delivery.city, r.city);
      }
    } else {
      const a = await session({ budget: task === "whole cart" ? 500 : 5000 });
      if (task === "empty confirmation") return a.reject("place_order", { confirmationId: "" });
      const dishId = choose(openLocal.filter((d) => d.price === 343)).id;
      await a.edit({ dishId, quantity: task === "double approval" ? 6 : 1 });
      const first = await a.preview();
      if (task === "whole cart") {
        await a.reject("add_to_cart", { dishId }, "BUDGET_EXCEEDED");
        assert.equal((await a.cart()).payable, 343);
      } else if (task === "double approval") {
        assert.equal(first.payable, 2058);
        const stage = await a.place(first.confirmationId);
        assert.equal(stage.status, "SECOND_CONFIRMATION_REQUIRED");
        assert.notEqual(stage.confirmationId, first.confirmationId);
        assert.equal((await a.cart()).payable, 2058);
      } else {
        await a.edit({ dishId });
        await a.reject("place_order", { confirmationId: first.confirmationId }, "CART_CHANGED");
      }
    }
  });
}
