import "server-only";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS } from "@/lib/schema";
import type { Actor } from "@/lib/api/errors";
import { logChange } from "./audit";
import { MANAGED_ROLES, NO_CHANGES, PAGES, cleanAccess, hasPage, type ManagedRole, type PageAccess } from "@/lib/page-access";

/**
 * Page access chosen by the CEO (rules: src/lib/page-access.ts). Read on every page and API check, so it's kept
 * in memory for a few seconds; after the CEO saves, it applies here at once and everywhere within LIFE_MS.
 */
interface AccessDoc {
  _id: "page_access";
  off: PageAccess["off"];
  on: PageAccess["on"];
  updatedBy: string;
  updatedAt: Date;
}
const LIFE_MS = 15_000;
let cached: { at: number; value: PageAccess } | null = null;

const col = async () => (await getDb()).collection<AccessDoc>(COLLECTIONS.appSettings);

export async function getPageAccess(): Promise<PageAccess> {
  if (cached && Date.now() - cached.at < LIFE_MS) return cached.value;
  try {
    const d = await (await col()).findOne({ _id: "page_access" });
    const value = d ? cleanAccess({ off: d.off, on: d.on }) : NO_CHANGES;
    cached = { at: Date.now(), value };
    return value;
  } catch (e) {
    // If the database can't be read, keep the last known rules (or the defaults): never lock everyone out.
    console.error("[page-access] read failed:", e);
    return cached?.value ?? NO_CHANGES;
  }
}

const keys = z.array(z.string().max(40)).max(PAGES.length);
export const pageAccessInput = z.object({
  off: z.object({ admin: keys, supervisor: keys }),
  on: z.object({ admin: keys, supervisor: keys }),
});

const ROLE_NAME: Record<ManagedRole, string> = { admin: "Admin", supervisor: "Supervisor" };

export async function savePageAccess(input: z.infer<typeof pageAccessInput>, actor: Actor) {
  const before = await getPageAccess();
  const after = cleanAccess(input);
  const changes: Record<string, { from: string; to: string }> = {};
  for (const role of MANAGED_ROLES)
    for (const p of PAGES) {
      const a = hasPage(before, role, p), b = hasPage(after, role, p);
      if (a !== b) changes[`${ROLE_NAME[role]} · ${p.label}`] = { from: a ? "Can open" : "Hidden", to: b ? "Can open" : "Hidden" };
    }
  await (await col()).updateOne({ _id: "page_access" }, { $set: { ...after, updatedBy: actor.email, updatedAt: new Date() } }, { upsert: true });
  cached = { at: Date.now(), value: after };
  if (Object.keys(changes).length) await logChange(actor, { action: "settings.page_access", entity: "settings", entityId: "page_access", changes });
  return after;
}
