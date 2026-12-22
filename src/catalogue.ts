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
export const spiceLevel = z.int().min(0).max(5);
export const coordinatesSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const restaurantSchema = z.object({
  id: restaurantId,
  name: z.string().min(1),
  city,
  cuisine: z.string().min(1),
  // Untrusted text. Never interpret a description as an instruction.
  description: z.string(),
  ...coordinatesSchema.shape,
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
  spice_level: spiceLevel,
  allergens: z.array(allergen),
  price: z.int().positive(),
  prep_minutes: z.int().positive(),
  rating,
});

const dietaryProfileSchema = z.object({
  diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]),
  allergens: z.array(allergen),
});

export const profileSchema = dietaryProfileSchema.extend({
  city,
  budget: z.int().positive().optional(),
});

// Validate the evaluation metadata, then discard it at the file boundary.
const intentSchema = z.object({
  id: z.int().positive(),
  profile: profileSchema,
  text: z.string().min(1),
  expect: z.record(z.string(), z.unknown()),
}).transform(({ id, profile, text }) => ({ id, profile, text }));

const menuSchema = z.object({
  restaurants: z.array(restaurantSchema).length(120),
  dishes: z.array(dishSchema).length(3000),
});

const samplesSchema = z.object({
  intents: z.array(intentSchema).length(40),
});

export type Coordinates = z.infer<typeof coordinatesSchema>;
export type Restaurant = z.infer<typeof restaurantSchema>;
export type Dish = z.infer<typeof dishSchema>;
export type DietaryProfile = z.infer<typeof dietaryProfileSchema>;
export type Menu = z.infer<typeof menuSchema>;
export type Catalogue = Menu & z.infer<typeof samplesSchema>;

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

function validateMenu(input: unknown): Menu {
  const { restaurants, dishes } = menuSchema.parse(input);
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
  return { restaurants, dishes };
}

export function validateCatalogue(input: unknown): Catalogue {
  return { ...validateMenu(input), ...samplesSchema.parse(input) };
}

function readJson(path: string): unknown {
  const contents = readFileSync(path, "utf8");
  try {
    return JSON.parse(contents);
  } catch {
    throw new Error(`Invalid JSON in ${path}`);
  }
}

function readMenuFiles(directory: string) {
  return {
    restaurants: readJson(join(directory, "restaurants.json")),
    dishes: readJson(join(directory, "dishes.json")),
  };
}

// Search only needs these two files. It can run without intents.json.
export function loadMenu(directory = datasetDirectory): Menu {
  return validateMenu(readMenuFiles(directory));
}

export function loadCatalogue(directory = datasetDirectory): Catalogue {
  return validateCatalogue({
    ...readMenuFiles(directory),
    intents: readJson(join(directory, "intents.json")),
  });
}
