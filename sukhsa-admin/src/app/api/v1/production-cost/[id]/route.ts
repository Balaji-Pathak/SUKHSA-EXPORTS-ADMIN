import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { costInput, costView, deleteCost, getCost, updateCost } from "@/lib/services/production-cost";
import { refreshProductionSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** PUT /api/v1/production-cost/:id  (same body as POST) */
export const PUT = withAuth<{ id: string }>(STAFF_READ_ROLES, async (req, { params }, actor) => {
  const before = await getCost(params.id);
  const saved = await updateCost(params.id, parse(costInput, await readJson(req)), actor);
  refreshProductionSheetLater([before.month, saved.month], actor);
  return costView(saved);
});

/** DELETE /api/v1/production-cost/:id */
export const DELETE = withAuth<{ id: string }>(STAFF_READ_ROLES, async (_req, { params }, actor) => {
  const before = await getCost(params.id);
  const res = await deleteCost(params.id, actor);
  refreshProductionSheetLater([before.month], actor);
  return res;
});
