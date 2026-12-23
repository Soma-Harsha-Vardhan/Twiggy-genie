import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { catalogueCounts, insertMenu, readCatalogue } from "../../prisma/catalogue.js";
import { createApp } from "../../src/app.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { createJsonRepository } from "../../src/repository.js";
import type { searchMenu } from "../../src/services/search.js";

const db = createDatabase();
const repository = createPostgresRepository(db);
const json = createJsonRepository();
const quiet = { log: () => {} };
const api = request(createApp(repository, quiet));
const reference = request(createApp(json, quiet));
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300 };
const filters = { minSpiceLevel: 4, priceBelow: 300, maxEtaMinutes: 30 };

// Do not let driver errors reach the test runner's diagnostic output.
before(async () => {
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    throw new Error("Database unreachable. Run npm run db:check.");
  }
});

after(async () => {
  await db.$disconnect().catch(() => { throw new Error("Database disconnect failed"); });
});

test("PostgreSQL is reachable and the catalogue is ready", async () => {
  await api.get("/health").expect(200);
  await api.get("/health/ready").expect(200, { data: { status: "ready" } });
});

test("an unreachable PostgreSQL connection returns 503 without falling back to JSON", async () => {
  const adapter = new PrismaPg({ host: "127.0.0.1", port: 1, connectionTimeoutMillis: 1000 });
  const unavailable = new PrismaClient({ adapter, log: [] });
  try {
    const client = request(createApp(createPostgresRepository(unavailable), quiet));
    await client.get("/health").expect(200);
    await client.get("/health/ready").expect(503, {
      error: { code: "NOT_READY", message: "Catalogue unavailable" },
    });
  } finally {
    await unavailable.$disconnect();
  }
});

test("all database fields, IDs, allergens and relationships match the official menu", async () => {
  const stored = await readCatalogue(db).catch(() => { throw new Error("Cannot read catalogue"); });
  assert.ok(isDeepStrictEqual(stored, await json.getMenu()), "Database and source differ");
  assert.deepEqual(catalogueCounts(stored), {
    restaurants: 120, dishes: 3000, cities: 6, open: 111, closed: 9,
    dishesAtR001: 25, zeroSpice: 430,
  });
});

test("replaying the seed inserts nothing and the test transaction always rolls back", async () => {
  const menu = await json.getMenu();
  const rollback = new Error("Rollback after verification");
  let inserted;
  try {
    await db.$transaction(async (tx) => {
      inserted = await insertMenu(tx, menu);
      throw rollback;
    }, { timeout: 60_000 });
  } catch (error) {
    if (error !== rollback) throw new Error("Could not verify seed idempotency");
  }
  assert.deepEqual(inserted, { restaurants: 0, dishes: 0 });
});

test("restaurant, menu, closed venues and sorted pages match the JSON API", async () => {
  for (const path of [
    "/api/restaurants?isOpen=false",
    "/api/restaurants?city=Mumbai&sortBy=highestRating&page=2&limit=4",
    "/api/restaurants/R001",
    "/api/restaurants/R001/menu",
    "/api/restaurants/R007/menu?sortBy=lowestPrice&page=2&limit=7",
  ]) {
    const actual = await api.get(path).expect(200);
    const expected = await reference.get(path).expect(200);
    assert.deepEqual(actual.body, expected.body);
    assert.doesNotMatch(actual.text, /"description"|"expect"|"intents"/);
  }
});

test("malformed IDs and valid but missing IDs retain distinct responses", async () => {
  await api.get("/api/restaurants/invalid").expect(400);
  await api.get("/api/restaurants/R999/menu").expect(404);
});

test("Bengaluru combined search matches JSON exactly, including fastest-delivery ties", async () => {
  const body = { profile, filters, sortBy: "fastestDelivery" };
  const actual = await api.post("/api/search").send(body).expect(200);
  const expected = await reference.post("/api/search").send(body).expect(200);
  assert.deepEqual(actual.body, expected.body);
  assert.doesNotMatch(actual.text, /"description"|"expect"|"intents"/);
  const result: ReturnType<typeof searchMenu> = actual.body.data;
  assert.equal(result.locationSource, "city");
  assert.ok(result.restaurants.length > 0);
  let previous = 0;
  for (const group of result.restaurants) {
    assert.ok(group.is_open && group.city === profile.city);
    const best = group.dishes[0];
    assert.ok(best && best.etaMinutes >= previous);
    previous = best.etaMinutes;
    for (const dish of group.dishes) {
      assert.equal(dish.restaurant_id, group.id);
      assert.equal(dish.veg_type, "veg");
      assert.ok(!dish.allergens.includes("peanut"));
      assert.ok(dish.spice_level >= 4 && dish.totalPrice < 300 && dish.etaMinutes <= 30);
    }
  }
});

test("all diets, exclusions, custom coordinates and sorted search pages match JSON", async () => {
  for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
    const body = {
      profile: { city: "Delhi", diet, allergens: ["soy"], coordinates: { lat: 28.62, lng: 77.21 } },
      filters: { excludeAllergens: ["egg"] },
      sortBy: "lowestPrice", page: 2, limit: 2,
    };
    const actual = await api.post("/api/search").send(body).expect(200);
    const expected = await reference.post("/api/search").send(body).expect(200);
    assert.deepEqual(actual.body, expected.body);
  }
});
