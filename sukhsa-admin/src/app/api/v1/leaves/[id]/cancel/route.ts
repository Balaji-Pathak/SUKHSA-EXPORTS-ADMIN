import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { cancelLeave, decisionInput, leaveView } from "@/lib/services/leaves";

/** POST /api/v1/leaves/:id/cancel  -> cancel a leave; its days go back to the balance. Who may: see cancelLeave. */
export const POST = withAuth<{ id: string }>(STAFF_READ_ROLES, async (req, { params }, actor) => leaveView(await cancelLeave(params.id, parse(decisionInput, await readJson(req)).note, actor)));
