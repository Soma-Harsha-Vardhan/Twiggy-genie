import assert from "node:assert/strict";
import { test } from "node:test";
import { plan } from "../src/chat/plan.js";

test("parse a quantity written as a word or a digit separately from the dish", () => {
  for (const text of ["order me one chicken biryani", "order me 1 chicken biryani", "order me a chicken biryani quantity one", "order me a chicken biryani with quantity 1"]) {
    const result = plan(text);
    assert.equal(result.kind, "search");
    assert.equal(result.filters.dishName, "chicken biryani");
    assert.equal(result.filters.quantity, 1);
  }
});

test("preserve venue digits, price, time, and exclusions with explicit portions", () => {
  const result = plan("chicken biryani from Masala Point 100 with qty two under ₹500 within 30 minutes, no peanuts");
  assert.equal(result.kind, "search");
  assert.equal(result.filters.restaurantName, "masala point 100");
  assert.equal(result.filters.dishName, "chicken biryani");
  assert.equal(result.filters.quantity, 2);
  assert.equal(result.filters.priceBelow, 500);
  assert.equal(result.filters.maxEtaMinutes, 30);
  assert.deepEqual(result.filters.excludeAllergens, ["peanut"]);
});

test("reject ambiguous or invalid counts and preserve independent cart commands", () => {
  for (const text of ["quantity 0", "quantity 21", "qty 1.5", "qty -2", "for 2 quantity one", "quantity"]) {
    assert.equal(plan("dosa " + text).kind, "ask", text);
  }
  for (const count of ["0", "21", "-2", "1.5"]) {
    assert.equal(plan("order me " + count + " chicken biryani").kind, "ask");
  }
  assert.equal(plan("order me one chicken biryani quantity two").kind, "ask");
  const pair = plan("can you please order me two chicken biryanis under 500 within 30 minutes");
  assert.equal(pair.kind, "search");
  assert.equal(pair.filters.quantity, 2);
  assert.equal(pair.filters.priceBelow, 500);
  assert.equal(pair.filters.maxEtaMinutes, 30);
  assert.equal(plan("quantity 2").kind, "set");
  assert.equal(plan("1").kind, "select");
  const max = plan("dosa quantity twenty");
  assert.equal(max.kind, "search");
  assert.equal(max.filters.quantity, 20);
});
