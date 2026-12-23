import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { databaseUrl } from "../config.js";

// Create once at the process boundary and share across all HTTP requests.
export function createDatabase() {
  const adapter = new PrismaPg({
    connectionString: databaseUrl("DATABASE_URL").href,
    max: 5,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 30_000,
  });
  return new PrismaClient({ adapter, log: [], errorFormat: "minimal" });
}

