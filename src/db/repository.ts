import type { Prisma } from "../generated/prisma/client.js";
import type { MenuRepository } from "../repository.js";

// Prisma fetches related dishes in a batch, even when many restaurants match.
export function createPostgresRepository(db: Prisma.TransactionClient): MenuRepository {
  return {
    async isReady() {
      const [counts] = await db.$queryRaw<{ ready: boolean }[]>`
        SELECT (SELECT count(*) FROM restaurants) = 120
           AND (SELECT count(*) FROM dishes) = 3000
           AND (SELECT count(DISTINCT city) FROM restaurants) = 6 AS ready
      `;
      return counts?.ready === true;
    },
    async listRestaurants() {
      return db.restaurant.findMany({ orderBy: { id: "asc" } });
    },
    async findRestaurant(id) {
      return (await db.restaurant.findUnique({ where: { id } })) ?? undefined;
    },
    async listDishes(restaurantId) {
      return db.dish.findMany({ where: { restaurant_id: restaurantId }, orderBy: { id: "asc" } });
    },
    async getMenu(city) {
      // Include closed locations in the city centroid. The policy filters availability later.
      const rows = await db.restaurant.findMany({
        where: city ? { city } : {},
        orderBy: { id: "asc" },
        include: { dishes: { orderBy: { id: "asc" } } },
      });
      return {
        restaurants: rows.map(({ dishes, ...restaurant }) => restaurant),
        dishes: rows.flatMap((row) => row.dishes),
      };
    },
  };
}
