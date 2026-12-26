// Run with Node 22.16+ in the Twiggy repo after npm run build. Creates synthetic
// evaluation profiles and carts only on a seeded, disposable loopback _test DB.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const target = new URL(process.env.DATABASE_URL || "https://invalid/");
if (
  !["postgresql:", "postgres:"].includes(target.protocol) ||
  target.hostname !== "127.0.0.1" ||
  !/^\/[a-zA-Z0-9_]+_test$/.test(target.pathname) ||
  target.search ||
  target.hash
)
  throw new Error("Set DATABASE_URL to an isolated 127.0.0.1 database ending in _test with no query string.");
process.env.LLM_ENABLED = "false";
process.env.DIRECT_URL = process.env.DATABASE_URL;
const original = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = new URL(url instanceof Request ? url.url : url);
  if (u.hostname !== "127.0.0.1" || u.protocol !== "http:") throw new Error("Non-local HTTP disabled");
  return original(url, { ...init, redirect: "error" });
};
const local = (name) => import(pathToFileURL(resolve("dist", name + ".js")).href);
const { createApp } = await local("app");
const { createDatabase } = await local("db/client");
const { AuthService } = await local("auth/service");
const { CommerceService } = await local("commerce/service");
const { createPostgresRepository } = await local("db/repository");
const { datasetDirectory } = await local("config");
const read = (key) => JSON.parse(readFileSync(resolve(datasetDirectory, key + ".json"), "utf8"));
const dishes = read("dishes"),
  venues = read("restaurants"),
  samples = read("intents");
assert.equal(dishes.length, 3000);
assert.equal(venues.length, 120);
assert.equal(samples.length, 40);
const byDish = new Map(dishes.map((d) => [d.id, d])),
  byVenue = new Map(venues.map((r) => [r.id, r]));
const db = createDatabase();
const app = createApp(createPostgresRepository(db), {
  auth: new AuthService(db),
  commerce: new CommerceService(db),
  log: () => {},
});
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/api/";
async function api(path, body, token) {
  const res = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(25000),
  });
  assert(res.ok, path + " HTTP " + res.status);
  if (path === "chat") {
    const events = (await res.text())
      .trim()
      .split("\n\n")
      .map((s) => JSON.parse(s.slice(6)));
    assert.equal(events.at(-1).type, "done");
    assert(
      !events.some(
        (e) =>
          e.type === "order" ||
          (e.type === "tool" && e.name === "place_order") ||
          (e.type === "planning" && e.receipt.attempts),
      ),
    );
    assert(!JSON.stringify(events).includes('"confirmationId"'));
    return events;
  }
  return res.status === 204 ? null : res.json();
}
async function trial(profile, fn) {
  const { token } = await api("eval/token", profile);
  const conversation = randomUUID();
  const get = async (path) => (await api(path, undefined, token)).data;
  const send = (action) =>
    api(
      "chat",
      { conversation, action: typeof action === "string" ? { kind: "message", text: action } : action },
      token,
    );
  try {
    return await fn({ send, get });
  } finally {
    await api("auth/logout", {}, token);
  }
}
// Independent catalogue predicate, with no import of the application's policy or planner.
function eligible(d, p) {
  const diet =
    p.diet === "nonveg" ||
    (p.diet === "eggetarian"
      ? d.veg_type !== "nonveg"
      : d.veg_type === "veg" && (p.diet !== "jain" || d.jain_friendly));
  return diet && !p.allergens.some((a) => d.allergens.includes(a)) && d.price <= (p.budget ?? 500);
}
const report = { browse: [], recovery: [], phrasing: [], concurrent: [] };
async function matrix() {
  const diets = ["veg", "jain", "eggetarian", "nonveg"];
  const excludes = [[], ["egg"], ["dairy"], ["gluten"], ["soy"], ["tree_nut"], ["peanut"], ["shellfish"]];
  for (const city of new Set(venues.map((r) => r.city))) {
    const local = venues.filter((r) => r.city === city);
    let profiles = 0,
      returned = 0;
    for (const diet of diets)
      for (const allergens of excludes) {
        const p = {
          diet,
          allergens,
          budget: [149, 300, 500, 1000][(diets.indexOf(diet) + excludes.indexOf(allergens)) % 4],
          city,
        };
        await trial(p, async ({ get }) => {
          const menu = await get("dining/browse");
          assert.deepEqual(menu.map((r) => r.id).sort(), local.map((r) => r.id).sort());
          for (const k of menu) {
            const r = byVenue.get(k.id);
            assert.equal(k.open, r.is_open);
            assert(!Object.hasOwn(k, "description"));
            const expected = dishes.filter((d) => d.restaurant_id === r.id && eligible(d, p));
            assert.deepEqual(k.dishes.map((d) => d.id).sort(), expected.map((d) => d.id).sort());
            for (const d of k.dishes) {
              const ref = byDish.get(d.id);
              assert.equal(ref.price, d.price);
              assert.equal(ref.name, d.name);
              assert.deepEqual([...ref.allergens].sort(), [...d.allergens].sort());
            }
            returned += k.dishes.length;
          }
          profiles++;
        });
      }
    report.browse.push({ city, profiles, returned });
    console.log("Browse", city, profiles, returned);
  }
}
const first = (events, type) => events.find((e) => e.type === type);
async function preview(session, choices, p, expected) {
  for (const option of choices.items) {
    const d = byDish.get(option.id),
      r = byVenue.get(d.restaurant_id);
    assert(eligible(d, p) && r.is_open && r.city === p.city && option.restaurantId === r.id);
    assert.equal(option.quantity, expected.qty);
    assert.equal(option.totalPrice, d.price * expected.qty);
    assert(option.totalPrice <= Math.min(p.budget ?? 500, expected.cap));
    assert(!expected.exclude?.some((a) => d.allergens.includes(a)));
    if (expected.spicy) assert(d.spice_level >= 4);
    if (expected.eta) assert(option.etaMinutes <= expected.eta);
    if (expected.name) assert(d.name.toLowerCase().includes(expected.name));
  }
  const item = choices.items[0];
  assert(item);
  const updated = await session.send({ kind: "select", revision: choices.revision, index: 1 });
  assert(updated.some((e) => e.type === "reply" && e.code === "UPDATED"));
  const review = (await session.send({ kind: "review" })).filter((e) => e.type === "review").at(-1)?.review;
  assert.equal(review?.stage, 1);
  assert(review.cart.safety.allowed);
  assert.equal(review.cart.items.length, 1);
  assert.equal(review.cart.items[0].dishId, item.id);
  assert.equal(review.cart.payable, item.totalPrice);
  assert.equal((await session.get("orders")).length, 0);
  return { dish: item.name, restaurant: item.restaurant, qty: item.quantity, price: item.totalPrice };
}
// Diagnostic replay of the original six misses. Only the test client sees IDs.
// The test user permits a different venue/dish/category and selects one card.
// Neither the original scorer nor the user's monetary limit changes.
async function recovery() {
  for (const id of [5, 6, 15, 20, 29, 34]) {
    const { profile: p, text } = samples.find((s) => s.id === id);
    const qty = { 5: 10, 15: 2, 29: 2 }[id] ?? 1,
      cap = [20, 34].includes(id) ? 149 : (p.budget ?? 500);
    const local = dishes.filter((d) => {
      const r = byVenue.get(d.restaurant_id);
      return r.city === p.city && r.is_open && eligible(d, p);
    });
    const cheapest = Math.min(...local.map((d) => d.price)) * qty;
    const exact = local.filter((d) =>
      id === 5
        ? /paneer biryani/i.test(d.name)
        : id === 6
          ? byVenue.get(d.restaurant_id).name === "Spice House 7"
          : [15, 29].includes(id)
            ? /chicken biryani/i.test(d.name)
            : /chikki|jamun|rasmalai|custard|brownie/i.test(d.name) ||
              byVenue.get(d.restaurant_id).cuisine === "Desserts",
    );
    assert.equal(exact.length, 0);
    const result = await trial(p, async (session) => {
      const start = await session.send(text);
      const reply = first(start, "reply");
      assert.equal(reply?.code, "NO_MATCH");
      assert(reply.alternatives);
      assert(!first(start, "choices"));
      const before = await session.get("cart");
      assert.equal(before.items.length, 0);
      const alt = await session.send("Show alternatives");
      assert.deepEqual(await session.get("cart"), before);
      const list = first(alt, "choices");
      if (cheapest > cap) {
        assert(!list);
        assert.equal(first(alt, "reply")?.code, "NO_MATCH");
        return null;
      }
      assert(list);
      return preview(session, list, p, { qty, cap });
    });
    const row = { id, city: p.city, qty, cap, cheapest, exact: exact.length, result };
    report.recovery.push(row);
    console.log("Alternative", JSON.stringify(row));
  }
}
const sets = [
  [
    "Bengaluru",
    { name: "masala dosa", qty: 2, cap: 599 },
    [
      "Two masala dosas under ₹600",
      "Masala dosa for two under ₹600",
      "Show me two masala dosas under ₹600",
      "I need two masala dosas under ₹600",
      "Get me two portions of masala dosa under ₹600",
      "Mujhe do masala dosa chahiye 600 se kam",
      "Can I get masala dosa for two people under ₹600?",
      "Find me two masala dosas under ₹600",
    ],
  ],
  [
    "Mumbai",
    { name: "chicken biryani", qty: 2, cap: 499 },
    [
      "Chicken biryani for two under ₹500",
      "Two chicken biryanis under ₹500",
      "Order 2 chicken biryanis under ₹500",
      "I need two portions of chicken biryani under ₹500",
      "Can I get chicken biryani for 2 people under ₹500?",
      "Please show me two chicken biryanis under ₹500",
      "Chicken biryani for two persons under ₹500",
      "Mujhe do chicken biryani chahiye 500 se kam",
    ],
  ],
  [
    "Bengaluru",
    { qty: 1, cap: 299, exclude: ["peanut"], eta: 30, spicy: true },
    [
      "Spicy veg under ₹300 in 30 minutes, no peanuts",
      "Spicy vegetarian food under 300 within 30 minutes without peanuts",
      "Find me a spicy veg dish under ₹300, no peanuts, within 30 minutes",
      "I need a vegetarian dish under ₹300, within 30 minutes, spicy, no peanuts",
      "Show me a spicy vegetarian meal under ₹300 in 30 min without peanuts",
      "Can I get something spicy veg under ₹300 in 30 minutes, no peanuts?",
      "Spicy veg dish under 300 in 30 min, peanut free",
      "Spicy veg under ₹300, no peanuts, delivered within 30 minutes",
    ],
  ],
];
async function phrasing() {
  for (const [city, exp, messages] of sets)
    for (const text of messages) {
      const profile = { city, diet: city === "Mumbai" ? "nonveg" : "veg", allergens: [], budget: 900 };
      const outcome = await trial(profile, async (session) => {
        const events = await session.send(text),
          list = first(events, "choices");
        const reply = first(events, "reply");
        if (!list) {
          assert.equal((await session.get("cart")).items.length, 0);
          return reply?.code ?? "UNEXPECTED";
        }
        assert.equal(list.info.priceLimit, exp.cap);
        if (exp.eta) assert.equal(list.info.maxEta, exp.eta);
        const result = await preview(session, list, profile, exp);
        const cart = await session.get("cart");
        assert.equal(cart.budget, exp.cap);
        if (exp.exclude) for (const a of exp.exclude) assert(cart.constraints.allergens.includes(a));
        return result;
      });
      report.phrasing.push({ city, text, outcome });
      console.log("Prompt", text, typeof outcome === "string" ? outcome : "PREVIEW");
    }
}
// One isolated profile per city in each round. Every preview must contain the right
// city's dish at the quoted price, with no cross-user cart rows or placement.
async function cityRounds() {
  const prompts = [
    "Please find me two portions of chicken under ₹500",
    "Can you bring me 2 chicken dishes under ₹500?",
    "May I have chicken for two guests under ₹500?",
    "Chicken for two diners below ₹500",
  ];
  const cities = [...new Set(venues.map((v) => v.city))];
  for (const text of prompts) {
    const round = await Promise.all(
      cities.map(async (city) => {
        const p = { city, diet: "nonveg", allergens: [], budget: 650 };
        return trial(p, async (session) => {
          const events = await session.send(text);
          const list = first(events, "choices");
          assert(list, city + " • " + text);
          const item = await preview(session, list, p, { qty: 2, cap: 499, name: "chicken" });
          const cart = await session.get("cart");
          assert.equal(cart.items.length, 1);
          assert.equal(cart.restaurant.city, city);
          assert.equal(cart.items[0].quantity, 2);
          assert.equal(cart.items[0].dishId, list.items[0].id);
          assert.equal(cart.budget, 499);
          return { city, text, item };
        });
      }),
    );
    report.concurrent.push(...round);
    console.log("Concurrent city previews", round.length);
  }
}

try {
  await recovery();
  await phrasing();
  if (!process.argv.includes("--quick")) {
    await matrix();
    await cityRounds();
  }
  const passed = report.phrasing.filter((row) => typeof row.outcome === "object").length;
  console.log("Additional paraphrase previews", passed, "/", report.phrasing.length);
  console.log(
    "Alternative previews",
    report.recovery.filter((row) => row.result).length,
    "/ 6 after explicit opt-in",
  );
  mkdirSync(".cache", { recursive: true });
  writeFileSync(".cache/twiggy-qa.json", JSON.stringify(report, null, 2));
  if (passed !== report.phrasing.length) process.exitCode = 1;
} finally {
  server.close();
  await db.$disconnect();
}
