import { z } from "zod";
import type { Dish } from "../catalogue.js";

export class InvalidQuantityError extends RangeError {}

export const priceFilters = z.object({
  quantity: z.int().positive().optional(),
  minPrice: z.int().nonnegative().optional(),
  maxPrice: z.int().nonnegative().optional(),
  priceBelow: z.int().positive().optional(),
});

// All amounts are whole rupees. Only the listed food price is available in v1.
export function calculatePrice(dish: Dish, quantity = 1): number {
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new InvalidQuantityError("Quantity must be a positive integer");
  }
  const total = dish.price * quantity;
  if (!Number.isSafeInteger(total)) {
    throw new InvalidQuantityError("Price exceeds the safe integer range");
  }
  return total;
}

export function fitsBudget(total: number, budget: number | undefined, filters: z.infer<typeof priceFilters>) {
  if (budget !== undefined && total > budget) return false;
  if (filters.minPrice !== undefined && total < filters.minPrice) return false;
  if (filters.maxPrice !== undefined && total > filters.maxPrice) return false;
  if (filters.priceBelow !== undefined && total >= filters.priceBelow) return false;
  return true;
}
