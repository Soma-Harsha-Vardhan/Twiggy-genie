import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { datasetDirectory, loadCatalogue, validateCatalogue, type Dish } from "../src/catalogue.js";

const catalogue = loadCatalogue();
const { restaurants, dishes, intents } = catalogue;

test("the official JSON loads with the required counts and both spice endpoints", () => {
  assert.equal(restaurants.length, 120);
  assert.equal(dishes.length, 3000);
  assert.equal(intents.length, 40);
  assert.equal(new Set(restaurants.map((row) => row.city)).size, 6);
  assert.ok(dishes.some((dish) => dish.id === "D0001" && dish.restaurant_id === "R001"));
  assert.ok(dishes.some((dish) => dish.spice_level === 0));
  assert.ok(dishes.some((dish) => dish.spice_level === 5));
});

test("every restaurant and dish keeps its original ID", () => {
  for (const key of ["restaurants", "dishes"] as const) {
    const contents = readFileSync(join(datasetDirectory, `${key}.json`), "utf8");
    const original: { id: string }[] = JSON.parse(contents);
    assert.deepEqual(catalogue[key].map((row) => row.id), original.map((row) => row.id));
  }
});

// Negative tests change copies in memory. The official files stay untouched.
for (const key of ["restaurants", "dishes", "intents"] as const) {
  test(`rejects an incorrect number of ${key}`, () => {
    const shortened = catalogue[key].slice(1);
    assert.throws(() => validateCatalogue({ ...catalogue, [key]: shortened }), new RegExp(key));
  });
}

test("rejects a missing city even when the restaurant count is correct", () => {
  const rows = restaurants.map((row) => ({
    ...row,
    city: row.city === "Pune" ? "Delhi" : row.city,
  }));
  assert.throws(() => validateCatalogue({ ...catalogue, restaurants: rows }), /Expected all 6 cities/);
});

test("rejects duplicate restaurant IDs", () => {
  const rows = restaurants.map((row) => ({ ...row, id: "R001" }));
  assert.throws(() => validateCatalogue({ ...catalogue, restaurants: rows }), /Duplicate restaurant ID/);
});

function withChangedDish(changes: Partial<Dish>) {
  const rows = dishes.map((dish) => dish.id === "D0001" ? { ...dish, ...changes } : dish);
  return { ...catalogue, dishes: rows };
}

test("rejects duplicate dish IDs", () => {
  assert.throws(() => validateCatalogue(withChangedDish({ id: "D0002" })), /Duplicate dish ID/);
});

test("rejects a dish linked to a missing restaurant", () => {
  const invalid = withChangedDish({ restaurant_id: "R999" });
  assert.throws(() => validateCatalogue(invalid), /D0001 references missing restaurant R999/);
});

test("rejects an unknown allergen label instead of silently ignoring it", () => {
  const rows = dishes.map((row) => row.id === "D0010" ? { ...row, allergens: ["peenut"] } : row);
  assert.throws(() => validateCatalogue({ ...catalogue, dishes: rows }), /allergens/);
});

test("rejects missing allergen data instead of assuming an empty list", () => {
  const rows = dishes.map((row) => row.id === "D0010" ? { ...row, allergens: undefined } : row);
  assert.throws(() => validateCatalogue({ ...catalogue, dishes: rows }), /allergens/);
});

for (const field of ["price", "prep_minutes"] as const) {
  test(`rejects zero, negative and fractional ${field}`, () => {
    for (const value of [0, -1, 1.5]) {
      const invalid = withChangedDish({ [field]: value });
      assert.throws(() => validateCatalogue(invalid), new RegExp(field));
    }
  });
}

test("rejects spice levels outside the integer range 0 to 5", () => {
  for (const spice_level of [-1, 2.5, 6]) {
    const invalid = withChangedDish({ spice_level });
    assert.throws(() => validateCatalogue(invalid), /spice_level/);
  }
});
