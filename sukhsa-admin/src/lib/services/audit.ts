import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AuditEntry } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";

/** Activity log entries are removed automatically after this many days (MongoDB TTL index). */
export const AUDIT_RETENTION_DAYS = 90;

const IGNORE = new Set(["_id", "updatedAt", "createdAt", "source", "legacy"]);

/** Field-by-field differences between two versions of a record. */
export function diff(before: object | null | undefined, after: object | null | undefined) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (IGNORE.has(k)) continue;
    if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) out[k] = { from: b[k] ?? null, to: a[k] ?? null };
  }
  return out;
}

let indexed: Promise<unknown> | null = null;
/** The collection; its indexes (including the 90-day expiry) are created once per server start. */
async function col() {
  const c = (await getDb()).collection<AuditEntry>(COLLECTIONS.auditLog);
  indexed ??= Promise.all((INDEXES[COLLECTIONS.auditLog] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    indexed = null;
    console.error("[audit] index setup failed:", e);
  });
  await indexed;
  return c;
}

export async function logChange(
  actor: Actor,
  entry: Omit<AuditEntry, "_id" | "at" | "actor">,
): Promise<void> {
  await (await col()).insertOne({
    at: new Date(),
    actor: { id: actor.id, email: actor.email, role: actor.role },
    ...entry,
  });
}

export async function listAudit(filter: { entity?: AuditEntry["entity"]; entityId?: string; limit?: number }) {
  const q: Record<string, unknown> = {};
  if (filter.entity) q.entity = filter.entity;
  if (filter.entityId) q.entityId = filter.entityId;
  return (await col())
    .find(q)
    .sort({ at: -1 })
    .limit(Math.min(filter.limit ?? 50, 200))
    .toArray();
}

export const AUDIT_AREAS = ["employee", "attendance", "theka", "tea", "advance", "payroll", "work", "order", "model", "user", "guard"] as const;
export const PAGE_SIZE = 50;

/** One page of the activity log, newest first, with optional area / person filters. */
export async function pageAudit(f: { entity?: string; actor?: string; page?: number; size?: number }) {
  const q: Record<string, unknown> = {};
  if (f.entity && (AUDIT_AREAS as readonly string[]).includes(f.entity)) q.entity = f.entity;
  if (f.actor) q["actor.email"] = f.actor;
  const size = Math.min(Math.max(f.size ?? PAGE_SIZE, 10), 200);
  const c = await col();
  const want = Math.max(1, Math.floor(f.page ?? 1));
  const pageOf = (p: number) => c.find(q).sort({ at: -1, _id: -1 }).skip((p - 1) * size).limit(size).toArray();
  // Count, page and people side by side (one round trip); only a page past the end is fetched again.
  let [total, entries, actors] = await Promise.all([c.countDocuments(q), pageOf(want), c.distinct("actor.email")]);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(want, pages);
  if (page !== want) entries = await pageOf(page);
  return { entries, total, page, pages, size, actors: (actors as string[]).filter(Boolean).sort() };
}

export const deleteAuditInput = z.object({ ids: z.array(z.string()).min(1, "Choose entries to delete").max(500) });

/**
 * CEO only: permanently delete activity log entries. One short entry records that entries were
 * deleted (how many, by whom), so the log never silently loses history; it expires after 90 days too.
 */
export async function deleteAudit(ids: string[], actor: Actor) {
  if (actor.role !== "super_admin") throw new ApiError(403, "Only the CEO can delete activity log entries");
  const oids = ids.filter((i) => ObjectId.isValid(i)).map((i) => new ObjectId(i));
  if (!oids.length) throw new ApiError(400, "Choose entries to delete");
  const c = await col();
  const res = await c.deleteMany({ _id: { $in: oids } });
  if (res.deletedCount)
    await logChange(actor, { action: "audit.delete", entity: "user", entityId: actor.email, changes: { "entries deleted": { from: null, to: res.deletedCount } } });
  return { deleted: res.deletedCount };
}
