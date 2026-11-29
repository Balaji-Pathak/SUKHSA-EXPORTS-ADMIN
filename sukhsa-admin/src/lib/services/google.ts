import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS } from "@/lib/schema";
import { ApiError } from "@/lib/api/errors";

/**
 * Connection to the COMPANY Google account, used to create and update Google Sheets.
 *
 * Permission asked for: "drive.file" — the app can only see and edit spreadsheets IT created.
 * It cannot read the rest of the company's Google Drive. The long-lived refresh token is stored
 * encrypted (AES-256-GCM, key derived from AUTH_SECRET) in settings._id = "google".
 */

export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/drive.file"];

interface GoogleDoc {
  _id: string;
  email: string;
  token: string; // encrypted refresh token
  scope: string;
  connectedAt: Date;
  connectedBy: string;
  problem?: string | null;
}

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new ApiError(500, "AUTH_SECRET is not set");
  return createHash("sha256").update(`${secret}|google-refresh-token`).digest();
}
function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}
function decrypt(blob: string) {
  const [iv, tag, data] = blob.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

const col = async () => (await getDb()).collection<GoogleDoc>(COLLECTIONS.settings);

export async function googleStatus() {
  const g = await (await col()).findOne({ _id: "google" });
  return g ? { connected: true, email: g.email, connectedAt: g.connectedAt, connectedBy: g.connectedBy, problem: g.problem ?? null } : { connected: false as const };
}

export async function saveConnection(refreshToken: string, email: string, scope: string, by: string) {
  await (await col()).updateOne(
    { _id: "google" },
    { $set: { email, token: encrypt(refreshToken), scope, connectedAt: new Date(), connectedBy: by, problem: null } },
    { upsert: true },
  );
  cached = null;
}

export async function disconnect() {
  const g = await (await col()).findOne({ _id: "google" });
  if (g) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(g.token))}`, { method: "POST" });
    } catch {
      /* revoking is best-effort */
    }
  }
  await (await col()).deleteOne({ _id: "google" });
  cached = null;
}

// ---------- access tokens ----------

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const g = await (await col()).findOne({ _id: "google" });
  if (!g) throw new ApiError(409, "Google Sheets is not connected. Connect the company Google account first.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      refresh_token: decrypt(g.token),
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    const problem =
      data.error === "invalid_grant"
        ? "Google access expired or was removed. Reconnect the company Google account (in Testing mode Google expires it after 7 days)."
        : `Google refused the connection (${data.error ?? res.status}).`;
    await (await col()).updateOne({ _id: "google" }, { $set: { problem } });
    throw new ApiError(409, problem);
  }
  if (g.problem) await (await col()).updateOne({ _id: "google" }, { $set: { problem: null } });
  cached = { token: data.access_token, until: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cached.token;
}

/** Call a Google API with the company account. Retries briefly on rate limits (429) and server hiccups. */
export async function gfetch<T = unknown>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { Authorization: `Bearer ${await accessToken()}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; status?: string } };
    if (!res.ok) {
      const msg = data?.error?.message ?? `Google API error ${res.status}`;
      if (res.status === 403 && /has not been used|is disabled/i.test(msg)) {
        throw new ApiError(409, "The Google Sheets API or Google Drive API is not enabled in the company Google Cloud project. Enable both, then try again.");
      }
      throw new ApiError(res.status === 404 ? 404 : 502, `Google: ${msg}`);
    }
    return data;
  }
}
