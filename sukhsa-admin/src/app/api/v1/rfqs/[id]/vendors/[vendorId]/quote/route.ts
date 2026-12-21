import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { deleteQuote, quoteInput, saveQuote } from "@/lib/services/purchase";

/** PUT /api/v1/rfqs/:id/vendors/:vendorId/quote  -> enter / change the vendor's quote.  DELETE -> remove it. */
export const PUT = withAuth<{ id: string; vendorId: string }>(PURCHASE_ROLES, async (req, { params }, actor) => {
  await saveQuote(params.id, params.vendorId, parse(quoteInput, await readJson(req)), actor);
  return { ok: true };
});
export const DELETE = withAuth<{ id: string; vendorId: string }>(PURCHASE_ROLES, async (_req, { params }, actor) => deleteQuote(params.id, params.vendorId, actor));
