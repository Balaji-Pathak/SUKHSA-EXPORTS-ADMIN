import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteOrder } from "@/lib/services/orders";

/** DELETE /api/v1/orders/:id  -> Admin / CEO remove an order (kept in the activity log) */
export const DELETE = withAuth<{ id: string }>(ADMIN_ROLES, async (_req, { params }, actor) => deleteOrder(params.id, actor));
