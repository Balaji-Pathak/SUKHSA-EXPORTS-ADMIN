import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteWork, updateWork, workPatch, workView } from "@/lib/services/work";

type P = { id: string };

/** PATCH /api/v1/work/:id  -> Admin / CEO edit any allotted work */
export const PATCH = withAuth<P>(ADMIN_ROLES, async (req, { params }, actor) => workView(await updateWork(params.id, parse(workPatch, await readJson(req)), actor)));

/** DELETE /api/v1/work/:id  -> Admin / CEO delete */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (_req, { params }, actor) => deleteWork(params.id, actor));
