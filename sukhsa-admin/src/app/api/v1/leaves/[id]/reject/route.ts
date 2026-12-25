import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { leaveView, rejectInput, rejectLeave } from "@/lib/services/leaves";

/** POST /api/v1/leaves/:id/reject  { note }  -> Admin / CEO reject a pending leave, with the reason. */
export const POST = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => leaveView(await rejectLeave(params.id, parse(rejectInput, await readJson(req)).note, actor)));
