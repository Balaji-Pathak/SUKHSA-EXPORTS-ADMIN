import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteWorkOption } from "@/lib/services/work-options";

type P = { id: string };

/** DELETE /api/v1/work-options/:id  -> remove an added department, operation or part (only while unused) */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (_req, { params }, actor) => deleteWorkOption(params.id, actor));
