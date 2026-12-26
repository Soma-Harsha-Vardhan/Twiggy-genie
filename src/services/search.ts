import { z } from "zod";
import {
  coordinatesSchema, profileSchema, rating, spiceLevel,
  type Dish, type Menu, type Restaurant,
} from "../catalogue.js";
import { frontier, stages, type Decision, type Option } from "./decisions.js";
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
  onEmpty?: (reason: EmptyReason) => void, onDecision?: (decision: Decision) => void) {
  const profile = searchProfileSchema.parse(input);
  const filters = searchFiltersSchema.parse(constraints);
  const destination = resolveDestination(menu.restaurants, profile.city, profile.coordinates);
  const restrictions = {
    diet: profile.diet,
    allergens: [...profile.allergens, ...(filters.excludeAllergens ?? [])],
  };

  const counts = { city: 0, open: 0, target: 0, diet: 0, exclusions: 0, spice: 0, price: 0, time: 0 };
  const local = new Map(menu.restaurants.filter(r => r.city === profile.city).map(r => [r.id, r]));
  const near: Option[] = [];
  const cap = Math.min(profile.budget ?? Infinity, filters.maxPrice ?? Infinity,
    filters.priceBelow === undefined ? Infinity : filters.priceBelow - 1);
  const open = new Map<string, Restaurant>();
  for (const restaurant of menu.restaurants) {
    if (restaurant.is_open && restaurant.city === profile.city && matchesRestaurant(restaurant, filters)) {
      open.set(restaurant.id, restaurant);
    }
  }

  // For each restaurant record the first filter that leaves it with no dishes.
  const progress = new Map<string, number>();
  function reached(id: string, step: number) {
    if (onDecision && step > (progress.get(id) ?? 0)) progress.set(id, step);
  }
  const matches = new Map<string, RestaurantMatch>();
  let withinBudget = false;
  let withinTime = false;
  let candidates = 0;
  for (const dish of menu.dishes) {
    const venue = local.get(dish.restaurant_id);
    if (!venue) continue;
    counts.city++;
    if (!venue.is_open) continue;
    counts.open++;
    reached(venue.id, 1);
    const restaurant = open.get(dish.restaurant_id);
    if (!restaurant) continue;
    reached(venue.id, 2);
    if (filters.dishName && !dish.name.toLowerCase().includes(filters.dishName.toLowerCase())) continue;
    if (dish.rating < (filters.minDishRating ?? 0)) continue;
    if (filters.jainFriendly !== undefined && dish.jain_friendly !== filters.jainFriendly) continue;
    counts.target++;
    reached(venue.id, 3);
    if (!checkDish(dish, { diet: profile.diet, allergens: [] }).allowed) continue;
    counts.diet++;
    reached(venue.id, 4);
    if (!checkDish(dish, restrictions).allowed) continue;
    counts.exclusions++;
    reached(venue.id, 5);
    if (dish.spice_level < (filters.minSpiceLevel ?? 0)) continue;
    if (dish.spice_level > (filters.maxSpiceLevel ?? 5)) continue;

    counts.spice++;
    reached(venue.id, 6);
    const totalPrice = calculatePrice(dish, filters.quantity);
    const affordable = fitsBudget(totalPrice, profile.budget, filters);
    if (affordable) { counts.price++; reached(venue.id, 7); }
    if (!affordable && !onEmpty && !onDecision) continue;
    const etaMinutes = estimateEtaMinutes(dish, restaurant, destination.point);
    const onTime = filters.maxEtaMinutes === undefined || etaMinutes <= filters.maxEtaMinutes;
    candidates++;
    withinBudget ||= affordable;
    withinTime ||= onTime;
    if (!affordable || !onTime) {
      // Only the request's upper price and time limits are negotiable.
      if (onDecision && totalPrice <= (profile.budget ?? Infinity) && totalPrice >= (filters.minPrice ?? 0)) {
        near.push({ name: dish.name, restaurant: restaurant.name, price: totalPrice, minutes: etaMinutes,
          rating: dish.rating, spice: dish.spice_level, extraRupees: Math.max(0, totalPrice - cap),
          extraMinutes: Math.max(0, etaMinutes - (filters.maxEtaMinutes ?? Infinity)) });
      }
      continue;
    }
    counts.time++;
    reached(venue.id, 8);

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
  onDecision?.({ counts, tradeoffs: restaurants.length ? [] : frontier(near),
    venues: [...local.values()].map(r => ({ name: r.name, outcome: stages[progress.get(r.id) ?? 0]! })) });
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
