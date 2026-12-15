import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { costInput, costView, deleteCost, updateCost } from "@/lib/services/production-cost";

export const dynamic = "force-dynamic";

/** PUT /api/v1/production-cost/:id  (same body as POST) */
export const PUT = withAuth<{ id: string }>(STAFF_READ_ROLES, async (req, { params }, actor) => costView(await updateCost(params.id, parse(costInput, await readJson(req)), actor)));

/** DELETE /api/v1/production-cost/:id */
export const DELETE = withAuth<{ id: string }>(STAFF_READ_ROLES, async (_req, { params }, actor) => deleteCost(params.id, actor));
