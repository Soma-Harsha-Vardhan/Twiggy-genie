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
