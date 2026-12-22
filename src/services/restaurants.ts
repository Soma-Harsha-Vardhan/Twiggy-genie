import { z } from "zod";
import { rating, type Restaurant } from "../catalogue.js";

export const searchText = z.string().trim().min(1).max(100);

export const restaurantFilters = z.object({
  restaurantName: searchText.optional(),
  cuisine: searchText.optional(),
  minRestaurantRating: rating.optional(),
  isOpen: z.boolean().optional(),
});

export function matchesRestaurant(row: Restaurant, filters: z.infer<typeof restaurantFilters>) {
  const { restaurantName, cuisine, minRestaurantRating, isOpen } = filters;
  if (isOpen !== undefined && row.is_open !== isOpen) return false;
  if (restaurantName && !row.name.toLowerCase().includes(restaurantName.toLowerCase())) return false;
  if (cuisine && row.cuisine.toLowerCase() !== cuisine.toLowerCase()) return false;
  return row.rating >= (minRestaurantRating ?? 0);
}

// Allowlist the fields shared with clients. Descriptions stay inside the catalogue.
export function publicRestaurant(row: Restaurant) {
  const { id, name, city, cuisine, rating, is_open, open_hours, price_band, lat, lng } = row;
  return { id, name, city, cuisine, rating, is_open, open_hours, price_band, lat, lng };
}
