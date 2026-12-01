import Link from "next/link";
import { AlarmClock, CalendarCheck2, CalendarClock, CheckCircle2, ChevronRight, Clock, Package } from "lucide-react";
import type { Order } from "@/lib/schema";
import { Badge } from "@/components/ui/ui";
import { daysBetween, ddmmyyyy, dueState } from "@/lib/orders/fields";

/** Orders | Order summary */
export function OrdersTabs({ active }: { active: "orders" | "summary" }) {
  const tab = (on: boolean) =>
    `inline-flex items-center rounded-xl px-4 py-2 text-sm font-semibold transition ${on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`;
  return (
    <nav aria-label="Orders" className="inline-flex gap-1 rounded-2xl border border-line bg-surface p-1 shadow-sm">
      <Link href="/orders" className={tab(active === "orders")} aria-current={active === "orders" ? "page" : undefined}>Orders</Link>
      <Link href="/orders/summary" className={tab(active === "summary")} aria-current={active === "summary" ? "page" : undefined}>Order summary</Link>
    </nav>
  );
}

/** Overdue by N days / Due today / Due in N days / In N days / Delivered */
export function DueBadge({ expected, today, delivered = false }: { expected: string; today: string; delivered?: boolean }) {
  const s = dueState(expected, today, delivered);
  const d = daysBetween(today, expected);
  if (s === "delivered") return <Badge tone="green"><CheckCircle2 className="size-3" /> Delivered</Badge>;
  if (s === "overdue") return <Badge tone="red"><AlarmClock className="size-3" /> Overdue · {-d} day{d === -1 ? "" : "s"}</Badge>;
  if (s === "due_today") return <Badge tone="amber"><Clock className="size-3" /> Due today</Badge>;
  if (s === "due_soon") return <Badge tone="amber"><CalendarClock className="size-3" /> Due in {d} day{d === 1 ? "" : "s"}</Badge>;
  return <Badge tone="blue"><CalendarCheck2 className="size-3" /> In {d} days</Badge>;
}

export const fmtDate = ddmmyyyy;
const IST = "Asia/Kolkata";
export const fmtDay = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" });

/** The vendor's name, or their email for orders sent before the name was asked. */
export const vendorOf = (o: Pick<Order, "vendorName" | "email">) => o.vendorName?.trim() || o.email;

/** Order status from its products: the earliest pending delivery decides (or Delivered when all are). */
export function OrderStatus({ o, today }: { o: Order; today: string }) {
  const done = o.items.filter((i) => i.delivered).length;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {o.nextDelivery ? <DueBadge expected={o.nextDelivery} today={today} /> : <DueBadge expected={today} today={today} delivered />}
      {done > 0 && o.nextDelivery && <Badge tone="green">{done} of {o.items.length} delivered</Badge>}
    </span>
  );
}

/**
 * One order in a list: Order ID, vendor, order date, expected delivery and status.
 * The whole card opens the order's details page.
 */
export function OrderCard({ o, today }: { o: Order; today: string }) {
  const qty = o.items.reduce((s, i) => s + i.quantity, 0);
  const dates = o.items.map((i) => i.expectedDelivery).sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const overdue = !!o.nextDelivery && o.nextDelivery < today;
  return (
    <Link
      href={`/orders/${o.orderNo}`}
      id={o.orderNo}
      className={`group block scroll-mt-24 rounded-2xl border bg-surface p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md sm:p-5 ${overdue ? "border-red-500/40" : "border-line"}`}
    >
      <div className="flex items-start gap-4">
        <span className={`hidden size-11 shrink-0 place-items-center rounded-xl sm:grid ${overdue ? "bg-red-500/10 text-red-600" : "bg-brand-soft text-brand"}`}>
          <Package className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs font-bold tracking-wide text-ink-faint">{o.orderNo}</span>
            <OrderStatus o={o} today={today} />
          </div>
          <div className="mt-1 truncate text-base font-bold text-ink">{vendorOf(o)}</div>
          <div className="truncate text-xs text-ink-faint">{o.address}{o.vendorName ? ` · ${o.email}` : ""}</div>
        </div>
        <ChevronRight className="mt-1 size-5 shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Order date</dt>
          <dd className="mt-0.5 font-medium text-ink">{fmtDay(o.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Expected delivery</dt>
          <dd className={`mt-0.5 font-medium ${overdue ? "text-red-600" : "text-ink"}`}>
            {o.nextDelivery ? fmtDate(o.nextDelivery) : fmtDate(last)}
            {first !== last && <span className="block text-xs font-normal text-ink-faint">{fmtDate(first)} – {fmtDate(last)}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Products</dt>
          <dd className="mt-0.5 font-medium text-ink">{o.items.length}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Total quantity</dt>
          <dd className="mt-0.5 font-medium text-ink">{qty.toLocaleString("en-IN")} pcs</dd>
        </div>
      </dl>
    </Link>
  );
}
