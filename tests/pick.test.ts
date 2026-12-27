import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "../src/chat/pick.js";
import { preference } from "../src/chat/pick-chat.js";

const choices = [
  { id: "a", name: "Chicken Biryani (Large)", totalPrice: 270, etaMinutes: 19, rating: 3.9 },
  { id: "b", name: "Masala Dosa", totalPrice: 231, etaMinutes: 25, rating: 4.8 },
  { id: "c", name: "Idli Sambar", totalPrice: 150, etaMinutes: 28, rating: 4.1 },
  { id: "d", name: "Paneer Biryani", totalPrice: 99, etaMinutes: 30, rating: 5 },
];
test("a wait window is inclusive and measured from the fastest eligible dish", () => {
  assert.equal(decide(choices, "balanced", [], 0)?.winner.id, "a");
  const pick = decide(choices, "balanced", [], 6);
  assert.equal(pick?.winner.id, "b");
  assert.match(pick!.trade, /₹39 less, 6 min slower, 0.9 higher/);
  assert.equal(decide(choices, "balanced", [], 10, true)?.winner.id, "c");
});
test("skip every size and protein variant before comparing times, even with no alternatives", () => {
  assert.equal(decide(choices, "balanced", ["biryani"], 0)?.winner.id, "b");
  assert.equal(decide(choices, "balanced", ["biryani"], 30)?.winner.id, "b");
  assert.equal(decide(choices, "filling", ["biryani", "dosa"], 30), undefined);
  assert.equal(decide(choices, "comfort", [], 30, true)?.winner.id, "c");
});
test("food vetoes and allergen requests stay separate", () => {
  assert.deepEqual(preference("Anything but chicken biryani, try dosa").skip, ["biryani"]);
  assert.equal(preference("Anything but chicken biryani, try dosa").target, "dosa");
  assert.deepEqual(preference("no peanuts with biryani").skip, []);
  assert.deepEqual(preference("no dairy and rice").skip, []);
  assert.equal(preference("Pick for me").personal, true);
});

import { pickerOptions } from "../web/daypart.js";
import type { Cart } from "../src/chat/contracts.js";
import type { Kitchens } from "../src/dining.js";

test("preview a new city without spending the prior cart, relaxing limits or mixing venues", () => {
  const old: Cart = {
    cartVersion: 2,
    restaurant: { id: "R109", name: "Urban Junction 109", city: "Bengaluru" },
    items: [{ dishId: "D2712", name: "Vada Pav (Large)", quantity: 1, lineTotal: 92, unitPrice: 92 }],
    delivery: { city: "Hyderabad", locationSource: "city", etaMinutes: 1505 },
    subtotal: 92,
    payable: 92,
    budget: 299,
    remaining: 207,
    exceeded: 0,
    constraints: { priceBelow: 300, allergens: ["peanut"], maxEtaMinutes: 30 },
    safety: { allowed: false, code: "CITY_MISMATCH" },
  };
  const original = structuredClone(old);
  const base = {
    id: "D0001",
    name: "Dosa",
    diet: "veg" as const,
    price: 230,
    eta: 24,
    spice: 2,
    jain: false,
    rating: 4,
    allergens: [],
  };
  const menu: Kitchens = [
    {
      id: "R001",
      name: "Local",
      rating: 4,
      cuisine: "South Indian",
      open: true,
      dishes: [
        base,
        { ...base, id: "D0002", price: 300 },
        { ...base, id: "D0003", eta: 31 },
        { ...base, id: "D0004", allergens: ["peanut"] },
      ],
    },
  ];
  const preview = pickerOptions(menu, old, 1);
  assert.equal(preview.preview, true);
  assert.deepEqual(
    preview.dishes.map((d) => [d.id, d.eta]),
    [["D0001", 24]],
  );
  assert.equal(pickerOptions(menu, old, 2).dishes.length, 0);
  assert.deepEqual(old, original);
  const local = pickerOptions(
    menu,
    { ...old, delivery: { ...old.delivery, city: "Bengaluru", etaMinutes: 20 }, safety: { allowed: true } },
    1,
  );
  assert.equal(local.preview, false);
  assert.equal(local.dishes.length, 0);
});
