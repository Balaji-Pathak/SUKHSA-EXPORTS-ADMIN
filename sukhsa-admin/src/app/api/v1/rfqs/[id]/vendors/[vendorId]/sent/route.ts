import { withAuth } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { markSent } from "@/lib/services/purchase";

/** POST /api/v1/rfqs/:id/vendors/:vendorId/sent  -> the RFQ was shared with this vendor */
export const POST = withAuth<{ id: string; vendorId: string }>(PURCHASE_ROLES, async (_req, { params }, actor) => markSent(params.id, params.vendorId, actor));
