import type { Coordinates, Dish, Restaurant } from "../catalogue.js";

const earthRadiusKm = 6371;
const speedKmPerHour = 20;
const radians = Math.PI / 180;

export function resolveDestination(
  restaurants: Pick<Restaurant, "city" | "lat" | "lng">[],
  city: Restaurant["city"],
  coordinates?: Coordinates,
) {
  if (coordinates) {
    return { source: "user" as const, point: coordinates };
  }

  // Average the whole city, including closed restaurants, before applying filters.
  const local = restaurants.filter((restaurant) => restaurant.city === city);
  if (local.length === 0) {
    throw new Error(`No restaurant coordinates for ${city}`);
  }
  const lat = local.reduce((sum, row) => sum + row.lat, 0) / local.length;
  const lng = local.reduce((sum, row) => sum + row.lng, 0) / local.length;
  return { source: "city" as const, point: { lat, lng } };
}

// Haversine distance measures the shortest path along the Earth's surface.
function distanceKm(from: Coordinates, to: Coordinates): number {
  const deltaLat = (to.lat - from.lat) * radians;
  const deltaLng = (to.lng - from.lng) * radians;
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(from.lat * radians) * Math.cos(to.lat * radians) * Math.sin(deltaLng / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function estimateEtaMinutes(dish: Dish, restaurant: Coordinates, destination: Coordinates) {
  const travelMinutes = Math.ceil(distanceKm(restaurant, destination) * 60 / speedKmPerHour);
  return dish.prep_minutes + travelMinutes;
}
