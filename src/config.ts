import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

// Both src/config.ts and dist/config.js live one directory below the project root.
const root = resolve(import.meta.dirname, "..");
dotenv.config({ path: resolve(root, ".env"), quiet: true });

export const datasetDirectory = resolve(root, process.env.DATASET_DIR || "data/twiggy_genie_v1");

export function databaseUrl(key: "DATABASE_URL" | "DIRECT_URL") {
  const value = process.env[key];
  if (!value || !URL.canParse(value)) throw new Error(`Invalid ${key}`);
  const url = new URL(value);
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
    throw new Error(`Invalid ${key}`);
  }
  // The pg driver verifies both server identity and certificate chain for remote hosts.
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    url.searchParams.set("sslmode", "verify-full");
  }
  return url;
}

const origin = z.url({ protocol: /^https?$/ }).refine((value) => new URL(value).origin === value);

export function authConfig() {
  const hours = z.coerce.number().int().min(1).max(8760);
  return {
    secureCookies: process.env.NODE_ENV === "production",
    ttlHours: {
      session: hours.parse(process.env.SESSION_TTL_HOURS || 24),
      evaluation: hours.parse(process.env.EVAL_TOKEN_TTL_HOURS || 48),
      mcp: hours.parse(process.env.MCP_TOKEN_TTL_HOURS || 720),
    },
  };
}

export function commerceConfig(env: NodeJS.ProcessEnv = process.env) {
  const seconds = z.coerce.number().int().positive().max(86400);
  const timings = z.array(seconds).length(4)
    .refine((values) => values.every((v, i) => !i || v > values[i - 1]!))
    .parse((env.ORDER_TIMINGS_SECONDS || "15,45,90,150").split(","));
  return {
    timings,
    ttlSeconds: seconds.max(1800).parse(env.CONFIRMATION_TTL_SECONDS || 300),
  };
}

export function serverConfig() {
  const origins = process.env.CORS_ORIGINS?.split(",").map((item) => item.trim()).filter(Boolean);
  return {
    dataSource: z.enum(["postgres", "json"]).parse(process.env.DATA_SOURCE || "postgres"),
    port: z.coerce.number().int().min(1).max(65535).parse(process.env.PORT || 3000),
    corsOrigins: z.array(origin).parse(origins ?? []),
  };
}
