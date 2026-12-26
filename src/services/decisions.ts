import { z } from "zod";
import { rating, spiceLevel } from "../catalogue.js";

const n = z.int().nonnegative();
const option = z.strictObject({
  name: z.string(), restaurant: z.string(), price: n, minutes: n, rating, spice: spiceLevel,
  extraRupees: n, extraMinutes: n,
});
export const stages = ["Closed", "Restaurant or cuisine", "Dish or rating", "Diet", "Allergen exclusion",
  "Spice level", "Price", "Delivery time", "Matched"] as const;
export const decisionSchema = z.strictObject({
  counts: z.strictObject({ city: n, open: n, target: n, diet: n, exclusions: n, spice: n, price: n, time: n }),
  venues: z.array(z.strictObject({ name: z.string(), outcome: z.enum(stages) })),
  tradeoffs: z.array(option).max(3),
});
export type Option = z.infer<typeof option>;
export type Decision = z.infer<typeof decisionSchema>;

// Pareto frontier in constraint changes. For the same change, prefer cheaper,
// earlier, then better rated. Never turn a near miss into an eligible dish.
export function frontier(candidates: Option[]) {
  const ordered = [...candidates].sort((a, b) => a.extraRupees - b.extraRupees ||
    a.extraMinutes - b.extraMinutes || a.price - b.price || a.minutes - b.minutes ||
    b.rating - a.rating || a.name.localeCompare(b.name) || a.restaurant.localeCompare(b.restaurant));
  const best: Option[] = [];
  for (const row of ordered) {
    if (row.extraMinutes < (best.at(-1)?.extraMinutes ?? Infinity)) best.push(row);
  }
  if (best.length <= 3) return best;
  const left = best[0]!, right = best.at(-1)!;
  const cost = (r: Option) => (r.extraRupees - left.extraRupees) / (right.extraRupees - left.extraRupees)
    + (r.extraMinutes - right.extraMinutes) / (left.extraMinutes - right.extraMinutes);
  return [left, best.slice(1, -1).sort((a, b) => cost(a) - cost(b))[0]!, right];
}
