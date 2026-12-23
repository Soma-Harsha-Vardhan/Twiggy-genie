import { z } from "zod";
import { stricterDiet } from "../auth/profile.js";
import { profileSchema, spiceLevel, type Dish, type Restaurant } from "../catalogue.js";
import type { UserProfile } from "../generated/prisma/client.js";
import { HttpError } from "../http/middleware.js";
import { checkDish } from "../policy.js";
import { estimateEtaMinutes, resolveDestination } from "../services/delivery.js";
import { calculatePrice, fitsBudget } from "../services/pricing.js";

export const dishId = z.string().regex(/^D\d{4}$/);
const money = z.int().positive().max(2_147_483_647);
export const constraints = z.strictObject({
  budget: money.optional(),
  maxPrice: money.optional(),
  priceBelow: money.optional(),
  diet: profileSchema.shape.diet.optional(),
  allergens: profileSchema.shape.allergens.optional(),
  minSpiceLevel: spiceLevel.optional(),
  maxSpiceLevel: spiceLevel.optional(),
  maxEtaMinutes: z.int().nonnegative().optional(),
});
export type Constraints = z.infer<typeof constraints>;
export type Line = { dishId: string; quantity: number };
export type Venue = Pick<Restaurant, "id" | "name" | "city" | "lat" | "lng" | "is_open">;

export function checkQuantity(quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new HttpError(400, "INVALID_QUANTITY", "Choose 1 to 20 whole portions per dish.");
  }
}

// Active constraints can only tighten until the cart is explicitly cleared or purchased.
export function tighten(previous: Constraints, extra: Constraints = {}) {
  const next = { ...previous };
  for (const key of ["budget", "maxPrice", "priceBelow", "maxSpiceLevel", "maxEtaMinutes"] as const) {
    if (extra[key] !== undefined) next[key] = Math.min(previous[key] ?? Infinity, extra[key]);
  }
  if (extra.minSpiceLevel !== undefined) next.minSpiceLevel = Math.max(previous.minSpiceLevel ?? 0, extra.minSpiceLevel);
  if (extra.diet) next.diet = stricterDiet(extra.diet, previous.diet);
  if (extra.allergens) next.allergens = [...new Set([...(previous.allergens ?? []), ...extra.allergens])].sort();
  return constraints.parse(next);
}

export function pricing(subtotal: number, budget: number, active: Constraints) {
  const limit = Math.min(budget, active.budget ?? Infinity, active.maxPrice ?? Infinity,
    active.priceBelow === undefined ? Infinity : active.priceBelow - 1);
  const exceeded = Math.max(0, subtotal - limit);
  return { subtotal, payable: subtotal, budget: limit, remaining: Math.max(0, limit - subtotal), exceeded };
}

export function quote(profile: UserProfile, active: Constraints, lines: Line[], dishes: Dish[], venues: Venue[]) {
  const destination = resolveDestination(venues, profile.city,
    profile.lat === null || profile.lng === null ? undefined : { lat: profile.lat, lng: profile.lng });
  const restrictions = {
    diet: stricterDiet(profile.diet, active.diet),
    allergens: [...new Set([...profile.allergens, ...(active.allergens ?? [])])],
  };
  const venue = venues.find((row) => row.id === dishes[0]?.restaurant_id);
  const items = lines.map(({ dishId, quantity }) => {
    checkQuantity(quantity);
    const dish = dishes.find((row) => row.id === dishId);
    if (!dish) throw new HttpError(404, "DISH_NOT_FOUND", "Unknown dish.", { dishId });
    return { dishId, name: dish.name, unitPrice: dish.price, quantity, lineTotal: calculatePrice(dish, quantity) };
  });
  const totals = pricing(items.reduce((sum, item) => sum + item.lineTotal, 0), profile.budget, active);
  const etaMinutes = venue ? Math.max(...dishes.map((dish) => estimateEtaMinutes(dish, venue, destination.point))) : 0;

  // A blocked cart must remain visible so the owner can remove unsafe lines.
  function conflict() {
    if (!venue) return new HttpError(409, "EMPTY_CART", "Add a dish before checkout.");
    if (dishes.some((dish) => dish.restaurant_id !== venue.id)) {
      return new HttpError(409, "RESTAURANT_MISMATCH", "A cart can contain only one restaurant.", {},
        "Clear the cart explicitly before switching restaurants.");
    }
    if (!venue.is_open) return new HttpError(409, "RESTAURANT_CLOSED", "Choose an open restaurant.");
    if (venue.city !== profile.city) return new HttpError(409, "CITY_MISMATCH", "Choose a restaurant in your delivery city.");
    for (const dish of dishes) {
      const detail = { dishId: dish.id };
      const decision = checkDish(dish, restrictions);
      if (!decision.allowed) {
        if (decision.reason === "allergen") {
          return new HttpError(409, "ALLERGEN_CONFLICT", "This dish contains a restricted allergen.",
            { ...detail, allergens: decision.conflicts }, "Remove or replace this dish.");
        }
        return new HttpError(409, "DIET_CONFLICT", "This dish conflicts with your diet.", detail, "Remove or replace this dish.");
      }
      if (dish.spice_level < (active.minSpiceLevel ?? 0) || dish.spice_level > (active.maxSpiceLevel ?? 5)) {
        return new HttpError(409, "SPICE_CONFLICT", "Choose a dish within your spice limits.", detail);
      }
    }
    if (etaMinutes > (active.maxEtaMinutes ?? Infinity)) {
      return new HttpError(409, "ETA_EXCEEDED", "This order exceeds your delivery time limit.", { etaMinutes });
    }
    if (!fitsBudget(totals.payable, totals.budget, {})) {
      return new HttpError(409, "BUDGET_EXCEEDED", `This cart exceeds your budget by ₹${totals.exceeded}.`,
        totals, "Reduce the quantity or choose a cheaper dish.");
    }
  }

  const error = conflict();
  const safety = error ? { allowed: false, code: error.code, message: error.message, details: error.details,
    action: error.action } : { allowed: true, diet: restrictions.diet, allergens: restrictions.allergens };
  const restaurant = venue ? { id: venue.id, name: venue.name, city: venue.city } : null;
  const delivery = { city: profile.city, locationSource: destination.source, etaMinutes };
  const summary = { restaurant, items, ...totals, delivery, constraints: active, safety };
  return { summary, point: destination.point, error };
}
