import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { receiptInput, receivePo } from "@/lib/services/po-receipts";

/** POST /api/v1/purchase-orders/:id/receipts  -> receive goods on a PO (good qty into stock, rejected recorded) */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => receivePo(params.id, parse(receiptInput, await readJson(req)), actor));
