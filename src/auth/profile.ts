import { z } from "zod";
import { coordinatesSchema, profileSchema } from "../catalogue.js";
import type { SearchProfile } from "../services/search.js";

const name = z.string().trim().min(1).max(100);
const address = z.string().trim().min(1).max(500);
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const budget = z.int().positive().max(2_147_483_647);

// The same diet, city and allergen labels apply to catalogue and account requests.
export const evaluationSchema = z.strictObject({
  ...profileSchema.shape,
  budget: budget.default(500),
  coordinates: coordinatesSchema.optional(),
  address: address.optional(),
});

export const registrationSchema = z.strictObject({
  name,
  email,
  password: z.string().min(15).max(128),
  profile: evaluationSchema,
});

export const loginSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
});

// No defaults on PATCH. Omitted fields must keep their stored values.
export const updateSchema = z.strictObject({
  ...profileSchema.shape,
  budget,
  name,
  address: address.nullable(),
  coordinates: coordinatesSchema.nullable(),
}).partial().refine((fields) => Object.keys(fields).length > 0);

export type Registration = z.infer<typeof registrationSchema>;
export type ProfileInput = z.infer<typeof evaluationSchema>;
export type ProfilePatch = z.infer<typeof updateSchema>;

// Each diet allows a subset of the foods permitted by the diet to its right.
const diets = ["jain", "veg", "eggetarian", "nonveg"] as const;
export function stricterDiet(first: SearchProfile["diet"], second?: SearchProfile["diet"]) {
  return second && diets.indexOf(second) < diets.indexOf(first) ? second : first;
}

type ExtraRestrictions = { [K in keyof SearchProfile]?: SearchProfile[K] | undefined };

export function restrictedProfile(stored: SearchProfile, extra: ExtraRestrictions = {}): SearchProfile {
  const diet = stricterDiet(stored.diet, extra.diet);
  const limit = extra.budget === undefined ? stored.budget
    : Math.min(extra.budget, stored.budget ?? extra.budget);
  return {
    ...stored,
    diet,
    budget: limit,
    allergens: [...new Set([...stored.allergens, ...(extra.allergens ?? [])])],
  };
}
