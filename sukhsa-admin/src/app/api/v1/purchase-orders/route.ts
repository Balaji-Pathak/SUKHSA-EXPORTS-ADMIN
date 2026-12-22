import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { createPo, poInput } from "@/lib/services/purchase";

/** POST /api/v1/purchase-orders  -> new Purchase Order for the vendor chosen on an RFQ */
export const POST = withAuth(PURCHASE_ROLES, async (req, _ctx, actor) => {
  const p = await createPo(parse(poInput, await readJson(req)), actor);
  return { id: String(p._id), poNo: p.poNo };
});
