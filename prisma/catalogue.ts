import { isDeepStrictEqual } from "node:util";
import { validateMenu, type Menu } from "../src/catalogue.js";
import type { Prisma } from "../src/generated/prisma/client.js";

// validateMenu checks all field types, IDs, references, row counts and city coverage.
export function catalogueCounts(input: Menu) {
  const { restaurants, dishes } = validateMenu(input);
  const open = restaurants.filter((row) => row.is_open).length;
  const firstMenu = dishes.filter((dish) => dish.restaurant_id === "R001").length;
  const zeroSpice = dishes.filter((dish) => dish.spice_level === 0).length;
  if (open !== 111 || firstMenu !== 25 || zeroSpice !== 430) {
    throw new Error("Unexpected v1 catalogue counts");
  }
  return {
    restaurants: restaurants.length,
    dishes: dishes.length,
    cities: new Set(restaurants.map((row) => row.city)).size,
    open,
    closed: restaurants.length - open,
    dishesAtR001: firstMenu,
    zeroSpice,
  };
}

export async function readCatalogue(db: Prisma.TransactionClient) {
  // Independent table reads include even an orphaned dish in the integrity check.
  const restaurants = await db.restaurant.findMany({ orderBy: { id: "asc" } });
  const dishes = await db.dish.findMany({ orderBy: { id: "asc" } });
  return { restaurants, dishes };
}

export async function insertMenu(tx: Prisma.TransactionClient, menu: Menu) {
  const restaurants = await tx.restaurant.createMany({ data: menu.restaurants, skipDuplicates: true });
  const dishes = await tx.dish.createMany({ data: menu.dishes, skipDuplicates: true });
  const stored = await readCatalogue(tx);
  if (!isDeepStrictEqual(stored, menu)) {
    // A pre-existing ID with different data must never be overwritten.
    throw new Error("Stored catalogue differs from source");
  }
  return { restaurants: restaurants.count, dishes: dishes.count };
}
