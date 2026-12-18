import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { deleteIssue, returnInput, returnTool } from "@/lib/services/tools";

/** POST /api/v1/tools/issues/:id  -> take the tool back (date, condition).  DELETE -> remove a wrong, still-open issue */
export const POST = withAuth<{ id: string }>(INVENTORY_ROLES, async (req, { params }, actor) => {
  await returnTool(params.id, parse(returnInput, await readJson(req)), actor);
  return { ok: true };
});
export const DELETE = withAuth<{ id: string }>(INVENTORY_ROLES, async (_req, { params }, actor) => deleteIssue(params.id, actor));
