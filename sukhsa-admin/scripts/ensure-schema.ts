/** Create/update collections, validators and indexes in the central DB. Safe to re-run.  npm run central:schema */
import { openCentral } from "./lib/common";
import { ensureSchema } from "../src/lib/schema";

async function main() {
  const { client, db } = await openCentral();
  await ensureSchema(db);
  console.log(`Schema, validators and indexes are up to date in "${db.databaseName}".`);
  await client.close();
}
main().catch((err) => {
  console.error("Schema update failed:", err);
  process.exit(1);
});
