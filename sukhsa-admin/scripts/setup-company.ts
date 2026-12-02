/**
 * Prepare a company's own database for its deployment (one-time, safe to re-run):
 *   1. creates the collections, validators and indexes (same as central:schema)
 *   2. adds every email in SUPER_ADMIN_EMAILS as an active Super Admin, if not already a user
 * Existing users are never changed or removed.
 *
 *   Sarvottam (PowerShell):
 *     $env:NEXT_PUBLIC_COMPANY_ID="sarvottam"; $env:MONGODB_DB="sarvottam_central"; $env:SUPER_ADMIN_EMAILS="ceo@gmail.com"; npm run company:setup
 *
 * MONGODB_URI comes from .env.local. The database name must belong to the company (sarvottam_…), or it stops.
 */
import { openCentral, requireEnv, scriptCompany } from "./lib/common";
import { COLLECTIONS, ensureSchema, type User } from "../src/lib/schema";

async function main() {
  const company = scriptCompany();
  const emails = requireEnv("SUPER_ADMIN_EMAILS")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const { client, db } = await openCentral();
  console.log(`Setting up ${company.name} in database "${db.databaseName}"…`);

  await ensureSchema(db);
  console.log("  collections, validators and indexes: ready");

  const users = db.collection<User>(COLLECTIONS.users);
  const now = new Date();
  for (const email of emails) {
    const res = await users.updateOne(
      { _id: `admin:${email}` },
      { $setOnInsert: { _id: `admin:${email}`, role: "super_admin", email, active: true, createdAt: now, updatedAt: now } },
      { upsert: true },
    );
    console.log(`  ${email}: ${res.upsertedCount ? "added as Super Admin" : "already a user (left as is)"}`);
  }

  console.log(`Done. Sign in at https://${company.domain} with ${emails.length === 1 ? "that Google account" : "those Google accounts"}.`);
  await client.close();
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
