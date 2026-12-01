import "server-only";
import { MongoClient, type Db } from "mongodb";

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
      appName: "sukhsa-admin",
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

/** The central company database used by all admin / ERP APIs. */
export async function getDb(): Promise<Db> {
  const client = await getClient();
  return client.db(process.env.MONGODB_DB ?? "sukhsa_central");
}
