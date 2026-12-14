import { dueState } from "./fields";

/**
 * Where an order stands, from its earliest product not yet delivered (shared by the Orders header cards,
 * the Order summary groups and the CEO overview, so they always agree).
 */
export type OrderGroup = "overdue" | "soon" | "upcoming" | "delivered";

type StatOrder = { nextDelivery: string | null; items: { quantity: number; delivered: boolean }[] };

export function orderGroupOf(o: Pick<StatOrder, "nextDelivery">, today: string): OrderGroup {
  if (!o.nextDelivery) return "delivered";
  const s = dueState(o.nextDelivery, today);
  return s === "overdue" ? "overdue" : s === "due_today" || s === "due_soon" ? "soon" : "upcoming";
}

/** Pieces not yet delivered in these orders. */
export const pendingPcs = (list: StatOrder[]) => list.reduce((s, o) => s + o.items.reduce((t, i) => t + (i.delivered ? 0 : i.quantity), 0), 0);

export type OrderStats = Record<OrderGroup, { orders: number; pcs: number }>;

/** Orders and pieces still to deliver in each group (delivered: all pieces of fully delivered orders). */
export function orderStats(orders: StatOrder[], today: string): OrderStats {
  const out: OrderStats = { overdue: { orders: 0, pcs: 0 }, soon: { orders: 0, pcs: 0 }, upcoming: { orders: 0, pcs: 0 }, delivered: { orders: 0, pcs: 0 } };
  for (const o of orders) {
    const g = orderGroupOf(o, today);
    out[g].orders++;
    out[g].pcs += g === "delivered" ? o.items.reduce((t, i) => t + i.quantity, 0) : pendingPcs([o]);
  }
  return out;
}

/** "16JT 8MM H - 30MM", or for a product typed in by hand: "16JT 8MM H". */
export const productName = (i: { productName?: string | null; modelCode?: string | null; size: string; plate: string; variant?: string | null }) =>
  i.productName || i.modelCode || [i.size, i.plate.replace(/\s+/g, ""), i.variant].filter(Boolean).join(" ");
