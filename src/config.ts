import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// Both src/config.ts and dist/config.js live one directory below the project root.
const root = resolve(import.meta.dirname, "..");
dotenv.config({ path: resolve(root, ".env"), quiet: true });

export const datasetDirectory = resolve(root, process.env.DATASET_DIR || "data/twiggy_genie_v1");

const origin = z.url({ protocol: /^https?$/ }).refine((value) => new URL(value).origin === value);

export function serverConfig() {
  const origins = process.env.CORS_ORIGINS?.split(",").map((item) => item.trim()).filter(Boolean);
  return {
    port: z.coerce.number().int().min(1).max(65535).parse(process.env.PORT || 3000),
    corsOrigins: z.array(origin).parse(origins ?? []),
  };
}
