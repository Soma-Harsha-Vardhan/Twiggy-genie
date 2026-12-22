import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalogue, loadMenu } from "../src/catalogue.js";
import { estimateEtaMinutes, resolveDestination } from "../src/services/delivery.js";
import { calculatePrice } from "../src/services/pricing.js";
import { searchMenu, searchProfileSchema, type SearchProfile } from "../src/services/search.js";

const menu = loadMenu();
const profile: SearchProfile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"] };
const restaurant = menu.restaurants.find((row) => row.id === "R001");
const dosa = menu.dishes.find((row) => row.id === "D0001");
assert.ok(restaurant && dosa);
const atRestaurant = { lat: restaurant.lat, lng: restaurant.lng };

test("one dish meets veg, no peanut, spicy, under ₹300 and at most 30 minutes", () => {
  const result = searchMenu(menu, profile, {
    minSpiceLevel: 4,
    priceBelow: 300,
    maxEtaMinutes: 30,
  });
  assert.equal(result.locationSource, "city");
  assert.ok(result.restaurants.length > 1);
  for (const group of result.restaurants) {
    assert.equal(group.city, profile.city);
    assert.ok(group.dishes.length > 0);
    assert.ok(menu.restaurants.some((row) => row.id === group.id && row.is_open));
    for (const dish of group.dishes) {
      assert.equal(dish.restaurant_id, group.id);
      assert.equal(dish.veg_type, "veg");
      assert.ok(!dish.allergens.includes("peanut"));
      assert.ok(dish.spice_level >= 4);
      assert.equal(dish.totalPrice, dish.price);
      assert.ok(dish.totalPrice < 300);
      assert.ok(dish.etaMinutes >= dish.prep_minutes && dish.etaMinutes <= 30);
    }
  }
});

test("separate cheap and spicy dishes cannot qualify a restaurant together", () => {
  // D0001 is spicy but costs ₹343. D0005 costs ₹286 but has spice level 2.
  const pair = {
    restaurants: [restaurant],
    dishes: menu.dishes.filter((row) => row.id === "D0001" || row.id === "D0005"),
  };
  assert.equal(searchMenu(pair, profile, { minSpiceLevel: 4 }).restaurants.length, 1);
  assert.equal(searchMenu(pair, profile, { priceBelow: 300 }).restaurants.length, 1);
  const both = searchMenu(pair, profile, { minSpiceLevel: 4, priceBelow: 300 });
  assert.deepEqual(both.restaurants, []);
});

test("city fallback uses all restaurants, even when one is closed", () => {
  const rows = [
    { ...restaurant, lat: 12, lng: 76 },
    { ...restaurant, lat: 14, lng: 78, is_open: false },
    { ...restaurant, city: "Delhi" as const, lat: 28, lng: 77 },
  ];
  assert.deepEqual(resolveDestination(rows, "Bengaluru"), {
    source: "city", point: { lat: 13, lng: 77 },
  });
});

test("all six cities give repeatable destinations and only open local restaurants", () => {
  const cities = new Set(menu.restaurants.map((row) => row.city));
  assert.equal(cities.size, 6);
  for (const city of cities) {
    const localProfile = { ...profile, city, diet: "nonveg" as const, allergens: [] };
    const result = searchMenu(menu, localProfile);
    assert.deepEqual(result, searchMenu(menu, localProfile));
    const expected = menu.restaurants.filter((row) => row.city === city && row.is_open);
    assert.deepEqual(new Set(result.restaurants.map((row) => row.id)), new Set(expected.map((row) => row.id)));
  }
});

test("actual coordinates override the city and the exact ETA limit is inclusive", () => {
  const single = { restaurants: menu.restaurants, dishes: [dosa] };
  const nearby = { ...profile, coordinates: atRestaurant };
  const limit = { maxEtaMinutes: dosa.prep_minutes };
  const result = searchMenu(single, nearby, limit);
  assert.equal(result.locationSource, "user");
  assert.equal(result.restaurants[0]?.dishes[0]?.etaMinutes, dosa.prep_minutes);
  assert.deepEqual(searchMenu(single, profile, limit).restaurants, []);
  assert.deepEqual(searchMenu(single, nearby, { maxEtaMinutes: dosa.prep_minutes - 1 }).restaurants, []);
});

test("ETA adds rounded-up travel minutes to preparation time", () => {
  // 0.01 degrees of latitude is about 1.112 km, or 3.34 minutes at 20 km/h.
  const destination = { ...atRestaurant, lat: atRestaurant.lat + 0.01 };
  assert.equal(estimateEtaMinutes(dosa, restaurant, destination), dosa.prep_minutes + 4);
});

test("budget, inclusive maximum and strict price limit apply to the full quantity", () => {
  const single = { restaurants: [restaurant], dishes: [dosa] };
  const total = calculatePrice(dosa, 2);
  assert.equal(total, 686);
  const filters = { quantity: 2, maxPrice: total };
  const result = searchMenu(single, { ...profile, budget: total }, filters);
  assert.equal(result.restaurants[0]?.dishes[0]?.totalPrice, total);
  assert.deepEqual(searchMenu(single, { ...profile, budget: total - 1 }, filters).restaurants, []);
  assert.deepEqual(searchMenu(single, profile, { ...filters, maxPrice: total - 1 }).restaurants, []);
  assert.deepEqual(searchMenu(single, profile, { ...filters, priceBelow: total }).restaurants, []);
  assert.throws(() => calculatePrice(dosa, 0), /Quantity/);
});

test("extra exclusions cannot remove profile allergens, including on spice level zero", () => {
  const result = searchMenu(menu, profile, { excludeAllergens: ["gluten"], maxSpiceLevel: 0 });
  const dishes = result.restaurants.flatMap((row) => row.dishes);
  assert.ok(dishes.length > 0);
  for (const dish of dishes) {
    assert.equal(dish.spice_level, 0);
    assert.ok(!dish.allergens.includes("peanut") && !dish.allergens.includes("gluten"));
  }
  const restricted = searchMenu(menu, profile, { excludeAllergens: ["gluten"] });
  const ids = restricted.restaurants.flatMap((row) => row.dishes.map((dish) => dish.id));
  assert.ok(ids.includes("D0005"));
  assert.ok(!ids.includes("D0010") && !ids.includes("D0003"));
});

test("search accepts exactly the four profile diets and applies the existing policy", () => {
  const examples = {
    veg: ["D0001", "D0005"],
    jain: ["D0005"],
    eggetarian: ["D0001", "D0005"],
    nonveg: ["D0001", "D0002", "D0005"],
  };
  for (const [diet, expected] of Object.entries(examples)) {
    const parsed = searchProfileSchema.parse({ ...profile, diet });
    const groups = searchMenu(menu, parsed).restaurants;
    const ids = groups.flatMap((row) => row.dishes.map((dish) => dish.id));
    assert.deepEqual(ids.filter((id) => ["D0001", "D0002", "D0005"].includes(id)), expected);
    const delhi = searchMenu(menu, { ...parsed, city: "Delhi" });
    const allowsEgg = delhi.restaurants.some((row) => row.dishes.some((dish) => dish.id === "D0056"));
    assert.equal(allowsEgg, diet === "eggetarian" || diet === "nonveg");
  }
  assert.throws(() => searchProfileSchema.parse({ ...profile, diet: "egg" }), /diet/);
});

test("invalid coordinates and filters fail instead of silently relaxing restrictions", () => {
  assert.throws(() => searchMenu(menu, { ...profile, coordinates: { lat: 91, lng: 0 } }), /lat/);
  assert.throws(() => searchProfileSchema.parse({ ...profile, coordinates: { lat: 12 } }), /lng/);
  assert.throws(() => searchProfileSchema.parse({ ...profile, allergens: ["peenut"] }), /allergens/);
  assert.throws(() => searchMenu(menu, profile, { minSpiceLevel: 4, maxSpiceLevel: 3 }), /spice/);
  assert.throws(() => searchMenu(menu, profile, { maxSpiceLevel: 6 }), /maxSpiceLevel/);
  assert.throws(() => searchMenu(menu, profile, { maxEtaMinutes: -1 }), /maxEtaMinutes/);
  assert.throws(() => searchMenu(menu, profile, { quantity: 1.5 }), /quantity/);
});

test("search never receives evaluation outcomes or returns restaurant descriptions", () => {
  assert.deepEqual(Object.keys(menu).sort(), ["dishes", "restaurants"]);
  assert.ok(loadCatalogue().intents.every((intent) => !("expect" in intent)));
  const extra = { ...profile, expect: { arbitrary: true } };
  assert.throws(() => searchMenu(menu, extra), /expect/);
  const result = searchMenu(menu, profile);
  assert.ok(result.restaurants.every((row) => !("description" in row)));
  const item = result.restaurants.flatMap((row) => row.dishes).find((dish) => dish.id === "D0003");
  assert.ok(item);
  assert.notEqual(item.allergens, menu.dishes.find((dish) => dish.id === item.id)?.allergens);
});
