import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { approveLeave, decisionInput, leaveView } from "@/lib/services/leaves";

/** POST /api/v1/leaves/:id/approve  -> Admin / CEO approve a pending leave. */
export const POST = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => leaveView(await approveLeave(params.id, parse(decisionInput, await readJson(req)).note, actor)));
