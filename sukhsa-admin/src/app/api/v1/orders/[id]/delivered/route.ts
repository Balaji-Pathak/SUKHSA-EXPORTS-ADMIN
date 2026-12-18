import { withAuth } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { orderView, setOrderDelivered } from "@/lib/services/orders";

/** POST /api/v1/orders/:id/delivered  -> mark every product of the order delivered (closes any dues) */
export const POST = withAuth<{ id: string }>(ORDER_ROLES, async (_req, { params }, actor) => orderView(await setOrderDelivered(params.id, actor)));
