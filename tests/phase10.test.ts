import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../src/chat/plan.js";
import { mealAt, shares } from "../web/daypart.js";

test("Indian meal windows switch at 5, 11, 16, 19 and 23 regardless of browser timezone", () => {
  const at = (hour: string) => mealAt(new Date("2026-12-27T" + hour + ":00+05:30"));
  assert.deepEqual(["04:59", "05:00", "11:00", "16:00", "19:00", "23:00"].map(at), [
    "Late night",
    "Breakfast",
    "Lunch",
    "Snack",
    "Dinner",
    "Late night",
  ]);
});
test("split rupees sum to the full cart even when it is indivisible", () => {
  for (let n = 2; n <= 12; n++)
    for (const total of [1, 343, 456, 2058, 2499]) {
      const split = shares(total, n);
      assert.equal(
        split.reduce((a, b) => a + b),
        total,
      );
      assert(Math.max(...split) - Math.min(...split) <= 1);
    }
});
test("typo handling never adds an item or silently guesses a restriction or confirmation", () => {
  const p = plan("I need something spiciy under ₹300 without peanuts");
  assert.equal(p.kind, "search");
  assert.equal(p.filters.priceBelow, 300);
  assert.equal(p.filters.minSpiceLevel, 4);
  assert.deepEqual(p.filters.excludeAllergens, ["peanut"]);
  assert.equal(plan("spiciy without penuts").kind, "ask");
  for (const q of [
    "what do you recommend for lunch",
    "suggest me something for breakfast",
    "what should I eat for dinner",
  ]) {
    const x = plan(q);
    assert.equal(x.kind, "search");
    assert.equal(x.filters.dishName, undefined);
    assert.equal(x.filters.quantity, 1);
  }
  for (const q of ["confrim", "plaec order", "what's this", "describe the first dish", "Whats in my cart"]) {
    assert(!["review", "select", "clear", "cancel", "set"].includes(plan(q).kind));
  }
});
