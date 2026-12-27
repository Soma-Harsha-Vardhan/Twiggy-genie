import { savingsSchema } from "../commerce/savings.js";
import { decisionSchema } from "../services/decisions.js";
import { z } from "zod";
import { profileSchema, rating, restaurantId, spiceLevel } from "../catalogue.js";
import { constraints, dishId } from "../commerce/rules.js";
import { searchFiltersSchema, sortSchema } from "../services/search.js";

const { city, diet, allergens } = profileSchema.shape;
const count = z.int().nonnegative();
const portions = z.int().min(1).max(20);
const page = z.int().min(1).max(1_000_000).default(1).describe("One-based page.");
const pagination = z.strictObject({ page: count, limit: count, total: count, totalPages: count });
const filters = searchFiltersSchema.shape;

export const searchInput = z.strictObject({
  ...filters,
  explain: z.boolean().optional().describe("Include counts and hypothetical changes. Only restaurants are matches."),
  isOpen: filters.isOpen.describe("Search accepts true only. Use get_menu to browse closed venues."),
  cuisine: filters.cuisine.describe("Exact cuisine, ignoring case."),
  restaurantName: filters.restaurantName.describe("Part of the restaurant name."),
  dishName: filters.dishName.describe("Part of the dish name."),
  minRestaurantRating: filters.minRestaurantRating.describe("Minimum venue rating out of five."),
  minDishRating: filters.minDishRating.describe("Minimum dish rating out of five."),
  diet: diet.optional().describe("Additional diet, only stricter restrictions apply."),
  jainFriendly: filters.jainFriendly.describe("Match the dish's Jain flag."),
  excludeAllergens: filters.excludeAllergens.describe("Extra exclusions beyond the saved profile."),
  minSpiceLevel: filters.minSpiceLevel.describe("Minimum spice, 0 to 5."),
  maxSpiceLevel: filters.maxSpiceLevel.describe("Maximum spice, 0 to 5."),
  quantity: portions.default(1).describe("Portions per dish for total price."),
  minPrice: filters.minPrice.describe("Inclusive minimum in rupees."),
  maxPrice: filters.maxPrice.describe("Inclusive maximum in rupees."),
  priceBelow: filters.priceBelow.describe("Exclusive upper price in rupees."),
  maxEtaMinutes: filters.maxEtaMinutes.describe("Inclusive delivery deadline in minutes."),
  sortBy: sortSchema.optional().describe("Ranks venues by best qualifying dish."),
  page, limit: z.int().min(1).max(5).default(3).describe("Restaurants per page."),
  dishLimit: z.int().min(1).max(25).default(3).describe("Top dishes per restaurant."),
});
export const menuInput = z.strictObject({
  restaurantId: restaurantId.describe("Original restaurant ID from search."),
  page, limit: z.int().min(1).max(25).default(10).describe("Dishes per page."),
});
const venue = z.strictObject({ id: restaurantId, name: z.string(), city });
const listing = venue.extend({ cuisine: z.string(), rating, is_open: z.boolean() });
const food = z.strictObject({
  id: dishId, name: z.string(), price: count, rating, spice_level: spiceLevel,
  veg_type: z.enum(["veg", "egg", "nonveg"]), jain_friendly: z.boolean(), allergens,
  dietaryEligible: z.boolean(),
});
const locationSource = z.enum(["city", "user"]);
export const searchOutput = z.strictObject({
  locationSource, pagination, decision: decisionSchema.optional(),
  priceLimit: count.optional(), cartLimits: constraints.optional(),
  emptyReason: z.enum(["VENUE", "CLOSED", "CUISINE", "DISH", "ALLERGEN", "DIET", "BUDGET", "ETA", "COMBINATION"]).optional(),
  restaurants: z.array(listing.extend({
    matchingDishes: count,
    dishes: z.array(food.extend({ totalPrice: count, etaMinutes: count, prepMinutes: count.optional() })),
  })),
});
export const menuOutput = z.strictObject({
  restaurant: listing, pagination, dishes: z.array(food.extend({ withinBudget: z.boolean() })),
});

export const viewInput = z.strictObject({ suggestSavings: z.boolean().optional() });
export const previewInput = z.strictObject({
  constraints: constraints.optional().describe("Extra cart limits. These persist until checkout or explicit clear."),
});
export const editInput = previewInput.extend({
  operation: z.enum(["add", "set", "remove", "replace", "clear", "applySavings"]).default("add")
    .describe("Add increments. Set needs quantity. Remove needs only dishId. Clear takes no other fields."),
  proposedAdd: z.strictObject({ dishId, quantity: portions, constraints: constraints.optional() }).optional()
    .describe("Only for applySavings after a blocked addition. Repeat the exact proposed addition."),
  savingsKey: savingsSchema.shape.key.optional().describe("Only for applySavings after explicit approval of the exact offer."),
  dishId: dishId.optional().describe("Required except for clear and applySavings. For replace, the old dish."),
  quantity: portions.optional().describe("Add defaults to one. Replace defaults to the original quantity."),
  replacementDishId: dishId.optional().describe("New dish, required only for replace."),
});
const secret = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const placeInput = z.strictObject({
  confirmationId: secret.describe("Single-use ID for the exact quote and approval stage."),
});
export const orderInput = z.strictObject({ orderId: z.uuid().describe("Order ID returned by place_order.") });

const line = z.strictObject({ dishId, name: z.string(), unitPrice: count, quantity: portions, lineTotal: count });
const delivery = z.strictObject({ city, locationSource, etaMinutes: count });
const amounts = { subtotal: count, payable: count, items: z.array(line), delivery };
export const cartOutput = z.strictObject({
  ...amounts, restaurant: venue.nullable(), budget: count, remaining: count, exceeded: count,
  cartVersion: count, constraints, savings: savingsSchema.optional(),
  // Only return the decision, never the saved profile.
  safety: z.object({ allowed: z.boolean(), code: z.string().optional(),
    message: z.string().optional(), action: z.string().optional() }),
});
const timestamp = z.iso.datetime();
export const previewOutput = cartOutput.extend({
  confirmationId: secret, expiresAt: timestamp, stage: z.literal(1), requiresSecondConfirmation: z.boolean(),
});
const status = z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]);
export const orderOutput = z.strictObject({
  ...amounts, orderId: z.uuid(), restaurant: venue, status, createdAt: timestamp, lastStatusChange: timestamp,
  simulationDueAt: timestamp.optional().describe("Accelerated simulation deadline. Only timeline events confirm progress."),
  canCancel: z.boolean(), timeline: z.array(z.strictObject({ status, occurredAt: timestamp })),
});
export const placeOutput = z.strictObject({
  status: z.enum(["PLACED", "SECOND_CONFIRMATION_REQUIRED"]), payable: count,
  orderId: z.uuid().optional(), order: orderOutput.optional(),
  confirmationId: secret.optional(), expiresAt: timestamp.optional(), stage: z.literal(2).optional(),
  action: z.string().optional(),
}).refine((v) => v.status === "PLACED"
  ? !!v.order && v.orderId === v.order.orderId && !v.confirmationId && !v.expiresAt && !v.stage
  : !!v.confirmationId && !!v.expiresAt && v.stage === 2 && !v.order && !v.orderId);
