import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { createRfq, rfqInput } from "@/lib/services/purchase";

/** POST /api/v1/rfqs  -> new Request for Quotation */
export const POST = withAuth(PURCHASE_ROLES, async (req, _ctx, actor) => {
  const r = await createRfq(parse(rfqInput, await readJson(req)), actor);
  return { id: String(r._id), rfqNo: r.rfqNo };
});
