import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { cancelInput, cancelRfq } from "@/lib/services/purchase";

/** POST /api/v1/rfqs/:id/cancel  -> cancel an open RFQ (with a reason) */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => cancelRfq(params.id, parse(cancelInput, await readJson(req)), actor));
