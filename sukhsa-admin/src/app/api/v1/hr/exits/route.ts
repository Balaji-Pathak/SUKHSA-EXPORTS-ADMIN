import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { createExit, exitInput, listExits } from "@/lib/services/hr";

/** GET -> exits.  POST { employeeId, type, noticeDate, noticeDays, lastDay, reason } -> record a resignation / termination. (CEO and Admin) */
export const GET = withAuth(ADMIN_ROLES, async () => listExits());
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => createExit(parse(exitInput, await readJson(req)), actor));
