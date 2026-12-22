import { z } from "zod";
import { loadCatalogue } from "./catalogue.js";

try {
  const { restaurants, dishes, intents } = loadCatalogue();
  const cities = new Set(restaurants.map((restaurant) => restaurant.city));
  console.log(`Validated ${restaurants.length} restaurants across ${cities.size} cities.`);
  console.log(`Validated ${dishes.length} dishes and ${intents.length} sample intents.`);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error(z.prettifyError(error));
  } else {
    console.error(error instanceof Error ? error.message : "Dataset validation failed");
  }
  process.exitCode = 1;
}
