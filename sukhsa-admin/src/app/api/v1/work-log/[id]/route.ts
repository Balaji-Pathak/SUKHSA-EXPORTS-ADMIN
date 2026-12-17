import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteWork, getWork, updateWork, workInput, workView } from "@/lib/services/work-log";
import { refreshWorkLogSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** PUT /api/v1/work-log/:id  (same body as POST) */
export const PUT = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => {
  const before = await getWork(params.id);
  const saved = await updateWork(params.id, parse(workInput, await readJson(req)), actor);
  refreshWorkLogSheetLater([before.month, saved.month], actor);
  return workView(saved);
});

/** DELETE /api/v1/work-log/:id */
export const DELETE = withAuth<{ id: string }>(ADMIN_ROLES, async (_req, { params }, actor) => {
  const before = await getWork(params.id);
  const res = await deleteWork(params.id, actor);
  refreshWorkLogSheetLater([before.month], actor);
  return res;
});
