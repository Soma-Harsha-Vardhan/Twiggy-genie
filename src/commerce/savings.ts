import { z } from "zod";
import { rating } from "../catalogue.js";
import type { Dish } from "../generated/prisma/client.js";
import { dishId, type Line } from "./rules.js";

const value = z.int().nonnegative();
const listing = z.strictObject({ id: dishId, price: value, rating, prep: value });
export const savingsSchema = z.strictObject({
  key: z.string().regex(/^[0-9a-f]{64}$/), before: value, after: value, minutes: value,
  changes: z.array(z.strictObject({ name: z.string(), quantity: value, from: listing, to: listing })),
});
const details = (d: Dish) => ({ id: d.id, price: d.price, rating: d.rating, prep: d.prep_minutes });
const group = (d: Dish) => JSON.stringify([d.restaurant_id, d.name, d.veg_type, d.spice_level,
  d.jain_friendly, [...d.allergens].sort()]);

// Equivalent listings have identical policy labels. Fill the cheapest slots first,
// moving the most expensive portions first. No split across restaurants or slower kitchen.
export function optimise(lines: Line[], menu: Dish[]) {
  const quantities = new Map(lines.map(l => [l.dishId, l.quantity]));
  const qty = (d: Dish) => quantities.get(d.id) ?? 0;
  const source = menu.filter(d => qty(d)).sort((a, b) => b.price - a.price || a.id.localeCompare(b.id));
  if (!source.length || source.length !== lines.length) return;
  const kitchen = Math.max(...source.map(d => d.prep_minutes));
  const options = menu.filter(d => d.prep_minutes <= kitchen)
    .sort((a, b) => a.price - b.price || b.rating - a.rating || a.prep_minutes - b.prep_minutes || a.id.localeCompare(b.id));
  const changes: z.infer<typeof savingsSchema>["changes"] = [];
  for (const from of source) {
    for (const to of options) {
      if (!qty(from) || to.price >= from.price) break;
      if (group(to) !== group(from) || qty(to) >= 20) continue;
      const quantity = Math.min(qty(from), 20 - qty(to));
      quantities.set(from.id, qty(from) - quantity);
      quantities.set(to.id, qty(to) + quantity);
      changes.push({ name: from.name, quantity, from: details(from), to: details(to) });
    }
  }
  if (!changes.length) return;
  const items = [...quantities].filter(([, q]) => q > 0).sort(([a], [b]) => a.localeCompare(b))
    .map(([dishId, quantity]) => ({ dishId, quantity }));
  return { items, changes };
}
