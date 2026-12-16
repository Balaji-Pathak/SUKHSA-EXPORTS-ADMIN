import { withAuth, parse, readJson } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { dispatchOrder, orderDispatchInput } from "@/lib/services/order-dispatch";

/** POST /api/v1/orders/:id/dispatch  { dispatch: { vehicleNo, driverMobile, … }, items: [{ itemId, qty }] }  -> send goods of an order */
export const POST = withAuth<{ id: string }>(ORDER_ROLES, async (req, { params }, actor) => dispatchOrder(params.id, parse(orderDispatchInput, await readJson(req)), actor));
