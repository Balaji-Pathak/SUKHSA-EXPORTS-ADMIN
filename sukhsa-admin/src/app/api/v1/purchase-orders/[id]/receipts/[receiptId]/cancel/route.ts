import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { cancelReceipt, reasonInput } from "@/lib/services/po-receipts";

/** POST /api/v1/purchase-orders/:id/receipts/:receiptId/cancel  -> cancel a wrong receipt (its stock entries are undone) */
export const POST = withAuth<{ id: string; receiptId: string }>(PURCHASE_ROLES, async (req, { params }, actor) => cancelReceipt(params.id, params.receiptId, parse(reasonInput, await readJson(req)), actor));
