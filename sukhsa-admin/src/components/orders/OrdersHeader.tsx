import type { ReactNode } from "react";
import Link from "next/link";
import { AlarmClock, CalendarCheck2, CalendarClock, CheckCircle2 } from "lucide-react";
import { orderFigures } from "@/lib/services/orders";
import { todayIST } from "@/lib/dates";
import { DUE_SOON_DAYS } from "@/lib/orders/fields";
import { orderStats, type OrderGroup, type OrderStats } from "@/lib/orders/order-stats";
import { PageHeader, StatCard } from "@/components/ui/ui";
import { OrdersTabs } from "./OrderUi";

const pcs = (n: number) => `${n.toLocaleString("en-IN")} pcs`;

/**
 * The top of every Orders tab (Orders, Order summary, Product models): title, the same four cards, then the tabs.
 * The cards stay put while the tabs change the list below. Each card opens Order summary filtered to it.
 * `stats` can be passed when the page already has every order (Order summary); otherwise they are read here.
 */
export async function OrdersHeader({
  active,
  subtitle,
  actions,
  stats,
  current,
}: {
  active: "orders" | "summary" | "models";
  subtitle: ReactNode;
  actions?: ReactNode;
  stats?: OrderStats;
  /** Order summary: the group being shown (its card is outlined) */
  current?: OrderGroup | null;
}) {
  const s = stats ?? orderStats(await orderFigures(), todayIST());
  const ring = (g: OrderGroup) => `block rounded-2xl transition hover:-translate-y-0.5 ${current === g ? "ring-2 ring-brand/60" : ""}`;
  return (
    <>
      <PageHeader title="Orders" subtitle={subtitle} actions={actions} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/orders/summary?view=overdue" className={ring("overdue")} aria-current={current === "overdue" ? "true" : undefined}>
          <StatCard icon={AlarmClock} label="Overdue" value={s.overdue.orders} hint={`${pcs(s.overdue.pcs)} pending`} tone={s.overdue.orders ? "red" : "ink"} />
        </Link>
        <Link href="/orders/summary?view=soon" className={ring("soon")} aria-current={current === "soon" ? "true" : undefined}>
          <StatCard icon={CalendarClock} label={`Due in ${DUE_SOON_DAYS} days`} value={s.soon.orders} hint={`${pcs(s.soon.pcs)} pending`} tone="accent" />
        </Link>
        <Link href="/orders/summary?view=upcoming" className={ring("upcoming")} aria-current={current === "upcoming" ? "true" : undefined}>
          <StatCard icon={CalendarCheck2} label="Upcoming" value={s.upcoming.orders} hint={`${pcs(s.upcoming.pcs)} pending`} />
        </Link>
        <Link href="/orders/summary?view=delivered" className={ring("delivered")} aria-current={current === "delivered" ? "true" : undefined}>
          <StatCard icon={CheckCircle2} label="Delivered" value={s.delivered.orders} hint={`${pcs(s.delivered.pcs)} delivered`} tone="ink" />
        </Link>
      </div>
      <OrdersTabs active={active} />
    </>
  );
}
