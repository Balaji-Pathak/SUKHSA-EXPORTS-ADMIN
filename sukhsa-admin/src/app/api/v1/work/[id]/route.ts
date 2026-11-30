import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { deleteWork, updateWork, workPatch, workView } from "@/lib/services/work";

type P = { id: string };

/** PATCH /api/v1/work/:id  { task?, quantity?, date?, status?, remark? }  -> the supervisor who gave it, or Admin / CEO */
export const PATCH = withAuth<P>(STAFF_READ_ROLES, async (req, { params }, actor) => workView(await updateWork(params.id, parse(workPatch, await readJson(req)), actor)));

/** DELETE /api/v1/work/:id  -> the supervisor who gave it, or Admin / CEO */
export const DELETE = withAuth<P>(STAFF_READ_ROLES, async (_req, { params }, actor) => deleteWork(params.id, actor));
