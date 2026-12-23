import { createDatabase } from "../src/db/client.js";
import { catalogueCounts, readCatalogue } from "./catalogue.js";

async function verify() {
  const db = createDatabase();
  try {
    await db.$queryRaw`SELECT 1`;
    const counts = catalogueCounts(await readCatalogue(db));
    console.log("Verified database catalogue", counts);
    console.log("All IDs are unique and all restaurant references are valid.");
  } finally {
    await db.$disconnect();
  }
}

verify().catch(() => {
  console.error("Database verification failed. Check connectivity, migrations and catalogue counts.");
  process.exitCode = 1;
});
