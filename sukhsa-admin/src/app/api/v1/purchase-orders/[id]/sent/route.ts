import { withAuth } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { markPoSent } from "@/lib/services/purchase";

/** POST /api/v1/purchase-orders/:id/sent  -> the PO was shared with the vendor */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (_req, { params }, actor) => markPoSent(params.id, actor));
