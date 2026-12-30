import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { closeExit, closeExitInput } from "@/lib/services/hr";

/** POST { note? } -> undo a Left exit entered by mistake (the employee is made active again). */
export const POST = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => closeExit(params.id, "undone", parse(closeExitInput, await readJson(req).catch(() => ({}))), actor));
