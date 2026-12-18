import Link from "next/link";
import { AlarmClock, BadgeCheck, CalendarCheck2, CalendarClock, CheckCheck, CheckCircle2, ChevronRight, Clock, Package } from "lucide-react";
import type { Order } from "@/lib/schema";
import { Badge } from "@/components/ui/ui";
import { daysBetween, ddmmyyyy, dueState } from "@/lib/orders/fields";
import { isDueOrder, isPartialOrder, itemLeft, itemSent, pendingPcs } from "@/lib/orders/order-stats";
import { orderView } from "@/lib/services/orders";
import { waitingApproval } from "@/lib/orders/approval";
import { MarkOrderDelivered, PreviewOrderPdf } from "./OrderActions";

/** Pieces still due on partly sent products (closed by "Mark fully delivered"). */
export const pendingDue = (o: Pick<Order, "items">) => o.items.reduce((s, i) => s + (itemSent(i) ? itemLeft(i) : 0), 0);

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


/** Order status from its products: the earliest pending delivery decides (or Delivered when all are). */
export function OrderStatus({ o, today }: { o: Order; today: string }) {
  const done = o.items.filter((i) => i.delivered).length;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {o.nextDelivery ? <DueBadge expected={o.nextDelivery} today={today} /> : <DueBadge expected={today} today={today} delivered />}
      {isPartialOrder(o) && <Badge tone="green"><CheckCheck className="size-3" /> Partially delivered{done > 0 ? ` · ${done} of ${o.items.length}` : ""}</Badge>}
      {isDueOrder(o) && <Badge tone="amber">{pendingPcs([o]).toLocaleString("en-IN")} still to send</Badge>}
      {waitingApproval(o) && <Badge tone="amber"><BadgeCheck className="size-3" /> Waiting for approval</Badge>}
    </span>
  );
}

/**
 * One order in a list: Order ID, address, email, order date, expected delivery and status.
 * The whole card opens the order's details page; the eye icon (top right) previews its PDF without leaving the list.
 * The icon sits on top of the card, not inside its link (a button inside a link is invalid HTML).
 */
export function OrderCard({ o, today }: { o: Order; today: string }) {
  const qty = o.items.reduce((s, i) => s + i.quantity, 0);
  const dates = o.items.map((i) => i.expectedDelivery).sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const overdue = !!o.nextDelivery && o.nextDelivery < today;
  return (
    <div className="relative transition hover:-translate-y-0.5">
    <Link
      href={`/orders/${o.orderNo}`}
      id={o.orderNo}
      className={`group block scroll-mt-24 rounded-2xl border bg-surface p-4 shadow-soft transition hover:border-brand/40 hover:shadow-md sm:p-5 ${overdue ? "border-red-500/40" : "border-line"}`}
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
          <div className="mt-1 truncate text-base font-bold text-ink">{o.address}</div>
          <div className="truncate text-xs text-ink-faint">{o.email || "No email given"}</div>
        </div>
        {/* room for the icons placed over the card */}
        <span aria-hidden className={`${o.nextDelivery ? "w-16" : "w-8"} h-8 shrink-0`} />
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
    <div className="absolute right-[52px] top-4 flex sm:right-14 sm:top-5">
      {o.nextDelivery && <MarkOrderDelivered orderId={String(o._id)} orderNo={o.orderNo} pending={o.items.filter((i) => !i.delivered).length} due={pendingDue(o)} compact />}
      <PreviewOrderPdf order={orderView(o)} compact />
    </div>
    </div>
  );
}
