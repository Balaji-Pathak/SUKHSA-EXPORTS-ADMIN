import { withAuth } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { undoDispatch } from "@/lib/services/order-dispatch";
import { orderView } from "@/lib/services/orders";

/** DELETE /api/v1/orders/:id/dispatch/:dispatchId  -> undo a send: quantities go back to due, stock goes back up */
export const DELETE = withAuth<{ id: string; dispatchId: string }>(ORDER_ROLES, async (_req, { params }, actor) => orderView(await undoDispatch(params.id, params.dispatchId, null, actor)));
