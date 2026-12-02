import "server-only";
import { MongoClient, type Db } from "mongodb";
import { COMPANY, assertCompanyDatabase } from "@/lib/company";

/**
 * One shared MongoClient for the whole Next.js server, created on first use.
 * Cached on globalThis so dev hot-reloads don't open a new connection pool on every edit.
 */
const globalForMongo = globalThis as unknown as { _mongoClient?: Promise<MongoClient> };

export function getClient(): Promise<MongoClient> {
  if (!globalForMongo._mongoClient) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      throw new Error("MONGODB_URI is not set. Copy .env.example to .env.local and fill it in.");
    }
    globalForMongo._mongoClient = new MongoClient(uri, {
      appName: `${COMPANY.id}-admin`, // shows which company's site a connection belongs to in Atlas
      // The busiest pages (CEO / Admin overview) send ~12 queries at once; with 10 connections the last ones
      // waited a whole extra round trip. 20 per server instance stays far below Atlas's 500-connection limit.
      maxPoolSize: 20,
      // If Atlas can't be reached (internet / DNS drop), fail in seconds instead of hanging a page for 30s+.
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
    })
      .connect()
      .catch((err) => {
        globalForMongo._mongoClient = undefined; // allow a retry on the next request
        throw err;
      });
  }
  return globalForMongo._mongoClient;
}

/** Settings every deployment needs; checked once, so a missing one is reported clearly instead of failing later. */
let checked = false;
function checkSettings(dbName: string) {
  if (checked) return;
  const missing = ["MONGODB_URI", "AUTH_SECRET", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing settings for ${COMPANY.name}: ${missing.join(", ")}`);
  assertCompanyDatabase(dbName);
  checked = true;
}

/** This company's central database, used by all admin / ERP APIs (e.g. sukhsa_central, sarvottam_central). */
export async function getDb(): Promise<Db> {
  const name = process.env.MONGODB_DB || `${COMPANY.id}_central`;
  checkSettings(name);
  const client = await getClient();
  return client.db(name);
}
