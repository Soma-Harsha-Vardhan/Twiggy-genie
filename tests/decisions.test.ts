import assert from "node:assert/strict";
import { test } from "node:test";
import { loadMenu } from "../src/catalogue.js";
import { searchMenu, type SearchFilters } from "../src/services/search.js";
import { frontier, type Decision } from "../src/services/decisions.js";
import { optimise } from "../src/commerce/savings.js";
import { plan } from "../src/chat/plan.js";

const menu = loadMenu();
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 300 } as const;
function inspect(filters: SearchFilters, budget = 300) {
  let decision!: Decision;
  const result = searchMenu(menu, { ...profile, allergens: ["peanut"], budget }, filters, "fastestDelivery",
    undefined, value => { decision = value; });
  return { ...result, ...decision };
}
const request = { priceBelow: 250, minSpiceLevel: 4, maxEtaMinutes: 30 };
test("counts reflect all dishes before pagination and the same dish meets every constraint", () => {
  const r = inspect({ ...request, priceBelow: 300 });
  assert.deepEqual(r.counts, { city: 500, open: 450, target: 450, diet: 358, exclusions: 291, spice: 43, price: 22, time: 4 });
  assert.equal(r.counts.time, r.restaurants.flatMap(v => v.dishes).length);
  assert.equal(r.venues.filter(v => v.outcome === "Matched").length, r.restaurants.length);
  assert.deepEqual(r.tradeoffs, []);
});
test("no match gives minimum adjustments, respecting strict versus inclusive limits", () => {
  const r = inspect(request);
  assert.equal(r.restaurants.length, 0);
  assert.deepEqual(r.tradeoffs.map(o => [o.price, o.minutes, o.extraRupees, o.extraMinutes]),
    [[114, 38, 0, 8], [272, 19, 23, 0]]);
  assert.equal(inspect({ maxPrice: 250, minSpiceLevel: 4, maxEtaMinutes: 30 }).tradeoffs[1]?.extraRupees, 22);
});
test("saved budget, extra allergens, dish, spice, quantities and diet are never relaxed", () => {
  assert.equal(inspect(request, 250).tradeoffs.length, 1);
  assert.equal(inspect({ ...request, quantity: 3 }).tradeoffs.length, 0);
  for (const dishName of ["chicken", "Peanut Chikki", "MISSING"]) {
    assert.deepEqual(inspect({ ...request, dishName }).tradeoffs, []);
  }
  assert.equal(inspect({ ...request, excludeAllergens: ["dairy", "gluten"] }).tradeoffs.some(t => /Pav Bhaji/.test(t.name)), false);
});
test("frontier removes dominated changes, keeps extremes and caps the shortlist at three", () => {
  const point = (extraRupees: number, extraMinutes: number) => ({ extraRupees, extraMinutes, name: "A",
    restaurant: "B", price: 200 + extraRupees, minutes: 25 + extraMinutes, spice: 4, rating: 4 });
  const rows = [point(10, 0), point(5, 4), point(2, 2), point(0, 10), point(8, 1), point(0, 12)];
  assert.deepEqual(frontier(rows), [point(0, 10), point(2, 2), point(10, 0)]);
});
test("offer keeps kitchen time and policy labels, allowing a slower item only within the original ETA", () => {
  const a = menu.dishes.find(d => d.id === "D1006")!;
  const b = menu.dishes.find(d => d.id === "D1007")!;
  const c = menu.dishes.find(d => d.id === "D1001")!;
  const one = [{ dishId: a.id, quantity: 1 }];
  const two = [...one, { dishId: c.id, quantity: 1 }];
  assert.equal(optimise(one, [a, b]), undefined);
  const result = optimise(two, [a, b, c])!;
  assert.deepEqual(result.items.map(l => l.dishId), ["D1001", "D1007"]);
  for (const changed of [{ name: "Combo" }, { spice_level: 1 }, { allergens: [] },
    { restaurant_id: "R001" }, { jain_friendly: true }, { prep_minutes: 21 }]) {
    assert.equal(optimise(two, [a, { ...b, ...changed }, c]), undefined);
  }
});
test("optimiser respects a nearly full target listing and conserves all portions", () => {
  const lines = [{ dishId: "D1006", quantity: 3 }, { dishId: "D1007", quantity: 19 }];
  const result = optimise(lines, menu.dishes.filter(d => d.restaurant_id === "R041"))!;
  assert.deepEqual(result.items.map(l => l.quantity), [2, 20]);
});
test("local follow-ups cannot approve an offer or order through text", () => {
  assert.equal(plan("Why did you recommend this?").kind, "why");
  assert.equal(plan("Optimise my cart").kind, "savings");
  assert.equal(plan("What if I can wait another 10 minutes?").kind, "whatIf");
  assert.equal(plan("What if I increase my budget by ₹50?").kind, "whatIf");
  assert.equal(plan("yes, apply savings").kind, "ask");
});
