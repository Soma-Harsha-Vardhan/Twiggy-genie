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
  const { code } = (await post({ kind: "create", alias: "A", title: "Test", restaurantId: venue.id }).expect(200))
    .body.data;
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
  const again = (await post({ kind: "create", alias: "A", title: "Second", restaurantId: venue.id }).expect(200))
    .body.data.code;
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
