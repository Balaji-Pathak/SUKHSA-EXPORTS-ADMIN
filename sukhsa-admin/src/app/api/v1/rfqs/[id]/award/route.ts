import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { awardInput, awardRfq, undoAward } from "@/lib/services/purchase";

/** POST /api/v1/rfqs/:id/award  -> choose the vendor.  DELETE -> undo the choice. */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => {
  await awardRfq(params.id, parse(awardInput, await readJson(req)), actor);
  return { ok: true };
});
export const DELETE = withAuth<{ id: string }>(PURCHASE_ROLES, async (_req, { params }, actor) => undoAward(params.id, actor));
