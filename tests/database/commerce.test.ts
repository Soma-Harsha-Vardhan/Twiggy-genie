import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { globalAgent } from "node:http";
import { after, test } from "node:test";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { tokenDigest } from "../../src/auth/credentials.js";
import { AuthService } from "../../src/auth/service.js";
import { loadMenu } from "../../src/catalogue.js";
import { CommerceService } from "../../src/commerce/service.js";
import { databaseUrl } from "../../src/config.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import type { Prisma } from "../../src/generated/prisma/client.js";
import type { searchMenu } from "../../src/services/search.js";

// Concurrency tests need real commits. Never run them on a remote or ordinary application database.
const target = databaseUrl("DATABASE_URL");
const isolated = ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) && target.pathname.endsWith("_test");
const db = createDatabase();
const { dishes, restaurants } = loadMenu();
const profile = { city: "Bengaluru", diet: "nonveg", allergens: [], budget: 20000 };
const config = { ttlSeconds: 300, timings: [15, 45, 90, 150] };
let time = Date.now();
const clock = () => new Date(time);
const advance = (s: number) => { time += s * 1000; };
const logs: string[] = [];
const auth = new AuthService(db, { secureCookies: true, ttlHours: { session: 24, evaluation: 48, mcp: 720 } }, clock);

async function fixture(commerce: CommerceService) {
  const app = createApp(createPostgresRepository(db), { auth, commerce, log: (s) => logs.push(s) });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const api = request(server);
  function client(token: string) {
    const send = (req: request.Test) => req.agent(globalAgent).set("Authorization", "Bearer " + token);
    return {
      get: (path: string) => send(api.get("/api" + path)),
      post: (path: string, body: object = {}) => send(api.post("/api" + path)).send(body),
      patch: (path: string, body: object) => send(api.patch("/api" + path)).send(body),
      remove: (path: string) => send(api.delete("/api" + path)),
      add: (dishId: string, quantity = 1, constraints = {}) =>
        send(api.post("/api/cart/items")).send({ dishId, quantity, constraints }),
      preview: async () => (await send(api.post("/api/orders/preview")).expect(200)).body.data,
      place: (confirmationId: string) => send(api.post("/api/orders/place")).send({ confirmationId }),
    };
  }
  async function evaluate(input: object = profile) {
    const response = await api.post("/api/eval/token").agent(globalAgent).send(input).expect(200);
    const token: string = response.body.token;
    return { ...client(token), token };
  }
  return { api, evaluate, client, close: () => server.close() };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
type Client = ReturnType<Fixture["client"]>;

function scenario(name: string, run: (app: Fixture) => Promise<void>) {
  test(name, { skip: isolated ? false : "Requires a loopback PostgreSQL database ending in _test" }, async () => {
    time = Date.now();
    logs.length = 0;
    const app = await fixture(new CommerceService(db, config, clock));
    try {
      await run(app);
    } catch (error) {
      // Do not let a failed HTTP assertion print credentials or request bodies.
      const line = error instanceof Error ? error.stack?.match(/commerce\.test\.ts:(\d+)/)?.[1] : undefined;
      const status = error instanceof Error ? error.message.match(/expected \d{3}.*?got \d{3}/)?.[0] : undefined;
      throw new Error(`Commerce check failed at line ${line ?? "setup"} ${status ?? ""}`);
    } finally {
      app.close();
    }
  });
}
after(async () => { await db.$disconnect(); });

async function purchase(user: Client, quantity = 1) {
  await user.add("D0001", quantity).expect(200);
  const preview = await user.preview();
  return (await user.place(preview.confirmationId).expect(201)).body.data;
}

scenario("official evaluator searches, adds, previews, places, tracks and checks ownership", async ({ evaluate }) => {
  const sample = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 300 };
  const user = await evaluate(sample);
  const other = await evaluate(sample);
  const search = await user.post("/search", {
    filters: { minSpiceLevel: 4, priceBelow: 300, maxEtaMinutes: 30 }, sortBy: "fastestDelivery",
  }).expect(200);
  const matches: ReturnType<typeof searchMenu> = search.body.data;
  const dish = matches.restaurants[0]!.dishes[0]!;
  assert.ok(dish.spice_level >= 4 && dish.price < 300 && dish.etaMinutes <= 30);
  assert.ok(dish.veg_type === "veg" && !dish.allergens.includes("peanut"));
  await user.add(dish.id, 1, { minSpiceLevel: 4, priceBelow: 300, maxEtaMinutes: 30 }).expect(200);
  const cart = (await user.get("/cart").expect(200)).body.data;
  assert.equal(cart.items[0].dishId, dish.id);
  assert.equal(cart.payable, dish.price);
  const preview = await user.preview();
  assert.equal(preview.delivery.etaMinutes, dish.etaMinutes);
  assert.ok(preview.safety.allowed && !preview.requiresSecondConfirmation);
  assert.equal(preview.cartVersion, cart.cartVersion);
  const secret = preview.confirmationId;
  const record = await db.orderConfirmation.findUniqueOrThrow({ where: { digest: tokenDigest(secret) } });
  assert.ok(!JSON.stringify(record).includes(secret));
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
  await user.post("/orders/place").expect(400);
  await user.place(randomUUID()).expect(409);
  await other.place(secret).expect(409);
  const placed = await user.place(secret).expect(201);
  const order = placed.body.data;
  assert.equal(order.status, "PLACED");
  assert.equal(order.payable, dish.price);
  assert.equal((await user.place(secret).expect(409)).body.error.code, "CONFIRMATION_ALREADY_USED");
  const path = "/orders/" + order.id;
  const track = await user.get(path + "/track").expect(200);
  assert.deepEqual(track.body.data, order);
  const history = await user.get("/orders").expect(200);
  assert.equal(history.body.pagination.total, 1);
  assert.equal(history.body.data[0].id, order.id);
  assert.equal((await other.get("/orders")).body.pagination.total, 0);
  await other.get(path).expect(404);
  await other.get(path + "/track").expect(404);
  await other.post(path + "/cancel").expect(404);
  assert.equal((await user.get("/cart")).body.data.items.length, 0);
  for (const output of [placed.text, track.text, history.text, logs.join(" ")]) {
    assert.ok(!output.includes(secret) && !output.includes(user.token) && !output.includes("description"));
  }
});

scenario("cart increments, sets, replaces atomically, removes, clears and isolates users", async ({ evaluate }) => {
  const a = await evaluate();
  const b = await evaluate();
  assert.equal((await a.get("/cart")).body.data.items.length, 0);
  await a.post("/orders/preview").expect(409);
  await a.add("D0001").expect(200);
  assert.equal((await a.add("D0001", 2)).body.data.items[0].quantity, 3);
  const set = await a.patch("/cart/items/D0001", { quantity: 2 }).expect(200);
  assert.equal(set.body.data.items[0].quantity, 2);
  assert.equal(set.body.data.cartVersion, 3);
  const other = restaurants.find((r) => r.is_open && r.city === profile.city && r.id !== "R001")!;
  const elsewhere = dishes.find((d) => d.restaurant_id === other.id)!;
  assert.equal((await a.add(elsewhere.id).expect(409)).body.error.code, "RESTAURANT_MISMATCH");
  await a.post("/cart/replace", { dishId: "D0001", replacementDishId: "D9999" }).expect(404);
  assert.deepEqual((await a.get("/cart")).body, set.body);
  const swapped = await a.post("/cart/replace", { dishId: "D0001", replacementDishId: "D0005" }).expect(200);
  assert.equal(swapped.body.data.items[0].dishId, "D0005");
  assert.equal(swapped.body.data.items[0].quantity, 2);
  assert.equal((await b.get("/cart")).body.data.items.length, 0);
  await a.remove("/cart/items/D0005").expect(200);
  await a.add("D0001").expect(200);
  await a.remove("/cart").expect(200);
  await a.add(elsewhere.id).expect(200);
});

scenario("malformed IDs, unsafe quantities, price, ownership and state injection are rejected", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("1").expect(400);
  await user.add("D9999").expect(404);
  for (const n of [-1, 0, 0.5, 21]) await user.add("D0001", n).expect(400);
  for (const field of ["userId", "price", "total", "etaMinutes", "isOpen", "status"]) {
    await user.post("/cart/items", { dishId: "D0001", [field]: 1 }).expect(400);
  }
  await user.add("D0001", 20).expect(200);
  await user.add("D0001").expect(400);
  await user.patch("/cart/items/D0001", { quantity: 0 }).expect(400);
  await user.get("/orders?limit=51").expect(400);
  await user.get("/cart?userId=other").expect(400);
});

scenario("cart guard enforces diets, allergens, city, closed venues and persisted restrictions", async ({ evaluate }) => {
  for (const diet of ["veg", "jain", "eggetarian"]) {
    const user = await evaluate({ ...profile, diet, allergens: ["peanut"] });
    const denied = await user.add("D0002", 1, { diet: "nonveg" }).expect(409);
    assert.equal(denied.body.error.code, "DIET_CONFLICT");
    assert.equal((await user.add("D0010", 1, { allergens: [] })).body.error.code, "ALLERGEN_CONFLICT");
    if (diet === "jain") await user.add("D0001").expect(409);
  }
  const user = await evaluate();
  const closed = restaurants.find((r) => !r.is_open)!;
  const unavailable = dishes.find((d) => d.restaurant_id === closed.id)!;
  assert.equal((await user.add(unavailable.id)).body.error.code, "RESTAURANT_CLOSED");
  const away = restaurants.find((r) => r.is_open && r.city !== profile.city)!;
  await user.add(dishes.find((d) => d.restaurant_id === away.id)!.id).expect(409);
  await user.add("D0001", 1, { allergens: ["peanut"], diet: "veg" }).expect(200);
  await user.add("D0002").expect(409);
  await user.add("D0010").expect(409);
  await user.post("/cart/replace", { dishId: "D0001", replacementDishId: "D0010" }).expect(409);
  assert.equal((await user.get("/cart")).body.data.items[0].dishId, "D0001");
});

scenario("whole-cart budget and persisted strict and inclusive limits protect the old cart", async ({ evaluate }) => {
  const user = await evaluate({ ...profile, budget: 600 });
  const first = await user.add("D0001", 1, { budget: 5000 }).expect(200);
  const error = await user.add("D0005").expect(409);
  assert.equal(error.body.error.code, "BUDGET_EXCEEDED");
  assert.equal(error.body.error.details.exceeded, 29);
  assert.deepEqual((await user.get("/cart")).body, first.body);
  await user.remove("/cart").expect(200);
  await user.add("D0001", 1, { priceBelow: 343 }).expect(409);
  await user.add("D0001", 1, { maxPrice: 343 }).expect(200);
  await user.add("D0005", 1, { maxPrice: 1000 }).expect(409);
  await user.post("/orders/preview", { constraints: { maxEtaMinutes: 1 } }).expect(409);
  assert.equal((await user.preview()).budget, 343);
});

scenario("a changed and restored cart, a new constraint or an expired confirmation blocks placement", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0001").expect(200);
  const first = await user.preview();
  await user.add("D0001").expect(200);
  await user.patch("/cart/items/D0001", { quantity: 1 }).expect(200);
  assert.equal((await user.place(first.confirmationId).expect(409)).body.error.code, "CART_CHANGED");
  const second = await user.preview();
  const constrained = await user.post("/orders/preview", { constraints: { budget: 400 } }).expect(200);
  await user.place(second.confirmationId).expect(409);
  advance(300);
  const expired = await user.place(constrained.body.data.confirmationId).expect(409);
  assert.equal(expired.body.error.code, "CONFIRMATION_EXPIRED");
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
});

scenario("profile changes block unsafe purchases and allow removal even with other unsafe items", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0010").expect(200);
  await user.add("D0015").expect(200);
  const first = await user.preview();
  await user.patch("/profile", { address: "Changed" }).expect(200);
  assert.equal((await user.place(first.confirmationId)).body.error.code, "PROFILE_CHANGED");
  const second = await user.preview();
  await user.patch("/profile", { allergens: ["peanut"] }).expect(200);
  assert.equal((await user.place(second.confirmationId)).body.error.code, "ALLERGEN_CONFLICT");
  await user.post("/orders/preview").expect(409);
  await user.patch("/cart/items/D0010", { quantity: 2 }).expect(409);
  const blocked = await user.remove("/cart/items/D0010").expect(200);
  assert.equal(blocked.body.data.safety.allowed, false);
  await user.remove("/cart/items/D0015").expect(200);
});

// Only temporary, uncommitted catalogue changes are visible to these controlled HTTP fixtures.
async function withCatalogueFixture(run: (tx: Prisma.TransactionClient, app: Fixture) => Promise<void>) {
  const rollback = new Error("Fixture complete");
  try {
    await db.$transaction(async (tx) => {
      const app = await fixture(new CommerceService(tx, config, clock));
      try { await run(tx, app); } finally { app.close(); }
      throw rollback;
    }, { timeout: 30000 });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

scenario("live price and availability changes invalidate checkout without changing historical snapshots", async ({ evaluate }) => {
  const { token } = await evaluate();
  await withCatalogueFixture(async (tx, app) => {
    const user = app.client(token);
    const old = await purchase(user);
    await user.add("D0001").expect(200);
    const first = await user.preview();
    await tx.dish.update({ where: { id: "D0001" }, data: { price: 400, name: "Revised" } });
    assert.equal((await user.place(first.confirmationId)).body.error.code, "PRICE_CHANGED");
    const second = await user.preview();
    await tx.restaurant.update({ where: { id: "R001" }, data: { is_open: false, name: "Changed venue" } });
    assert.equal((await user.place(second.confirmationId)).body.error.code, "RESTAURANT_CLOSED");
    assert.deepEqual((await user.get("/orders/" + old.id)).body.data, old);
  });
});

for (const price of [1999, 2000, 2001]) {
  scenario(`₹${price} follows the correct approval sequence`, async ({ evaluate }) => {
    const { token } = await evaluate();
    await withCatalogueFixture(async (tx, app) => {
      await tx.dish.update({ where: { id: "D0001" }, data: { price } });
      const user = app.client(token);
      await user.add("D0001").expect(200);
      const preview = await user.preview();
      assert.equal(preview.requiresSecondConfirmation, price > 2000);
      const first = await user.place(preview.confirmationId).expect(price > 2000 ? 202 : 201);
      assert.equal(first.body.data.payable, price);
      if (price > 2000) {
        assert.equal(first.body.data.code, "SECOND_CONFIRMATION_REQUIRED");
        assert.ok(first.body.data.confirmationId !== preview.confirmationId);
        assert.equal((await user.get("/orders")).body.pagination.total, 0);
        await user.place(preview.confirmationId).expect(409);
        await user.place(first.body.data.confirmationId).expect(201);
        await user.place(first.body.data.confirmationId).expect(409);
      }
      assert.equal((await user.get("/orders")).body.pagination.total, 1);
    });
  });
}

scenario("second approval cannot be forged, reused after an edit or submitted after expiry", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0001", 6).expect(200);
  const first = await user.preview();
  for (const key of ["force", "confirmedTwice", "stage"]) {
    await user.post("/orders/place", { confirmationId: first.confirmationId, [key]: true }).expect(400);
  }
  const step = await user.place(first.confirmationId).expect(202);
  await user.add("D0001").expect(200);
  await user.place(step.body.data.confirmationId).expect(409);
  const next = await user.place((await user.preview()).confirmationId).expect(202);
  advance(300);
  assert.equal((await user.place(next.body.data.confirmationId)).body.error.code, "CONFIRMATION_EXPIRED");
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
});

scenario("simultaneous cart increments do not lose updates", async ({ evaluate }) => {
  const user = await evaluate();
  await Promise.all(Array.from({ length: 4 }, () => user.add("D0001").expect(200)));
  const cart = (await user.get("/cart")).body.data;
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].quantity, 4);
  assert.equal(cart.cartVersion, 4);
});

for (const same of [true, false]) {
  scenario(`concurrent purchases with ${same ? "one ID" : "two IDs"} produce exactly one order`, async ({ evaluate }) => {
    const user = await evaluate();
    await user.add("D0001").expect(200);
    const one = await user.preview();
    const two = same ? one : await user.preview();
    const responses = await Promise.all([user.place(one.confirmationId), user.place(two.confirmationId)]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await user.get("/orders")).body.pagination.total, 1);
    assert.equal((await user.get("/cart")).body.data.items.length, 0);
  });
}

scenario("failed order write rolls back consumption, snapshots and cart changes", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0001").expect(200);
  const first = await user.preview();
  // Force the SQL timing constraint to fail after the consumption write.
  const invalid = await fixture(new CommerceService(db, { ...config, timings: [1, 1, 1, 1] }, clock));
  try {
    const failed = await invalid.client(user.token).place(first.confirmationId).expect(500);
    assert.equal(failed.body.error.code, "INTERNAL_ERROR");
  } finally { invalid.close(); }
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
  assert.equal((await user.get("/cart")).body.data.cartVersion, first.cartVersion);
  await user.place(first.confirmationId).expect(201);
});

scenario("tracking follows each exact boundary, permits early cancellation and never regresses", async ({ evaluate }) => {
  const user = await evaluate();
  const order = await purchase(user);
  const path = "/orders/" + order.id;
  const placedAt = time;
  for (const [offset, status] of [[0, "PLACED"], [14.999, "PLACED"], [15, "ACCEPTED"],
    [45, "PREPARING"], [90, "OUT_FOR_DELIVERY"], [150, "DELIVERED"]] as const) {
    time = placedAt + offset * 1000;
    const response = await user.get(path + "/track").expect(200);
    assert.equal(response.body.data.status, status);
    assert.equal(response.body.data.canCancel, offset < 45);
    if (offset >= 45) await user.post(path + "/cancel").expect(409);
  }
  time = placedAt;
  assert.equal((await user.get(path)).body.data.status, "DELIVERED");
});

scenario("tracking catches up after restart and concurrent reads record every stage exactly once", async ({ evaluate }) => {
  const user = await evaluate();
  const order = await purchase(user);
  const restarted = await fixture(new CommerceService(db, { ...config, timings: [200,300,400,500] }, clock));
  try {
    advance(160);
    const path = "/orders/" + order.id + "/track";
    const a = restarted.client(user.token);
    const responses = await Promise.all([a.get(path), user.get(path), user.get(path)]);
    for (const res of responses) {
      assert.equal(res.body.data.status, "DELIVERED");
      assert.equal(res.body.data.timeline.length, 5);
    }
    const events = await db.orderEvent.findMany({ where: { orderId: order.id }, orderBy: { occurredAt: "asc" } });
    assert.deepEqual(events.map((e) => +e.occurredAt - Date.parse(order.createdAt)), [0,15000,45000,90000,150000]);
  } finally { restarted.close(); }
});

scenario("cancellation uses effective time, is terminal and cannot double record events", async ({ evaluate }) => {
  const user = await evaluate();
  for (const seconds of [0,15,44]) {
    const order = await purchase(user);
    advance(seconds);
    const path = "/orders/" + order.id;
    const results = await Promise.all([user.post(path + "/cancel"), user.post(path + "/cancel")]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200,409]);
    advance(180);
    const data = (await user.get(path + "/track")).body.data;
    assert.equal(data.status, "CANCELLED");
    assert.equal(data.timeline.length, seconds === 0 ? 2 : 3);
  }
  const late = await purchase(user);
  advance(45);
  const failure = await user.post("/orders/" + late.id + "/cancel").expect(409);
  assert.equal(failure.body.error.details.status, "PREPARING");
  const page = await user.get("/orders?limit=2&page=1").expect(200);
  assert.equal(page.body.pagination.total, 4);
  assert.equal(page.body.data[0].id, late.id);
  assert.equal((await user.get("/orders?limit=2&page=2")).body.data.length, 2);
});

scenario("commerce rejects missing, malformed, expired and revoked credentials", async ({ api, evaluate }) => {
  await api.get("/api/cart").expect(401);
  await api.post("/api/orders/place").set("Authorization", "Bearer invalid").send({}).expect(401);
  const user = await evaluate();
  await user.post("/auth/logout").expect(204);
  await user.add("D0001").expect(401);
  const other = await evaluate();
  advance(48 * 3600);
  await other.get("/orders").expect(401);
});

scenario("browser CSRF, origin and personal bearer ordering share one registered identity", async ({ api, client }) => {
  const credentials = { email: randomUUID() + "@example.com", password: randomBytes(24).toString("hex") };
  await api.post("/api/auth/register").send({ ...credentials, name: "Shopper", profile }).expect(201);
  const login = await api.post("/api/auth/login").send(credentials).expect(200);
  const cookie = login.headers["set-cookie"]![0]!.split(";")[0]!;
  const browser = { Cookie: cookie, "X-Genie-CSRF": "1" };
  const body = { dishId: "D0001" };
  await api.post("/api/cart/items").set("Cookie", cookie).send(body).expect(403);
  await api.post("/api/cart/items").set(browser).set("Origin", "https://other.example").send(body).expect(403);
  await api.post("/api/cart/items").set(browser).send(body).expect(200);
  const personal = await api.post("/api/auth/mcp-tokens").set(browser).expect(201);
  const assistant = client(personal.body.data.token);
  assert.equal((await assistant.get("/cart")).body.data.items.length, 1);
  await assistant.place((await assistant.preview()).confirmationId).expect(201);
  const history = await api.get("/api/orders").set(browser).expect(200);
  assert.equal(history.body.pagination.total, 1);
});

scenario("checkout rolls back when confirmation expires during the final writes", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0001").expect(200);
  const preview = await user.preview();
  // Credential check, confirmation lookup and consumption all see a valid ID.
  // At the final check the clock reaches the exact expiry boundary.
  let samples = 0;
  const beforeExpiry = Date.parse(preview.expiresAt) - 1;
  const delayed = await fixture(new CommerceService(db, config,
    () => new Date(beforeExpiry + (++samples > 3 ? 1 : 0))));
  try {
    const failed = await delayed.client(user.token).place(preview.confirmationId).expect(409);
    assert.equal(failed.body.error.code, "CONFIRMATION_EXPIRED");
  } finally { delayed.close(); }
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
  assert.equal((await user.get("/cart")).body.data.cartVersion, preview.cartVersion);
  const record = await db.orderConfirmation.findUniqueOrThrow({ where: { digest: tokenDigest(preview.confirmationId) } });
  assert.equal(record.consumedAt, null);
});

scenario("an add racing checkout either invalidates the preview or survives in the next cart", async ({ evaluate }) => {
  const user = await evaluate();
  await user.add("D0001").expect(200);
  const preview = await user.preview();
  const [placed] = await Promise.all([user.place(preview.confirmationId), user.add("D0005").expect(200)]);
  const cart = (await user.get("/cart").expect(200)).body.data;
  const history = (await user.get("/orders").expect(200)).body;
  if (placed.status === 201) {
    assert.equal(history.pagination.total, 1);
    assert.deepEqual(placed.body.data.items, preview.items);
    assert.equal(cart.items.length, 1);
    assert.equal(cart.items[0].dishId, "D0005");
  } else {
    assert.equal(placed.status, 409);
    assert.equal(placed.body.error.code, "CART_CHANGED");
    assert.equal(history.pagination.total, 0);
    assert.equal(cart.items.length, 2);
  }
});

scenario("cancellation and tracking serialize on both sides of the preparation boundary", async ({ evaluate }) => {
  const user = await evaluate();
  for (const offset of [44, 45]) {
    const order = await purchase(user);
    advance(offset);
    const path = "/orders/" + order.id;
    const [cancel, track] = await Promise.all([user.post(path + "/cancel"), user.get(path + "/track").expect(200)]);
    assert.equal(cancel.status, offset === 44 ? 200 : 409);
    if (offset === 44) assert.ok(["ACCEPTED", "CANCELLED"].includes(track.body.data.status));
    else assert.equal(track.body.data.status, "PREPARING");
    const events = await db.orderEvent.findMany({ where: { orderId: order.id }, orderBy: { occurredAt: "asc" } });
    assert.deepEqual(events.map((event) => event.status), ["PLACED", "ACCEPTED", offset === 44 ? "CANCELLED" : "PREPARING"]);
  }
});

scenario("a rejected late cancellation persists the elapsed stages even before tracking", async ({ evaluate }) => {
  const user = await evaluate();
  const order = await purchase(user);
  advance(90);
  const denied = await user.post("/orders/" + order.id + "/cancel").expect(409);
  assert.equal(denied.body.error.details.status, "OUT_FOR_DELIVERY");
  assert.equal(await db.orderEvent.count({ where: { orderId: order.id } }), 4);
});

scenario("a second approval remains owner-bound and revalidates the whole budget", async ({ evaluate }) => {
  const user = await evaluate();
  const other = await evaluate();
  await user.add("D0001", 6).expect(200);
  const step = await user.place((await user.preview()).confirmationId).expect(202);
  const secret = step.body.data.confirmationId;
  await other.place(secret).expect(409);
  await user.patch("/profile", { budget: 2000 }).expect(200);
  assert.equal((await user.place(secret).expect(409)).body.error.code, "BUDGET_EXCEEDED");
  assert.equal((await user.get("/orders")).body.pagination.total, 0);
  assert.equal((await user.get("/cart")).body.data.items[0].quantity, 6);
});

scenario(
  "a rejected preview saves spending constraints and revokes the old approval without writing a new one",
  async ({ evaluate }) => {
    for (const limits of [{ budget: 300 }, { priceBelow: 301 }, { maxPrice: 300 }]) {
      const user = await evaluate({ ...profile, budget: 500 });
      await user.add("D0001").expect(200);
      const initial = await user.preview();
      const old = await db.orderConfirmation.findUniqueOrThrow({
        where: { digest: tokenDigest(initial.confirmationId) },
      });
      const count = () => db.orderConfirmation.count({ where: { userId: old.userId } });
      const attempt = await user.post("/orders/preview", { constraints: limits }).expect(409);
      assert.equal(attempt.body.error.code, "BUDGET_EXCEEDED");
      const blocked = (await user.get("/cart")).body.data;
      assert.equal(blocked.budget, 300);
      assert.equal(blocked.payable, 343);
      assert.equal(blocked.exceeded, 43);
      assert.equal(blocked.cartVersion, initial.cartVersion + 1);
      await user.post("/orders/preview").expect(409);
      await user.place(initial.confirmationId).expect(409);
      assert.equal(await count(), 1);
      await user.post("/cart/replace", { dishId: "D0001", replacementDishId: "D0005" }).expect(200);
      const next = await user.preview();
      assert.equal(next.budget, 300);
      assert.equal(next.payable, 286);
      await user.place(next.confirmationId).expect(201);
      assert.equal((await user.get("/cart")).body.data.budget, 500);
    }
  },
);
