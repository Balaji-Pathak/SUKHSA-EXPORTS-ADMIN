import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { rfqInput, updateRfq } from "@/lib/services/purchase";

/** PUT /api/v1/rfqs/:id  -> edit an open RFQ */
export const PUT = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => {
  const r = await updateRfq(params.id, parse(rfqInput, await readJson(req)), actor);
  return { rfqNo: r.rfqNo };
});
