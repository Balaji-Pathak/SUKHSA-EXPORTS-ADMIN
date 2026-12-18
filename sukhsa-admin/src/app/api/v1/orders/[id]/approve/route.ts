import { withAuth } from "@/lib/api/http";
import { approveOrder, orderView } from "@/lib/services/orders";

/** POST /api/v1/orders/:id/approve  -> Admin / CEO approve an order a Supervisor (or a vendor) entered */
export const POST = withAuth<{ id: string }>(["super_admin", "admin"], async (_req, { params }, actor) => orderView(await approveOrder(params.id, actor)));
