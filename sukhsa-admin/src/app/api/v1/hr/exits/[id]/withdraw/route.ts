import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { closeExit, closeExitInput } from "@/lib/services/hr";

/** POST { note? } -> withdraw an exit that is serving notice (the employee stays). */
export const POST = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => closeExit(params.id, "withdrawn", parse(closeExitInput, await readJson(req).catch(() => ({}))), actor));
