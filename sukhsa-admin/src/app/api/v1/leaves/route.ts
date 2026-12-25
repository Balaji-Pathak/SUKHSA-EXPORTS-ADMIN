import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { createLeave, leaveInput, leaveView } from "@/lib/services/leaves";

/** POST /api/v1/leaves  -> enter a leave (Supervisor / Admin / CEO). approve:true (Admin / CEO) saves it approved. */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => leaveView(await createLeave(parse(leaveInput, await readJson(req)), actor)));
