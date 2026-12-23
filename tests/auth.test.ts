import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { hashPassword, matchesPassword, newToken, tokenDigest } from "../src/auth/credentials.js";
import { evaluationSchema, registrationSchema, restrictedProfile, updateSchema } from "../src/auth/profile.js";
import { loadMenu } from "../src/catalogue.js";
import { checkDish } from "../src/policy.js";

const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };
const registration = {
  name: "Test User", email: " Example@Example.COM ", password: randomBytes(20).toString("hex"), profile,
};

test("registration normalises email without modifying the password", () => {
  const parsed = registrationSchema.parse(registration);
  assert.equal(parsed.email, "example@example.com");
  assert.ok(parsed.password === registration.password);
});

test("Argon2id uses independent salts and verifies only the right password", async () => {
  const first = await hashPassword(registration.password);
  const second = await hashPassword(registration.password);
  assert.ok(first.startsWith("$argon2id$") && first !== second);
  assert.ok(await matchesPassword(registration.password, first));
  assert.ok(!await matchesPassword(registration.password + "!", first));
});

test("opaque tokens are independent and digests are deterministic", () => {
  const a = newToken();
  const b = newToken();
  assert.ok(a.raw !== b.raw && a.digest !== b.digest);
  assert.equal(Buffer.from(a.raw, "base64url").length, 32);
  assert.ok(a.digest === tokenDigest(a.raw) && a.digest !== a.raw);
});

test("registration rejects invalid credentials, unknown fields and privilege claims", () => {
  for (const patch of [
    { email: "invalid" }, { password: "short" }, { password: "x".repeat(129) },
    { name: " " }, { accountType: "registered" }, { role: "admin" }, { profile: null },
  ]) assert.ok(!registrationSchema.safeParse({ ...registration, ...patch }).success);
});

test("evaluation and account profiles validate labels, budgets, coordinates and ownership", () => {
  for (const patch of [
    { city: "London" }, { diet: "egg" }, { allergens: ["peanuts"] },
    { budget: -1 }, { budget: 0 }, { budget: 2.5 }, { budget: 2 ** 31 },
    { coordinates: { lat: 99, lng: 90 } }, { coordinates: { lat: 12 } }, { userId: "other" },
  ]) {
    const input = { ...profile, ...patch };
    assert.ok(!registrationSchema.safeParse({ ...registration, profile: input }).success);
    assert.ok(!evaluationSchema.safeParse(input).success);
    assert.ok(!updateSchema.safeParse(patch).success);
  }
});

test("a default budget is applied only during creation", () => {
  const { budget, ...minimal } = profile;
  assert.equal(evaluationSchema.parse(minimal).budget, 500);
  assert.equal(evaluationSchema.parse({ ...profile, budget: 1 }).budget, 1);
  assert.deepEqual(updateSchema.parse({ address: "New place" }), { address: "New place" });
  assert.ok(!updateSchema.safeParse({}).success);
});

test("search keeps the stricter diet and budget and combines all exclusions", () => {
  const stored = evaluationSchema.parse(profile);
  const result = restrictedProfile(stored, {
    diet: "nonveg", allergens: ["dairy"], budget: 999, city: "Pune",
  });
  assert.deepEqual(result, { ...profile, allergens: ["peanut", "dairy"] });
  const narrow = restrictedProfile(stored, { diet: "jain", budget: 100 });
  assert.equal(narrow.diet, "jain");
  assert.equal(narrow.budget, 100);
});

test("all 16 stored and requested diet combinations enforce both policies on every dish", () => {
  const { dishes } = loadMenu();
  const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
  for (const first of diets) {
    for (const second of diets) {
      const saved = evaluationSchema.parse({ ...profile, diet: first });
      const extra = { diet: second, allergens: ["gluten" as const] };
      const combined = restrictedProfile(saved, extra);
      for (const dish of dishes) {
        const expected = checkDish(dish, saved).allowed && checkDish(dish, extra).allowed;
        assert.equal(checkDish(dish, combined).allowed, expected, dish.id);
      }
    }
  }
});
