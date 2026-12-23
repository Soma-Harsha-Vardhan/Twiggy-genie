import { loadMenu } from "../src/catalogue.js";
import { createDatabase } from "../src/db/client.js";
import { catalogueCounts, insertMenu } from "./catalogue.js";

async function seed() {
  const menu = loadMenu();
  const counts = catalogueCounts(menu);
  const db = createDatabase();
  try {
    const inserted = await db.$transaction((tx) => insertMenu(tx, menu), { timeout: 60_000 });
    console.log("Rows inserted", inserted);
    console.log("Verified against source", counts);
  } finally {
    await db.$disconnect();
  }
}

seed().catch(() => {
  console.error("Seed failed. Check connectivity, migrations, source data and existing IDs.");
  process.exitCode = 1;
});
