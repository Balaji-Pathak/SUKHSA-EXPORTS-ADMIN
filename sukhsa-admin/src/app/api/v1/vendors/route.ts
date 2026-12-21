import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { createVendor, listVendors, vendorInput, vendorView } from "@/lib/services/purchase";

/** GET /api/v1/vendors  -> active vendors.  POST -> add a vendor. */
export const GET = withAuth(PURCHASE_ROLES, async () => (await listVendors()).map(vendorView));
export const POST = withAuth(PURCHASE_ROLES, async (req, _ctx, actor) => {
  const v = await createVendor(parse(vendorInput, await readJson(req)), actor);
  return { id: String(v._id), code: v.code };
});
