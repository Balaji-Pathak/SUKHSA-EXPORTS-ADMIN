import "server-only";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type DashboardLayoutDoc } from "@/lib/schema";
import type { Actor } from "@/lib/api/errors";
import { BLOCK_IDS, defaultLayout, mergeLayout, sameLayout, type LayoutItem } from "@/lib/dashboard";
import type { AppRole } from "@/lib/access";

/** The Supervisor never gets pay blocks, whatever is sent. */
const seesPay = (role: AppRole) => role !== "supervisor";

/** Each person's own overview layout. Only their own: nobody can see or change someone else's. */
let indexed = false;
async function col() {
  const c = (await getDb()).collection<DashboardLayoutDoc>(COLLECTIONS.dashboardLayouts);
  if (!indexed) {
    await c.createIndex({ userId: 1, board: 1 }, { unique: true });
    indexed = true;
  }
  return c;
}

export const layoutInput = z.object({
  items: z
    .array(z.object({ id: z.enum(BLOCK_IDS, { error: "Unknown block" }), size: z.enum(["s", "m", "l"]), hidden: z.boolean() }))
    .min(1)
    .max(BLOCK_IDS.length)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length, "A block is listed twice"),
});

export async function getLayout(userId: string, role: AppRole): Promise<{ items: LayoutItem[]; custom: boolean }> {
  const doc = await (await col()).findOne({ userId, board: "overview" });
  return { items: mergeLayout(doc?.items, seesPay(role)), custom: !!doc };
}

export async function saveLayout(input: z.infer<typeof layoutInput>, actor: Actor) {
  const pay = seesPay(actor.role);
  const items = mergeLayout(input.items, pay);
  const c = await col();
  // Saving the default is the same as resetting: keep nothing, so later default changes reach this person too
  if (sameLayout(items, defaultLayout(pay))) {
    await c.deleteOne({ userId: actor.id, board: "overview" });
    return { items, custom: false };
  }
  await c.updateOne({ userId: actor.id, board: "overview" }, { $set: { items, updatedBy: actor.email, updatedAt: new Date() } }, { upsert: true });
  return { items, custom: true };
}

export async function resetLayout(actor: Actor) {
  await (await col()).deleteOne({ userId: actor.id, board: "overview" });
  return { items: mergeLayout(null, seesPay(actor.role)), custom: false };
}
