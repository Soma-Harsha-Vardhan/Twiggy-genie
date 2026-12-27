import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { AuthService } from "../../src/auth/service.js";
import { CommerceService } from "../../src/commerce/service.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import { databaseUrl } from "../../src/config.js";
import { labCase } from "../../src/lab.js";
import type { Kitchens } from "../../src/dining.js";
const target = databaseUrl("DATABASE_URL");
const local =
  ["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) &&
  target.pathname.endsWith("_test") &&
  !target.search;
test("Dining and rollback sandbox", { skip: !local }, async (t) => {
  const db = createDatabase();
  t.after(() => db.$disconnect());
  const auth = new AuthService(db);
  const app = createApp(createPostgresRepository(db), {
    auth,
    labDb: db,
    voice: async () => 'two dosas',
    commerce: new CommerceService(db),
    log: () => {},
  });
  const profile = {
    city: "Bengaluru" as const,
    allergens: ["peanut" as const],
    diet: "veg" as const,
    budget: 1000,
  };
  const a = "Bearer " + (await auth.evaluate(profile)),
    b = "Bearer " + (await auth.evaluate(profile));
  const get = (path: string, who = a) =>
    request(app)
      .get("/api/" + path)
      .set("Authorization", who);
  const post = (body: object, who = a) =>
    request(app).post("/api/dining/groups").set("Authorization", who).send(body);
  await t.test("voice requires a session, rejects oversized input and leaves the cart empty",async()=>{
    const send=()=>request(app).post("/api/voice").set("Content-Type","application/octet-stream");
    await send().send(Buffer.alloc(32000)).expect(401);
    await send().set("Authorization",a).send(Buffer.alloc(480002)).expect(413);
    await send().set("Authorization",a).send(Buffer.alloc(12000)).expect(400);
    const reply=await send().set("Authorization",a).send(Buffer.alloc(32000)).expect(200);
    assert.equal(reply.body.data.text,"two dosas");
    assert.equal((await get("cart")).body.data.payable,0);
  });
  await request(app).get("/api/dining/browse").expect(401);
  const menu: Kitchens = (await get("dining/browse").expect(200)).body.data;
  assert.equal(menu.length, 20);
  assert.ok(
    menu.every(
      (r) =>
        r.dishes.every((d) => d.diet === "veg" && !d.allergens.includes("peanut")) &&
        !Object.hasOwn(r, "description"),
    ),
  );
  const venue = menu.find((r) => r.open && r.dishes.some((d) => d.price <= 300))!;
  const dishId = venue.dishes.find((d) => d.price <= 300)!.id;
  const { code } = (
    await post({ kind: "create", alias: "A", title: "Test", restaurantId: venue.id }).expect(200)
  ).body.data;
  await post({ kind: "read", code }, b).expect(409);
  await post({ kind: "join", code, alias: "B" }, b).expect(200);
  await post({ kind: "pick", code, dishId: "D9999", quantity: 1 }, b).expect(409);
  const pick = { kind: "pick", code, dishId, quantity: 1 };
  await post(pick).expect(200);
  const { version } = (await post(pick, b).expect(200)).body.data;
  const transfer = { kind: "transfer", code, version };
  const guest = await post(transfer, b).expect(409);
  assert.match(guest.body.error.message, /Only the host/);
  const outdated = await post({ ...transfer, version: version - 1 }).expect(409);
  assert.match(outdated.body.error.message, /refresh/);
  assert.equal((await get("cart")).body.data.items.length, 0);
  const results = await Promise.all([post(transfer), post(transfer)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await get("cart")).body.data.items[0].quantity, 2);
  assert.equal((await get("cart", b)).body.data.items.length, 0);
  await post(transfer).expect(409);
  const before = (await get("cart")).body.data;
  const again = (
    await post({ kind: "create", alias: "A", title: "Second", restaurantId: venue.id }).expect(200)
  ).body.data.code;
  const retry = (await post({ ...pick, code: again }).expect(200)).body.data;
  await post({ ...transfer, code: again, version: retry.version }).expect(409);
  const code2 = (
    await post({ kind: "create", alias: "B", title: "Fresh", restaurantId: venue.id }, b).expect(200)
  ).body.data.code;
  await post({ kind: "join", alias: "A", code: code2 }).expect(200);
  await post({ ...pick, code: code2 }).expect(200);
  const pending = (await post({ ...pick, code: code2 }, b).expect(200)).body.data;
  await request(app).patch("/api/profile").set("Authorization", a).send({ budget: 999 }).expect(200);
  const stale = await post({ ...transfer, code: code2, version: pending.version }, b).expect(409);
  assert.equal(stale.body.error.code, "GROUP_CHANGED");
  assert.equal((await get("cart", b)).body.data.items.length, 0);
  await request(app).patch("/api/profile").set("Authorization", a).send({ budget: 1000 }).expect(200);
  await request(app)
    .post("/api/dining/lab")
    .set("Authorization", a)
    .send({ key: "budget", userId: "unknown" })
    .expect(400);
  await t.test("two profiles share current limits and the exact transferred order lifecycle", async () => {
    const host = "Bearer " + (await auth.evaluate({ ...profile, budget: 500 }));
    const guest = "Bearer " + (await auth.evaluate({ ...profile, budget: 500, allergens: ["gluten"] }));
    const req = (path: string, body: object = {}) =>
      request(app)
        .post("/api/" + path)
        .set("Authorization", host)
        .send(body);
    const create = { kind: "create", title: "Lunch", alias: "Alex", restaurantId: "R001" };
    const key = (await post(create, host).expect(200)).body.data.code;
    const enter = { kind: "join", code: key, alias: "Sam" };
    const read = async (who = guest) => (await post({ kind: "read", code: key }, who).expect(200)).body.data;
    await post(enter, guest).expect(200);
    const group = await read(host);
    assert(!group.eligible.includes("D0010") && !group.eligible.includes("D0003"));
    assert(group.eligible.includes("D0005"));
    const save = { kind: "pick", code: key, quantity: 1, dishId: "D0005" };
    await post({ ...save, dishId: "D0010" }, guest).expect(409);
    await post({ ...save, dishId: "D0003" }, host).expect(409);
    await post(save, host).expect(200);
    await post(save, guest).expect(409);
    await request(app).patch("/api/profile").set("Authorization", host).send({ budget: 800 }).expect(200);
    assert.equal((await read()).limit, 800);
    await post(save, guest).expect(200);
    const ready = await read(host);
    assert.equal(ready.total, 572);
    await post({ kind: "transfer", code: key, version: ready.version, split:"picks" }, host).expect(200);
    const snapshot=await read();
    assert.equal(snapshot.split,"picks");
    assert(!Object.hasOwn(snapshot,"transferredVersion"));
    assert.equal(typeof (await read(host)).transferredVersion,"number");
    assert.equal((await read()).outcome, "REVIEW");
    const quote = (await req("orders/preview").expect(200)).body.data;
    const order = (await req("orders/place", { confirmationId: quote.confirmationId }).expect(201)).body.data;
    const sent = await read();
    assert.equal(sent.outcome, "PLACED");
    assert(!JSON.stringify(sent).includes(order.id));
    assert.equal((await get("orders", guest)).body.pagination.total, 0);
    await req("orders/" + order.id + "/cancel").expect(200);
    assert.equal((await read()).outcome, "CANCELLED");
    const again = (await post(create, host).expect(200)).body.data.code;
    await post({ ...enter, code: again }, guest).expect(200);
    await post({ kind: "leave", code: again }, guest).expect(200);
    await post({ kind: "leave", code: again }, host).expect(200);
    await post(create, host).expect(200);
  });
  for (const key of labCase.options)
    await t.test(key, async () => {
      const { body } = await request(app)
        .post("/api/dining/lab")
        .set("Authorization", a)
        .send({ key })
        .expect(200);
      assert.equal(body.data.pass, true, JSON.stringify(body.data));
    });
  assert.deepEqual((await get("cart")).body.data, before);
});
