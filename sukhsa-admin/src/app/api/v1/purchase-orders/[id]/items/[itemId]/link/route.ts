import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { linkInput, linkPoItem } from "@/lib/services/po-receipts";

/** POST /api/v1/purchase-orders/:id/items/:itemId/link  -> link a typed PO line to an Inventory product (existing, or created now) */
export const POST = withAuth<{ id: string; itemId: string }>(PURCHASE_ROLES, async (req, { params }, actor) => ({ product: await linkPoItem(params.id, params.itemId, parse(linkInput, await readJson(req)), actor) }));
