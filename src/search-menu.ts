import { readFileSync } from "node:fs";
import { z } from "zod";
import { loadMenu } from "./catalogue.js";
import { searchFiltersSchema, searchMenu, searchProfileSchema } from "./services/search.js";

const requestSchema = z.strictObject({
  profile: searchProfileSchema,
  filters: searchFiltersSchema.optional(),
});

try {
  if (process.stdin.isTTY) {
    throw new Error("Pipe a JSON request into npm run search. See the example in README.md.");
  }
  const input: unknown = JSON.parse(readFileSync(0, "utf8"));
  const { profile, filters } = requestSchema.parse(input);
  const results = searchMenu(loadMenu(), profile, filters);
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  if (error instanceof SyntaxError) {
    console.error("Expected a valid JSON request.");
  } else if (error instanceof z.ZodError) {
    console.error(z.prettifyError(error));
  } else {
    console.error(error instanceof Error ? error.message : "Search failed");
  }
  process.exitCode = 1;
}
