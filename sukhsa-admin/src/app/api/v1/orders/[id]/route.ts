import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES, ORDER_ROLES } from "@/lib/access";
import { deleteOrder, orderInput, orderItemIds, orderView, updateOrder } from "@/lib/services/orders";
import { loadOrderOptions } from "@/lib/services/order-options";

/** PUT /api/v1/orders/:id  { address, email, items: [{ id?, ...product }] }  -> CEO, Admin, Supervisor edit an order */
export const PUT = withAuth<{ id: string }>(ORDER_ROLES, async (req, { params }, actor) => {
  const body = await readJson(req);
  await loadOrderOptions(); // choices added in Product Master
  const input = parse(orderInput, body);
  const ids = parse(orderItemIds, body).items.map((i) => i.id ?? null);
  return orderView(await updateOrder(params.id, input, ids, actor));
});

/** DELETE /api/v1/orders/:id  -> Admin / CEO remove an order (kept in the activity log) */
export const DELETE = withAuth<{ id: string }>(ADMIN_ROLES, async (_req, { params }, actor) => deleteOrder(params.id, actor));
