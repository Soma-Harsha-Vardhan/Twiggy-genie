import { z } from "zod";
import {
  coordinatesSchema, profileSchema, spiceLevel,
  type Dish, type Menu, type Restaurant,
} from "../catalogue.js";
import { checkDish } from "../policy.js";
import { estimateEtaMinutes, resolveDestination } from "./delivery.js";
import { calculatePrice, fitsBudget, priceFilters } from "./pricing.js";

export const searchProfileSchema = z.strictObject({
  ...profileSchema.shape,
  coordinates: coordinatesSchema.optional(),
});

export const searchFiltersSchema = z.strictObject({
  ...priceFilters.shape,
  excludeAllergens: profileSchema.shape.allergens.optional(),
  minSpiceLevel: spiceLevel.optional(),
  maxSpiceLevel: spiceLevel.optional(),
  maxEtaMinutes: z.int().nonnegative().optional(),
}).refine(
  (filters) => (filters.minSpiceLevel ?? 0) <= (filters.maxSpiceLevel ?? 5),
  { message: "Minimum spice level cannot exceed maximum spice level" },
);

export type SearchProfile = z.infer<typeof searchProfileSchema>;
export type SearchFilters = z.infer<typeof searchFiltersSchema>;
type DishMatch = Dish & { totalPrice: number; etaMinutes: number };
type RestaurantMatch = Pick<Restaurant, "id" | "name" | "city" | "cuisine"> & {
  dishes: DishMatch[];
};

export function searchMenu(menu: Menu, input: SearchProfile, constraints: SearchFilters = {}) {
  const profile = searchProfileSchema.parse(input);
  const filters = searchFiltersSchema.parse(constraints);
  const destination = resolveDestination(menu.restaurants, profile.city, profile.coordinates);
  const restrictions = {
    diet: profile.diet,
    allergens: [...profile.allergens, ...(filters.excludeAllergens ?? [])],
  };

  const open = new Map<string, Restaurant>();
  for (const restaurant of menu.restaurants) {
    if (restaurant.is_open && restaurant.city === profile.city) {
      open.set(restaurant.id, restaurant);
    }
  }

  const matches = new Map<string, RestaurantMatch>();
  for (const dish of menu.dishes) {
    const restaurant = open.get(dish.restaurant_id);
    if (!restaurant || !checkDish(dish, restrictions).allowed) continue;
    if (dish.spice_level < (filters.minSpiceLevel ?? 0)) continue;
    if (dish.spice_level > (filters.maxSpiceLevel ?? 5)) continue;

    const totalPrice = calculatePrice(dish, filters.quantity);
    if (!fitsBudget(totalPrice, profile.budget, filters)) continue;
    const etaMinutes = estimateEtaMinutes(dish, restaurant, destination.point);
    if (filters.maxEtaMinutes !== undefined && etaMinutes > filters.maxEtaMinutes) continue;

    // Create a group only after this one dish has passed every check.
    const { id, name, city, cuisine } = restaurant;
    let group = matches.get(id);
    if (!group) {
      group = { id, name, city, cuisine, dishes: [] };
      matches.set(id, group);
    }
    // A caller editing its result must not change the menu's allergen list.
    group.dishes.push({ ...dish, allergens: [...dish.allergens], totalPrice, etaMinutes });
  }

  return { locationSource: destination.source, restaurants: [...matches.values()] };
}
