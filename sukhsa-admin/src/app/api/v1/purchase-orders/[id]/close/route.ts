import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { reasonInput, setPoClosed } from "@/lib/services/po-receipts";

/** POST /api/v1/purchase-orders/:id/close  -> close the PO (vendor won't send the rest) · DELETE -> reopen it */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => setPoClosed(params.id, true, parse(reasonInput, await readJson(req)), actor));
export const DELETE = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => setPoClosed(params.id, false, parse(reasonInput, await readJson(req).catch(() => ({}))), actor));
