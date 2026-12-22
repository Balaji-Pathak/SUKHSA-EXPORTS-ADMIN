import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { cancelInput, cancelPo } from "@/lib/services/purchase";

/** POST /api/v1/purchase-orders/:id/cancel  -> cancel a PO (with a reason) */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => cancelPo(params.id, parse(cancelInput, await readJson(req)), actor));
