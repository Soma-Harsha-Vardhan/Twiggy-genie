import assert from "node:assert/strict";
import { test } from "node:test";
import { amounts, validBill } from "../web/bill.js";
import { wave, voiceProvider } from "../src/voice.js";
test("a ₹270 approval stays whole with ₹135 each and a stale split disappears", () => {
  const plan = { total: 270, count: 2, version: 7, seats: [] };
  assert.deepEqual(
    amounts(plan).map((s) => s.amount),
    [135, 135],
  );
  assert.equal(validBill(plan, 7, 270), plan);
  assert.equal(validBill(plan, 8, 270), undefined);
  assert.equal(validBill(plan, 7, 300), undefined);
});
test("per-dish group shares must add up, including when switching to equal shares", () => {
  const plan = {
    total: 571,
    count: 0,
    version: 9,
    seats: [
      { name: "Host", amount: 343 },
      { name: "Guest", amount: 228 },
    ],
  };
  assert.equal(validBill(plan, 9, 571), plan);
  assert.deepEqual(
    amounts({ ...plan, count: 2 }).map((s) => s.amount),
    [286, 285],
  );
  assert.equal(validBill({ ...plan, seats: plan.seats.slice(1) }, 9, 571), undefined);
});
test("audio format and duration are bounded by the server", () => {
  for (const n of [0, 15999, 17001, 480002]) assert.throws(() => wave(Buffer.alloc(n)));
  const data = wave(Buffer.alloc(480000));
  assert.equal(data.readUInt32LE(24), 16000);
  assert.equal(data.readUInt32LE(40), 480000);
  assert.equal(data.length, 480044);
});
test("voice sends a short WAV only with the adapter enabled and returns a draft", async () => {
  const env = { LLM_ENABLED: "true", GROQ_API_KEY: "example" };
  assert.equal(voiceProvider({ ...env, VOICE_ENABLED: "false" }), undefined);
  assert.equal(voiceProvider({ ...env, LLM_ENABLED: "false" }), undefined);
  const provider = voiceProvider(env, async (url, opts) => {
    assert.equal(url, "https://api.groq.com/openai/v1/audio/transcriptions");
    const form = opts?.body as FormData;
    assert.equal((form.get("file") as File).size, 32044);
    assert.equal(form.get("model"), "whisper-large-v3-turbo");
    return Response.json({ text: " dosa for two " });
  });
  assert.equal(await provider!(Buffer.alloc(32000)), "dosa for two");
});

import { deliveryWindow } from "../web/arrival.js";
test("IST cutoffs cover late food, time to spare and midnight", () => {
  const now = Date.parse("2026-12-27T23:40:00+05:30");
  assert.equal(deliveryWindow(now, 30, "00:05").slack, -5);
  assert.equal(deliveryWindow(now, 30, "00:15").slack, 5);
  assert.equal(deliveryWindow(now, 30, "00:15").tomorrow, true);
  assert.equal(deliveryWindow(now, 10, "23:50").slack, 0);
});

import { plan } from "../src/chat/plan.js";
import { freshPicks, type HistoryRow } from "../web/nextmeal.js";
test("meal introductions don't become a dish or erase the real request", () => {
  for (const s of [
    "its lunch time now find me something good for lunch",
    "find me something good for breakfast",
  ]) {
    const intent = plan(s);
    assert.equal(intent.kind, "search");
    assert.equal(intent.filters.dishName, undefined);
  }
  const specific = plan("it’s dinner time now find chicken biryani for two under 500 no peanut");
  assert.equal(specific.kind, "search");
  assert.equal(specific.filters.dishName, "chicken biryani");
  assert.equal(specific.filters.quantity, 2);
  assert.equal(specific.filters.priceBelow, 500);
  assert.deepEqual(specific.filters.excludeAllergens, ["peanut"]);
});
test("new meal picks skip old and current dish families and rotate kitchens", () => {
  const dish = (name: string, id: string, venueId: string, rating: number) => ({
    name,
    id,
    venueId,
    rating,
    venue: venueId,
    cuisine: "Indian",
    eta: 15,
    price: 80,
    total: 80,
    spice: 2,
    diet: "veg" as const,
    jain: false,
    allergens: [],
  });
  const rows = [
    dish("Dosa (Large)", "1", "A", 5),
    dish("Naan", "2", "A", 5),
    dish("Rice", "3", "A", 4.9),
    dish("Rice (Large)", "4", "B", 4.6),
    dish("Idli", "5", "A", 4.5),
    dish("Roll", "6", "C", 4.2),
  ];
  const old: HistoryRow = {
    id: "x",
    restaurant: { id: "B", name: "B", city: "Pune" },
    createdAt: "",
    payable: 80,
    status: "CANCELLED",
    items: [{ name: "Dosa (Regular)", dishId: "7", quantity: 1, lineTotal: 80 }],
    delivery: { etaMinutes: 15 },
    timeline: [],
  };
  const got = freshPicks(rows, [old], ["Naan"]);
  assert.deepEqual(
    got.map((x) => x.d.name),
    ["Rice", "Roll", "Idli"],
  );
  assert.deepEqual(freshPicks(rows, [old], ["Naan", ...got.map((x) => x.d.name)]), []);
});
