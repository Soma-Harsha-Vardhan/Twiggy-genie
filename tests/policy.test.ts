import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalogue, type DietaryProfile } from "../src/catalogue.js";
import { checkDish } from "../src/policy.js";

const { dishes } = loadCatalogue();

function dishById(id: string) {
  const dish = dishes.find((item) => item.id === id);
  assert.ok(dish, `Missing test dish ${id}`);
  return dish;
}

// The four dishes represent ordinary veg, Jain-friendly veg, egg and chicken.
const examples = ["D0001", "D0005", "D0056", "D0002"];

function testDiet(diet: DietaryProfile["diet"], allowedIds: string[]) {
  test(`${diet} handles vegetarian, Jain-friendly, egg and meat dishes`, () => {
    for (const id of examples) {
      const decision = checkDish(dishById(id), { diet, allergens: [] });
      const expected = allowedIds.includes(id)
        ? { allowed: true }
        : { allowed: false, reason: "diet" };
      assert.deepEqual(decision, expected, id);
    }
  });
}

testDiet("veg", ["D0001", "D0005"]);
testDiet("nonveg", ["D0001", "D0005", "D0056", "D0002"]);
testDiet("jain", ["D0005"]);
testDiet("eggetarian", ["D0001", "D0005", "D0056"]);

const allergenCases = [
  ["D0003", "gluten", "jain"],
  ["D0003", "tree_nut", "veg"],
  ["D0010", "peanut", "jain"],
  ["D0051", "soy", "veg"],
  ["D0053", "dairy", "veg"],
  ["D0056", "egg", "eggetarian"],
  ["D0353", "shellfish", "nonveg"],
] as const;

for (const [id, allergen, diet] of allergenCases) {
  test(`${allergen} blocks otherwise eligible ${id} for ${diet}`, () => {
    const dish = dishById(id);
    assert.equal(checkDish(dish, { diet, allergens: [] }).allowed, true);
    assert.deepEqual(checkDish(dish, { diet, allergens: [allergen] }), {
      allowed: false,
      reason: "allergen",
      conflicts: [allergen],
    });
  });
}

test("allergen conflicts take priority over a diet mismatch", () => {
  const decision = checkDish(dishById("D0052"), {
    diet: "veg",
    allergens: ["dairy", "peanut", "soy"],
  });
  assert.deepEqual(decision, {
    allowed: false,
    reason: "allergen",
    conflicts: ["peanut", "soy"],
  });
});

test("a peanut restriction does not match the separate tree_nut label", () => {
  const decision = checkDish(dishById("D0003"), { diet: "veg", allergens: ["peanut"] });
  assert.deepEqual(decision, { allowed: true });
});
