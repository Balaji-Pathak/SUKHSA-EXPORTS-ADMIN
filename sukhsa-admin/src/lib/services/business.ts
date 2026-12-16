import "server-only";
import { currentMonthIST, monthLabel, shiftDate, todayIST } from "@/lib/dates";
import { itemClosed, itemLeft, orderStats, pendingPcs, productName } from "@/lib/orders/order-stats";
import { progressOf } from "@/lib/work-progress";
import { orderFigures } from "./orders";
import { listModels } from "./product-models";
import { listWork } from "./work";
import { criticalStock } from "./inventory";
import { thekaMonthSummary } from "./theka";

/** Days counted for "most ordered products". */
export const PRODUCT_DAYS = 30;

/**
 * The business side of the overview (orders, products, production), next to the HR and payroll figures.
 * Read-only; everything comes from data already saved (orders, product models, work allotment, Theka entries).
 */
export async function businessOverview() {
  const today = todayIST();
  const month = currentMonthIST();
  const since = shiftDate(today, -(PRODUCT_DAYS - 1));
  const [orders, models, work, earlierOpen, theka, critical] = await Promise.all([
    orderFigures(),
    listModels(),
    listWork({ date: today, limit: 5000 }),
    listWork({ to: shiftDate(today, -1), status: "planned", limit: 5000 }),
    thekaMonthSummary(month),
    criticalStock(),
  ]);

  // ---- Orders
  const open = orders.filter((o) => o.nextDelivery);
  const monthOf = (d: Date) => todayIST(d).slice(0, 7);
  const deliveredThisMonth = orders.flatMap((o) => o.items).filter((i) => i.delivered && i.deliveredAt && monthOf(i.deliveredAt) === month);
  const receivedThisMonth = orders.filter((o) => monthOf(o.createdAt) === month);
  const nextDeliveries = open
    .flatMap((o) => o.items.filter((i) => !i.delivered).map((i) => ({ orderNo: o.orderNo, address: o.address, product: productName(i), quantity: itemLeft(i), expectedDelivery: i.expectedDelivery })))
    .sort((a, b) => a.expectedDelivery.localeCompare(b.expectedDelivery) || a.orderNo.localeCompare(b.orderNo))
    .slice(0, 6);

  // ---- Products ordered in the last PRODUCT_DAYS days (by pieces)
  const recentItems = orders.filter((o) => todayIST(o.createdAt) >= since).flatMap((o) => o.items);
  const sumBy = (key: (i: (typeof recentItems)[number]) => string) => {
    const m = new Map<string, number>();
    for (const i of recentItems) m.set(key(i), (m.get(key(i)) ?? 0) + i.quantity);
    return [...m.entries()].map(([name, pcs]) => ({ name, pcs })).sort((a, b) => b.pcs - a.pcs);
  };
  const modelsBySize = new Map<string, number>();
  for (const m of models) modelsBySize.set(m.size, (modelsBySize.get(m.size) ?? 0) + 1);

  // ---- Production today (work allotment) and Theka this month
  const counts = { not_started: 0, partial: 0, done: 0 };
  let allotted = 0;
  let finished = 0;
  for (const t of work) {
    const p = progressOf(t);
    counts[p]++;
    if (t.totalPieces) {
      allotted += t.totalPieces;
      finished += p === "done" ? t.totalPieces : Math.min(t.completedPieces ?? 0, t.totalPieces);
    }
  }

  return {
    today,
    month,
    monthLabel: monthLabel(month),
    orders: {
      stats: orderStats(orders, today),
      open: open.length,
      openPcs: pendingPcs(open),
      deliveredThisMonth: { products: deliveredThisMonth.length, pcs: deliveredThisMonth.reduce((s, i) => s + i.quantity - itemClosed(i), 0) },
      receivedThisMonth: { orders: receivedThisMonth.length, pcs: receivedThisMonth.reduce((s, o) => s + o.items.reduce((t, i) => t + i.quantity, 0), 0) },
      nextDeliveries,
    },
    criticalStock: critical,
    products: {
      days: PRODUCT_DAYS,
      orderedPcs: recentItems.reduce((s, i) => s + i.quantity, 0),
      topProducts: sumBy(productName).slice(0, 5),
      bySize: sumBy((i) => i.size),
      models: models.length,
      modelsBySize: [...modelsBySize.entries()].map(([size, n]) => ({ size, n })),
    },
    production: {
      employees: new Set(work.map((t) => t.employeeId)).size,
      works: work.length,
      ...counts,
      allotted,
      finished,
      earlierOpen: earlierOpen.length,
      theka,
    },
  };
}
export type BusinessOverview = Awaited<ReturnType<typeof businessOverview>>;
