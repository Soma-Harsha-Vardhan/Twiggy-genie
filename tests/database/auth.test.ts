import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import request from "supertest";
import { createApp } from "../../src/app.js";
import { tokenDigest } from "../../src/auth/credentials.js";
import { AuthService } from "../../src/auth/service.js";
import { createDatabase } from "../../src/db/client.js";
import { createPostgresRepository } from "../../src/db/repository.js";
import type { Prisma } from "../../src/generated/prisma/client.js";
import type { searchMenu } from "../../src/services/search.js";

const db = createDatabase();
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };
const csrf = { "X-Genie-CSRF": "1" };
const origin = "https://frontend.example";

function fixture(tx: Prisma.TransactionClient) {
  const logs: string[] = [];
  let time = Date.now();
  const auth = new AuthService(tx, {
    secureCookies: true, ttlHours: { session: 24, evaluation: 48, mcp: 720 },
  }, () => new Date(time));
  const api = request(createApp(createPostgresRepository(tx), {
    auth, corsOrigins: [origin], log: (line) => logs.push(line),
  }));

  function registration() {
    return {
      name: "Example", email: randomUUID() + "@example.com", password: randomBytes(20).toString("hex"),
      profile: { ...profile, address: "Example address", coordinates: { lat: 12.97, lng: 77.59 } },
    };
  }

  async function account() {
    const input = registration();
    const registered = await api.post("/api/auth/register").send(input).expect(201);
    const credentials = { email: input.email.toUpperCase(), password: input.password };
    const login = await api.post("/api/auth/login").send(credentials).expect(200);
    const header = login.headers["set-cookie"]?.[0];
    assert.ok(header && header.includes("HttpOnly") && header.includes("Secure") && header.includes("SameSite=Strict"));
    assert.ok(header.startsWith("__Host-genie_session="));
    const cookie = header.split(";")[0]!;
    assert.ok(!login.text.includes(input.password) && !login.text.includes("passwordHash"));
    return { input, user: registered.body.data, cookie, login };
  }

  return { tx, api, account, registration, logs, advance: (ms: number) => { time += ms; } };
}

// Each HTTP fixture and its Prisma service use the same transaction, including nested writes.
// Even a successful test deliberately rolls back. Do not print raw Prisma or HTTP error objects.
function databaseTest(name: string, run: (context: ReturnType<typeof fixture>) => Promise<void>) {
  test(name, async () => {
    const rollback = new Error("Test complete");
    try {
      await db.$transaction(async (tx) => {
        await run(fixture(tx));
        throw rollback;
      }, { timeout: 60_000, maxWait: 15_000 });
    } catch (error) {
      if (error === rollback) return;
      if (error instanceof assert.AssertionError) throw error;
      const line = error instanceof Error ? error.stack?.match(/auth\.test\.ts:(\d+)/)?.[1] : undefined;
      throw new Error(`Database test failed at ${line ?? "setup"}. Request and database details withheld.`);
    }
  });
}

after(async () => { await db.$disconnect(); });

databaseTest("register and log in with a normalised email, saving only a hash and digest", async ({
  tx, api, account, logs,
}) => {
  const { input, user, cookie, login } = await account();
  assert.equal(user.email, input.email);
  assert.equal(user.id, login.body.data.user.id);
  assert.ok(!("passwordHash" in user) && !("tokens" in user));
  const row = await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: { tokens: true } });
  const raw = cookie.split("=")[1]!;
  assert.ok(row.passwordHash?.startsWith("$argon2id$") && !row.passwordHash.includes(input.password));
  assert.ok(row.tokens.length === 1 && row.tokens[0]?.digest === tokenDigest(raw));
  assert.ok(!JSON.stringify(row).includes(raw));
  const me = await api.get("/api/auth/me").set("Cookie", cookie).expect(200);
  assert.deepEqual(me.body.data, user);
  assert.equal(me.body.data.profile.address, input.profile.address);
  assert.ok(!login.text.includes(raw));
  assert.ok(!logs.join(" ").includes(input.email));
  for (const secret of [input.password, raw, row.passwordHash!, tokenDigest(raw)]) {
    assert.ok(!logs.join(" ").includes(secret));
    assert.ok(!me.text.includes(secret) && !login.text.includes(secret));
  }
});

databaseTest("duplicate normalised email is rejected by the unique index", async ({ api, registration }) => {
  const input = registration();
  await api.post("/api/auth/register").send(input).expect(201);
  await api.post("/api/auth/register").send({ ...input, email: " " + input.email.toUpperCase() + " " }).expect(409);
});

databaseTest("unknown and incorrect logins have the same generic error", async ({ api, registration }) => {
  const input = registration();
  await api.post("/api/auth/register").send(input).expect(201);
  const bad = await api.post("/api/auth/login").send({ email: input.email, password: "incorrect" }).expect(401);
  const unknown = await api.post("/api/auth/login").send({ email: registration().email, password: input.password }).expect(401);
  assert.deepEqual(bad.body, unknown.body);
  await api.post("/api/auth/login").send({ email: input.email }).expect(400);
  await api.post("/api/auth/register").send({ ...input, role: "admin" }).expect(400);
});

databaseTest("missing, malformed and unknown bearer values fail without anonymous fallback", async ({ api }) => {
  await api.get("/api/auth/me").expect(401);
  for (const value of ["Basic abc", "Bearer", "Bearer a b", "Bearer " + randomBytes(32).toString("base64url")]) {
    await api.get("/api/profile").set("Authorization", value).expect(401);
    await api.post("/api/search").set("Authorization", value).send({ profile }).expect(401);
  }
});

databaseTest("logout clears the cookie, revokes its session and rejects replay", async ({ api, account }) => {
  const { cookie } = await account();
  await api.get("/api/auth/me").set("Cookie", cookie).set("Authorization", "Bearer invalid").expect(401);
  const logout = await api.post("/api/auth/logout").set("Cookie", cookie).set(csrf).expect(204);
  assert.ok(logout.headers["set-cookie"]?.[0]?.includes("1970"));
  await api.get("/api/auth/me").set("Cookie", cookie).expect(401);
});

databaseTest("cookie writes enforce origin and CSRF checks, sessions expire", async ({ api, account, advance }) => {
  const { cookie } = await account();
  await api.patch("/api/profile").set("Cookie", cookie).send({ budget: 20 }).expect(403);
  await api.patch("/api/profile").set("Cookie", cookie).set(csrf).set("Origin", "https://other.example")
    .send({ budget: 20 }).expect(403);
  await api.patch("/api/profile").set("Cookie", cookie).set(csrf).set("Origin", origin)
    .send({ budget: 20 }).expect(200).expect("Access-Control-Allow-Credentials", "true");
  advance(24 * 3_600_000);
  await api.get("/api/auth/me").set("Cookie", cookie).expect(401);
});

databaseTest("profile PATCH preserves restrictions, clears stale coordinates and isolates users", async ({
  api, account,
}) => {
  const a = await account();
  const b = await account();
  const patch = (body: object) => api.patch("/api/profile").set("Cookie", a.cookie).set(csrf).send(body);
  const result = await patch({ name: "Updated", city: "Pune" }).expect(200);
  assert.equal(result.body.data.name, "Updated");
  assert.equal(result.body.data.coordinates, null);
  assert.deepEqual(result.body.data.allergens, profile.allergens);
  assert.equal(result.body.data.diet, profile.diet);
  assert.equal(result.body.data.budget, 500);
  for (const bad of [{ userId: b.user.id }, { diet: "egg" }, { allergens: ["unknown"] }, { budget: 0 }]) {
    await patch(bad).expect(400);
  }
  await api.get("/api/profile").query({ userId: b.user.id }).set("Cookie", a.cookie).expect(400);
  const other = await api.get("/api/profile").set("Cookie", b.cookie).expect(200);
  assert.equal(other.body.data.city, profile.city);
  assert.deepEqual(other.body.data.coordinates, b.input.profile.coordinates);
});

databaseTest("evaluation contract creates fresh identities with no password or email", async ({ api, tx, logs }) => {
  const ids = new Set<string>();
  const tokens = new Set<string>();
  for (let i = 0; i < 2; i++) {
    const response = await api.post("/api/eval/token").send(profile).expect(200);
    assert.deepEqual(Object.keys(response.body), ["token"]);
    assert.ok(!response.headers["set-cookie"]);
    const token = response.body.token;
    assert.ok(typeof token === "string" && token.length === 43);
    tokens.add(token);
    const me = await api.get("/api/auth/me").set("Authorization", "Bearer " + token).expect(200);
    const user = me.body.data;
    ids.add(user.id);
    assert.deepEqual(user.profile, { ...profile, address: null, coordinates: null });
    const row = await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: { tokens: true } });
    assert.ok(row.accountType === "evaluation" && row.passwordHash === null && row.email === null);
    assert.ok(row.tokens[0]?.digest === tokenDigest(token) && !JSON.stringify(row).includes(token));
    assert.ok(!logs.join(" ").includes(token) && !me.text.includes(token));
    await api.post("/api/auth/login").send({ email: null, password: token }).expect(400);
    await api.post("/api/auth/mcp-tokens").set("Authorization", "Bearer " + token).expect(403);
  }
  assert.equal(ids.size, 2);
  assert.equal(tokens.size, 2);
});

databaseTest("evaluation covers every city, diet and allergen, defaults only absent budgets", async ({ api }) => {
  const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
  const diets = ["veg", "jain", "eggetarian", "nonveg"];
  const allergens = ["peanut", "tree_nut", "gluten", "dairy", "soy", "egg", "shellfish"];
  for (const [index, city] of cities.entries()) {
    const input = { city, diet: diets[index % diets.length], allergens, ...(index ? { budget: 123 } : {}) };
    const { body } = await api.post("/api/eval/token").send(input).expect(200);
    const stored = await api.get("/api/profile").set("Authorization", "Bearer " + body.token).expect(200);
    assert.equal(stored.body.data.city, city);
    assert.equal(stored.body.data.diet, input.diet);
    assert.deepEqual(stored.body.data.allergens, allergens);
    assert.equal(stored.body.data.budget, input.budget ?? 500);
  }
  for (const patch of [{ diet: "vegan" }, { allergens: ["nuts"] }, { expect: {} }, { budget: -5 }]) {
    await api.post("/api/eval/token").send({ ...profile, ...patch }).expect(400);
  }
});

databaseTest("authenticated search respects stored limits and city fallback, including after profile edits", async ({
  api, advance,
}) => {
  const { body } = await api.post("/api/eval/token").send({ ...profile, budget: 300 }).expect(200);
  const bearer = "Bearer " + body.token;
  const search = (input: object) => api.post("/api/search").set("Authorization", bearer).send(input);
  const attempted = { profile: { diet: "nonveg", allergens: [], city: "Pune", budget: 999 } };
  const response = await search(attempted).expect(200);
  const results: ReturnType<typeof searchMenu> = response.body.data;
  assert.equal(results.locationSource, "city");
  assert.ok(results.restaurants.length > 0);
  for (const group of results.restaurants) {
    assert.equal(group.city, "Bengaluru");
    for (const dish of group.dishes) {
      assert.ok(dish.veg_type === "veg" && !dish.allergens.includes("peanut") && dish.totalPrice <= 300);
    }
  }
  const tighter = await search({ profile: { diet: "jain", allergens: ["dairy"] } }).expect(200);
  const groups: typeof results.restaurants = tighter.body.data.restaurants;
  assert.ok(groups.length && groups.every((group) => group.dishes.every((dish) =>
    dish.jain_friendly && !dish.allergens.includes("dairy") && !dish.allergens.includes("peanut"))));
  await api.patch("/api/profile").set("Authorization", bearer).send({ budget: 1 }).expect(200);
  assert.deepEqual((await search({}).expect(200)).body.data.restaurants, []);
  advance(48 * 3_600_000);
  await search(attempted).expect(401);
});

databaseTest("personal tokens share an account, hide digests and enforce owner-only revocation", async ({
  api, account, advance,
}) => {
  const a = await account();
  const b = await account();
  const path = "/api/auth/mcp-tokens";
  const created = await api.post(path).set("Cookie", a.cookie).set(csrf).expect(201);
  const { token, id } = created.body.data;
  const bearer = "Bearer " + token;
  const me = await api.get("/api/auth/me").set("Authorization", bearer).expect(200);
  assert.equal(me.body.data.id, a.user.id);
  await api.post(path).set("Authorization", bearer).expect(403);
  await api.patch("/api/profile").set("Authorization", bearer).send({ allergens: [] }).expect(403);
  const list = await api.get(path).set("Cookie", a.cookie).expect(200);
  assert.equal(list.body.data[0].id, id);
  assert.ok(!list.text.includes(token) && !list.text.includes("digest"));
  assert.deepEqual((await api.get(path).set("Cookie", b.cookie)).body.data, []);
  await api.delete(path + "/" + id).set("Cookie", b.cookie).set(csrf).expect(404);
  await api.get("/api/profile").set("Authorization", bearer).expect(200);
  await api.delete(path + "/" + id).set("Cookie", a.cookie).set(csrf).expect(204);
  await api.get("/api/profile").set("Authorization", bearer).expect(401);
  advance(10 * 60_000);
  await api.post(path).set("Cookie", a.cookie).set(csrf).expect(403);
});

databaseTest("password rate limits do not block evaluation token requests", async ({ api }) => {
  for (let n = 0; n < 30; n++) await api.post("/api/auth/login").send({}).expect(400);
  await api.post("/api/auth/login").send({}).expect(429);
  await api.post("/api/eval/token").send(profile).expect(200);
});
