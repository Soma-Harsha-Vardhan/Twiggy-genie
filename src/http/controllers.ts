import type { Request, Response } from "express";
import { z } from "zod";
import { profileSchema, rating, restaurantId } from "../catalogue.js";
import type { MenuRepository } from "../repository.js";
import { matchesRestaurant, publicRestaurant, restaurantFilters } from "../services/restaurants.js";
import { searchMenu, searchRequestSchema } from "../services/search.js";
import { HttpError } from "./middleware.js";
import { currentIdentity } from "../auth/http.js";
import { restrictedProfile } from "../auth/profile.js";

const noQuery = z.strictObject({});
const page = z.int().min(1).max(1_000_000);
const limit = z.int().min(1).max(50);
const digits = z.string().regex(/^\d+$/).transform(Number);
const queryPaging = {
  page: digits.pipe(page).default(1),
  limit: digits.pipe(limit).default(25),
};

const listQuery = z.strictObject({
  ...queryPaging,
  ...restaurantFilters.shape,
  city: profileSchema.shape.city.optional(),
  isOpen: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
  minRestaurantRating: z.string().regex(/^\d+(\.\d+)?$/).transform(Number).pipe(rating).optional(),
  sortBy: z.enum(["highestRating", "id"]).default("id"),
});

const menuQuery = z.strictObject({
  ...queryPaging,
  sortBy: z.enum(["lowestPrice", "highestRating", "id"]).default("id"),
});

const searchBody = searchRequestSchema.extend({ page: page.default(1), limit: limit.default(25) });
const signedInSearch = searchBody.extend({ profile: searchBody.shape.profile.partial().optional() });

function paginate<T>(rows: T[], options: { page: number; limit: number }) {
  const { page, limit } = options;
  const start = (page - 1) * limit;
  return {
    items: rows.slice(start, start + limit),
    pagination: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) },
  };
}

export function controllers(repository: MenuRepository) {
  async function lookup(req: Request) {
    const id = restaurantId.parse(req.params.restaurantId);
    const row = await repository.findRestaurant(id);
    if (!row) throw new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant not found");
    return publicRestaurant(row);
  }

  return {
    health(req: Request, res: Response) {
      noQuery.parse(req.query);
      res.json({ data: { status: "ok" } });
    },

    async ready(req: Request, res: Response) {
      noQuery.parse(req.query);
      const available = await repository.isReady().catch(() => false);
      if (!available) throw new HttpError(503, "NOT_READY", "Catalogue unavailable");
      res.json({ data: { status: "ready" } });
    },

    async list(req: Request, res: Response) {
      const query = listQuery.parse(req.query);
      const rows = await repository.listRestaurants();
      const matching = rows.filter((row) =>
        (!query.city || row.city === query.city) && matchesRestaurant(row, query));
      matching.sort((a, b) => {
        const byRating = query.sortBy === "highestRating" ? b.rating - a.rating : 0;
        return byRating || a.id.localeCompare(b.id);
      });
      const { items, pagination } = paginate(matching, query);
      res.json({ data: items.map(publicRestaurant), pagination });
    },

    async details(req: Request, res: Response) {
      noQuery.parse(req.query);
      res.json({ data: await lookup(req) });
    },

    async menu(req: Request, res: Response) {
      const query = menuQuery.parse(req.query);
      const restaurant = await lookup(req);
      const dishes = await repository.listDishes(restaurant.id);
      const sorted = [...dishes].sort((a, b) => {
        if (query.sortBy === "lowestPrice" && a.price !== b.price) return a.price - b.price;
        if (query.sortBy === "highestRating" && a.rating !== b.rating) return b.rating - a.rating;
        return a.id.localeCompare(b.id);
      });
      const { items, pagination } = paginate(sorted, query);
      res.json({ data: { restaurant, dishes: items }, pagination });
    },

    async search(req: Request, res: Response) {
      noQuery.parse(req.query);
      if (req.is("application/json") === false) {
        throw new HttpError(415, "UNSUPPORTED_MEDIA", "Use application/json");
      }
      const stored = currentIdentity(res)?.user.profile;
      const body = stored ? signedInSearch.parse(req.body) : searchBody.parse(req.body);
      const profile = stored ? restrictedProfile({
        city: stored.city, coordinates: stored.coordinates ?? undefined,
        diet: stored.diet, allergens: stored.allergens, budget: stored.budget,
      }, body.profile) : searchBody.shape.profile.parse(body.profile);
      const menu = await repository.getMenu(profile.city);
      const result = searchMenu(menu, profile, body.filters, body.sortBy);
      const { items, pagination } = paginate(result.restaurants, body);
      res.json({ data: { locationSource: result.locationSource, restaurants: items }, pagination });
    },
  };
}
