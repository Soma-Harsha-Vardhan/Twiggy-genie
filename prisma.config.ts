import { defineConfig } from "prisma/config";
import dotenv from "dotenv";

dotenv.config({ quiet: true });

// Prisma Migrate's PostgreSQL connector uses sslaccept for certificate checks.
const direct = process.env.DIRECT_URL;
const target = direct && URL.canParse(direct) ? new URL(direct) : undefined;
if (target && !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
  target.searchParams.set("sslmode", "require");
  target.searchParams.set("sslaccept", "strict");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Client generation and compilation also work on a machine without credentials.
  datasource: { url: target?.href ?? "" },
});
