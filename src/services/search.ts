import { z } from "zod";
import {
  coordinatesSchema, profileSchema, rating, spiceLevel,
  type Dish, type Menu, type Restaurant,
} from "../catalogue.js";
import { checkDish } from "../policy.js";
import { estimateEtaMinutes, resolveDestination } from "./delivery.js";
import { calculatePrice, fitsBudget, priceFilters } from "./pricing.js";
import { matchesRestaurant, restaurantFilters, searchText } from "./restaurants.js";

export const searchProfileSchema = z.strictObject({
  ...profileSchema.shape,
  coordinates: coordinatesSchema.optional(),
});

export const searchFiltersSchema = z.strictObject({
  ...restaurantFilters.shape,
  // Closed venues are available for browsing only.
  isOpen: z.literal(true).optional(),
  dishName: searchText.optional(),
  minDishRating: rating.optional(),
  jainFriendly: z.boolean().optional(),
  ...priceFilters.shape,
  excludeAllergens: profileSchema.shape.allergens.optional(),
  minSpiceLevel: spiceLevel.optional(),
  maxSpiceLevel: spiceLevel.optional(),
  maxEtaMinutes: z.int().nonnegative().optional(),
}).refine(
  (filters) => (filters.minSpiceLevel ?? 0) <= (filters.maxSpiceLevel ?? 5),
  { message: "Minimum spice level cannot exceed maximum spice level" },
).refine(
  ({ minPrice = 0, maxPrice, priceBelow }) =>
    (maxPrice === undefined || minPrice <= maxPrice) &&
    (priceBelow === undefined || minPrice < priceBelow),
  { message: "Price range must contain at least one possible price" },
);

export const sortSchema = z.enum(["lowestPrice", "highestRating", "fastestDelivery"]);
export const searchRequestSchema = z.strictObject({
  profile: searchProfileSchema,
  filters: searchFiltersSchema.optional(),
  sortBy: sortSchema.optional(),
});

export type SearchProfile = z.infer<typeof searchProfileSchema>;
export type SearchFilters = z.infer<typeof searchFiltersSchema>;
type SortBy = z.infer<typeof sortSchema>;
type DishMatch = Dish & { totalPrice: number; etaMinutes: number };
type RestaurantMatch = Pick<Restaurant, "id" | "name" | "city" | "cuisine" | "rating" | "is_open"> & {
  dishes: DishMatch[];
};

// A smaller score sorts first. Negating a rating puts higher ratings first.
function score(dish: DishMatch, sortBy: SortBy) {
  switch (sortBy) {
    case "lowestPrice": return dish.totalPrice;
    case "highestRating": return -dish.rating;
    case "fastestDelivery": return dish.etaMinutes;
  }
}

function sortMatches(groups: RestaurantMatch[], sortBy: SortBy) {
  for (const group of groups) {
    group.dishes.sort((a, b) => score(a, sortBy) - score(b, sortBy) || a.id.localeCompare(b.id));
  }
  // Every group has a matching dish. Its best dish determines the group's rank.
  groups.sort((a, b) => score(a.dishes[0]!, sortBy) - score(b.dishes[0]!, sortBy)
    || a.id.localeCompare(b.id));
}

export type EmptyReason = "VENUE" | "CLOSED" | "CUISINE" | "DISH" | "DIET" | "ALLERGEN" | "BUDGET" | "ETA" | "COMBINATION";

export function searchMenu(menu: Menu, input: SearchProfile, constraints: SearchFilters = {}, sortBy?: SortBy,
  onEmpty?: (reason: EmptyReason) => void) {
  const profile = searchProfileSchema.parse(input);
  const filters = searchFiltersSchema.parse(constraints);
  const destination = resolveDestination(menu.restaurants, profile.city, profile.coordinates);
  const restrictions = {
    diet: profile.diet,
    allergens: [...profile.allergens, ...(filters.excludeAllergens ?? [])],
  };

  const open = new Map<string, Restaurant>();
  for (const restaurant of menu.restaurants) {
    if (restaurant.is_open && restaurant.city === profile.city && matchesRestaurant(restaurant, filters)) {
      open.set(restaurant.id, restaurant);
    }
  }

  const matches = new Map<string, RestaurantMatch>();
  let withinBudget = false;
  let withinTime = false;
  let candidates = 0;
  for (const dish of menu.dishes) {
    const restaurant = open.get(dish.restaurant_id);
    if (!restaurant || !checkDish(dish, restrictions).allowed) continue;
    if (filters.dishName && !dish.name.toLowerCase().includes(filters.dishName.toLowerCase())) continue;
    if (dish.rating < (filters.minDishRating ?? 0)) continue;
    if (filters.jainFriendly !== undefined && dish.jain_friendly !== filters.jainFriendly) continue;
    if (dish.spice_level < (filters.minSpiceLevel ?? 0)) continue;
    if (dish.spice_level > (filters.maxSpiceLevel ?? 5)) continue;

    const totalPrice = calculatePrice(dish, filters.quantity);
    const affordable = fitsBudget(totalPrice, profile.budget, filters);
    if (!affordable && !onEmpty) continue;
    const etaMinutes = estimateEtaMinutes(dish, restaurant, destination.point);
    const onTime = filters.maxEtaMinutes === undefined || etaMinutes <= filters.maxEtaMinutes;
    candidates++;
    withinBudget ||= affordable;
    withinTime ||= onTime;
    if (!affordable || !onTime) continue;

    // Create a group only after this one dish has passed every check.
    const { id, name, city, cuisine, rating, is_open } = restaurant;
    let group = matches.get(id);
    if (!group) {
      group = { id, name, city, cuisine, rating, is_open, dishes: [] };
      matches.set(id, group);
    }
    // A caller editing its result must not change the menu's allergen list.
    group.dishes.push({ ...dish, allergens: [...dish.allergens], totalPrice, etaMinutes });
  }

  const restaurants = [...matches.values()];
  if (!restaurants.length && onEmpty) {
    if (candidates === 0) onEmpty(explainEmpty(menu, profile, filters));
    else if (withinTime && !withinBudget) onEmpty("BUDGET");
    else if (withinBudget && !withinTime) onEmpty("ETA");
    else onEmpty("COMBINATION");
  }
  if (sortBy) sortMatches(restaurants, sortBy);
  return { locationSource: destination.source, restaurants };
}

// An empty list alone cannot identify a cause. Only report independently verifiable facts.
function explainEmpty(menu: Menu, profile: SearchProfile, filters: SearchFilters): EmptyReason {
  const named = menu.restaurants.filter(r => r.city === profile.city &&
    (!filters.restaurantName || r.name.toLowerCase().includes(filters.restaurantName.toLowerCase())));
  if (!named.length && filters.restaurantName) return "VENUE";
  if (named.length && named.every(r => !r.is_open)) return "CLOSED";
  const venues = named.filter(r => r.is_open && (!filters.cuisine || r.cuisine.toLowerCase() === filters.cuisine.toLowerCase()));
  if (!venues.length && filters.cuisine) return "CUISINE";
  const ids = new Set(venues.map(r => r.id));
  const dishes = menu.dishes.filter(d => ids.has(d.restaurant_id) &&
    (!filters.dishName || d.name.toLowerCase().includes(filters.dishName.toLowerCase())));
  if (!dishes.length) return filters.dishName ? "DISH" : "COMBINATION";
  const restrictions = { diet: profile.diet, allergens: [...profile.allergens, ...filters.excludeAllergens ?? []] };
  const decisions = dishes.map(d => checkDish(d, restrictions));
  if (decisions.every(d => !d.allowed && d.reason === "allergen")) return "ALLERGEN";
  if (decisions.every(d => !d.allowed && d.reason === "diet")) return "DIET";
  return "COMBINATION";
}
