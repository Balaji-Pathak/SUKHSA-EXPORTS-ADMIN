import Link from "next/link";
import type { Metadata } from "next";
import { AlarmClock, CalendarCheck2, CalendarClock, CheckCircle2, ClipboardList } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { listOrders } from "@/lib/services/orders";
import { todayIST } from "@/lib/dates";
import { DUE_SOON_DAYS, dueState } from "@/lib/orders/fields";
import type { Order } from "@/lib/schema";
import { Card, EmptyState, PageHeader, StatCard } from "@/components/ui/ui";
import { OrderCard, OrdersTabs } from "@/components/orders/OrderUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Order summary") };
export const dynamic = "force-dynamic";

type Group = "overdue" | "soon" | "upcoming" | "delivered";
/** An order's place in the plan: from its earliest product not yet delivered. */
function groupOf(o: Order, today: string): Group {
  if (!o.nextDelivery) return "delivered";
  const s = dueState(o.nextDelivery, today);
  return s === "overdue" ? "overdue" : s === "due_today" || s === "due_soon" ? "soon" : "upcoming";
}

const GROUPS: { key: Group; title: string; icon: LucideIcon; empty: string }[] = [
  { key: "overdue", title: "Overdue", icon: AlarmClock, empty: "No order is late." },
  { key: "soon", title: `Due within ${DUE_SOON_DAYS} days`, icon: CalendarClock, empty: "Nothing due this week." },
  { key: "upcoming", title: "Upcoming", icon: CalendarCheck2, empty: "Nothing planned further ahead." },
  { key: "delivered", title: "Delivered", icon: CheckCircle2, empty: "No delivered orders yet." },
];

/**
 * Orders in delivery order: overdue first, then due within a week, then upcoming (each sorted by the
 * earliest expected delivery date). Delivered orders are last, most recent first.
 */
export default async function OrderSummaryPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const view = GROUPS.some((g) => g.key === sp.view) ? (sp.view as Group) : null;
  const today = todayIST();
  const orders = await listOrders();
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g.key, [] as Order[]])) as Record<Group, Order[]>;
  for (const o of orders) byGroup[groupOf(o, today)].push(o);
  for (const k of ["overdue", "soon", "upcoming"] as const) byGroup[k].sort((a, b) => a.nextDelivery!.localeCompare(b.nextDelivery!));
  const pcs = (list: Order[]) => list.reduce((s, o) => s + o.items.filter((i) => !i.delivered).reduce((t, i) => t + i.quantity, 0), 0);
  const shown = view ? GROUPS.filter((g) => g.key === view) : GROUPS.filter((g) => g.key !== "delivered");
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

  return (
    <div className="animate-rise space-y-5">
      <PageHeader title="Orders" subtitle="Orders by expected delivery date: what's late, what's due this week, what's next." />
      <OrdersTabs active="summary" />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/orders/summary?view=overdue"><StatCard icon={AlarmClock} label="Overdue" value={byGroup.overdue.length} hint={`${pcs(byGroup.overdue)} pcs pending`} tone={byGroup.overdue.length ? "red" : "ink"} /></Link>
        <Link href="/orders/summary?view=soon"><StatCard icon={CalendarClock} label={`Due in ${DUE_SOON_DAYS} days`} value={byGroup.soon.length} hint={`${pcs(byGroup.soon)} pcs pending`} tone="accent" /></Link>
        <Link href="/orders/summary?view=upcoming"><StatCard icon={CalendarCheck2} label="Upcoming" value={byGroup.upcoming.length} hint={`${pcs(byGroup.upcoming)} pcs pending`} /></Link>
        <Link href="/orders/summary?view=delivered"><StatCard icon={CheckCircle2} label="Delivered" value={byGroup.delivered.length} tone="ink" /></Link>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link href="/orders/summary" className={chip(!view)}>All open</Link>
        {GROUPS.map((g) => <Link key={g.key} href={`/orders/summary?view=${g.key}`} className={chip(view === g.key)}>{g.title}</Link>)}
      </div>

      {orders.length === 0 ? (
        <Card><EmptyState icon={ClipboardList} title="No orders yet">Orders from the vendor form appear here, sorted by delivery date.</EmptyState></Card>
      ) : (
        shown.map((g) => (
          <section key={g.key} className="space-y-3">
            <h2 className={`flex items-center gap-2 text-sm font-bold ${g.key === "overdue" && byGroup.overdue.length ? "text-red-600" : "text-ink"}`}>
              <g.icon className="size-4" /> {g.title} <span className="font-normal text-ink-faint">· {byGroup[g.key].length}</span>
            </h2>
            {byGroup[g.key].length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line px-5 py-4 text-sm text-ink-faint">{g.empty}</p>
            ) : (
              <div className="grid gap-3 xl:grid-cols-2">
                {byGroup[g.key].map((o) => <OrderCard key={o.orderNo} o={o} today={today} />)}
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
}
