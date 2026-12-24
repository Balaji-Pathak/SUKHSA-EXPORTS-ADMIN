import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { createDirectPo, createPo, directPoInput, poInput } from "@/lib/services/purchase";

/**
 * POST /api/v1/purchase-orders
 *   { rfqId, ... }     -> new Purchase Order for the vendor chosen on an RFQ
 *   { vendorId, ... }  -> a direct Purchase Order (no RFQ): items with the rates typed in
 */
export const POST = withAuth(PURCHASE_ROLES, async (req, _ctx, actor) => {
  const body = (await readJson(req)) as { rfqId?: unknown };
  const p = body?.rfqId ? await createPo(parse(poInput, body), actor) : await createDirectPo(parse(directPoInput, body), actor);
  return { id: String(p._id), poNo: p.poNo };
});
