import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { updateVendor, vendorPatch } from "@/lib/services/purchase";

/** PATCH /api/v1/vendors/:id  -> edit a vendor; active:false takes them off the list */
export const PATCH = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => {
  await updateVendor(params.id, parse(vendorPatch, await readJson(req)), actor);
  return { ok: true };
});
