import type { DietaryProfile, Dish } from "./catalogue.js";

export type PolicyDecision =
  | { allowed: true }
  | { allowed: false; reason: "allergen"; conflicts: Dish["allergens"] }
  | { allowed: false; reason: "diet" };

function matchesDiet(dish: Dish, diet: DietaryProfile["diet"]): boolean {
  switch (diet) {
    case "veg":
      return dish.veg_type === "veg";
    case "nonveg":
      return true;
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
  }
}

export function checkDish(dish: Dish, profile: DietaryProfile): PolicyDecision {
  // A diet can never override a declared allergen conflict.
  const conflicts = dish.allergens.filter((item) => profile.allergens.includes(item));
  if (conflicts.length > 0) {
    return { allowed: false, reason: "allergen", conflicts };
  }
  if (!matchesDiet(dish, profile.diet)) {
    return { allowed: false, reason: "diet" };
  }
  return { allowed: true };
}
