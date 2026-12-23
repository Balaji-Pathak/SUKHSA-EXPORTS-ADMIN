import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { createOrder, listOrders, orderInput, orderView } from "@/lib/services/orders";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";

/** GET /api/v1/orders?q=&status=open|due|done  (CEO, Admin, Supervisor) */
export const GET = withAuth(ORDER_ROLES, async (req) => {
  const p = searchParams(req);
  const orders = await listOrders({ q: p.q, status: p.status === "open" || p.status === "due" || p.status === "done" ? p.status : undefined });
  return { orders: orders.map(orderView) };
});

/** POST /api/v1/orders  { address, email, items: [...] }  -> staff enter an order in the panel */
export const POST = withAuth(ORDER_ROLES, async (req, _ctx, actor) => {
  await loadOrderOptions(); // choices added in Product Master
  return orderView(await createOrder(parse(orderInput, await readJson(req)), actor));
});
