import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { Client } from "pg";
import { databaseUrl } from "../src/config.js";

async function inspect(key: "DATABASE_URL" | "DIRECT_URL") {
  const client = new Client({
    connectionString: databaseUrl(key).href,
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    const { rows: [state] } = await client.query(`
      SELECT count(*)::int AS tables,
             bool_or(tablename = '_prisma_migrations') AS history
      FROM pg_tables WHERE schemaname = 'public'
    `);
    const history = state.history
      ? await client.query("SELECT finished_at, rolled_back_at FROM public._prisma_migrations")
      : undefined;
    console.log(`${key} connected. Public tables: ${state.tables}. Migration records: ${history?.rowCount ?? 0}.`);
    if (history?.rows.some((row) => !row.finished_at && !row.rolled_back_at)) {
      throw new Error("Unresolved migration");
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const command = process.argv[2];
  if (command === "check") {
    await inspect("DATABASE_URL");
    await inspect("DIRECT_URL");
    return;
  }
  if (command !== "deploy" && command !== "studio") throw new Error("Unknown command");
  const direct = databaseUrl("DIRECT_URL");
  const app = databaseUrl("DATABASE_URL");
  if (app.hostname.replace("-pooler.", ".") !== direct.hostname || app.pathname !== direct.pathname) {
    throw new Error("Mismatched targets");
  }
  await inspect("DIRECT_URL");

  // The Prisma CLI normally prints its target. Keep its raw output private.
  const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const args = command === "deploy" ? ["migrate", "deploy"] : ["studio", "--port", "5555", "--browser", "none"];
  if (command === "studio") console.log("Starting Prisma Studio on local port 5555. Press Ctrl+C to stop.");
  const result = spawnSync(process.execPath, [prisma, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  if (result.status !== 0) {
    const code = result.stderr?.match(/\bP\d{4}\b/)?.[0] ?? "CLI_FAILED";
    console.error(`Prisma command failed (${code}). No raw database output was printed.`);
    process.exitCode = 1;
  } else if (command === "deploy") {
    console.log("Prisma migrations are up to date.");
  }
}

main().catch((error) => {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  const safeCode = /^(ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|28P01|3D000|ERR_TLS_CERT_ALTNAME_INVALID)$/.test(code);
  console.error("Database preflight failed. Check connection settings, network and migration history.",
    safeCode ? code : "");
  process.exitCode = 1;
});
