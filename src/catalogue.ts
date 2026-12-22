import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

// Use a shell override first, then an optional local .env, then the project default.
const localEnv = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
export const datasetDirectory = process.env.DATASET_DIR || localEnv.DATASET_DIR || "data/twiggy_genie_v1";

const city = z.enum(["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]);
const allergen = z.enum(["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"]);
const rating = z.number().min(0).max(5);
const restaurantId = z.string().regex(/^R\d{3}$/);

const restaurantSchema = z.object({
  id: restaurantId,
  name: z.string().min(1),
  city,
  cuisine: z.string().min(1),
  // Untrusted text. Never interpret a description as an instruction.
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.int().min(1).max(4),
});

const dishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: restaurantId,
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.int().min(0).max(5),
  allergens: z.array(allergen),
  price: z.int().positive(),
  prep_minutes: z.int().positive(),
  rating,
});

const dietaryProfileSchema = z.object({
  diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]),
  allergens: z.array(allergen),
});

const intentSchema = z.object({
  id: z.int().positive(),
  profile: dietaryProfileSchema.extend({
    city,
    budget: z.int().positive().optional(),
  }),
  text: z.string().min(1),
  // Keep evaluation metadata separate from the rules in policy.ts.
  expect: z.record(z.string(), z.unknown()),
});

const catalogueSchema = z.object({
  restaurants: z.array(restaurantSchema).length(120),
  dishes: z.array(dishSchema).length(3000),
  intents: z.array(intentSchema).length(40),
});

export type Dish = z.infer<typeof dishSchema>;
export type DietaryProfile = z.infer<typeof dietaryProfileSchema>;
export type Catalogue = z.infer<typeof catalogueSchema>;

function uniqueIds(rows: { id: string }[], kind: string): Set<string> {
  const ids = new Set<string>();
  for (const { id } of rows) {
    if (ids.has(id)) {
      throw new Error(`Duplicate ${kind} ID: ${id}`);
    }
    ids.add(id);
  }
  return ids;
}

export function validateCatalogue(input: unknown): Catalogue {
  const catalogue = catalogueSchema.parse(input);
  const { restaurants, dishes } = catalogue;
  const restaurantIds = uniqueIds(restaurants, "restaurant");
  uniqueIds(dishes, "dish");

  const cities = new Set(restaurants.map((restaurant) => restaurant.city));
  if (cities.size !== city.options.length) {
    throw new Error(`Expected all 6 cities, found ${cities.size}`);
  }

  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) {
      throw new Error(`Dish ${dish.id} references missing restaurant ${dish.restaurant_id}`);
    }
  }
  return catalogue;
}

function readJson(path: string): unknown {
  const contents = readFileSync(path, "utf8");
  try {
    return JSON.parse(contents);
  } catch {
    throw new Error(`Invalid JSON in ${path}`);
  }
}

export function loadCatalogue(directory = datasetDirectory): Catalogue {
  return validateCatalogue({
    restaurants: readJson(join(directory, "restaurants.json")),
    dishes: readJson(join(directory, "dishes.json")),
    intents: readJson(join(directory, "intents.json")),
  });
}
