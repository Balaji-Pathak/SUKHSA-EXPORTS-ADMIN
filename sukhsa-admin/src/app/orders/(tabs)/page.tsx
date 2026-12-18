import Link from "next/link";
import type { Metadata } from "next";
import { Package, Search } from "lucide-react";
import { countWaitingApproval, listOrders } from "@/lib/services/orders";
import { todayIST } from "@/lib/dates";
import { Card, EmptyState, field } from "@/components/ui/ui";
import { OrderCard } from "@/components/orders/OrderUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Orders") };
export const dynamic = "force-dynamic";

/** All orders, newest first, one card each. Clicking an order opens its details. (Header, cards and tabs: ../(tabs)/layout.tsx) */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const sp = await searchParams;
  const status = sp.status === "done" ? "done" : sp.status === "due" ? "due" : sp.status === "partial" ? "partial" : sp.status === "approval" ? "approval" : sp.status === "all" ? undefined : "open";
  // "Open" tab: orders with nothing delivered yet (partly delivered ones have their own tab)
  const [orders, waiting] = await Promise.all([listOrders({ q: sp.q, status: status === "open" ? "untouched" : status }), countWaitingApproval()]);
  const today = todayIST();
  const href = (s: string) => `/orders?${new URLSearchParams(Object.entries({ q: sp.q, status: s }).filter(([, v]) => v) as [string, string][])}`;
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

  return (
    <div className="animate-rise space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form className="relative w-full max-w-sm" action="/orders">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Search order ID, name, address, email, brand, size" className={`${field.input} pl-9`} />
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-faint">{orders.length} order{orders.length === 1 ? "" : "s"}</span>
          <Link href={href("open")} className={chip(status === "open")}>Open</Link>
          <Link href={href("partial")} className={chip(status === "partial")}>Partially delivered</Link>
          <Link href={href("due")} className={chip(status === "due")}>Due</Link>
          <Link href={href("done")} className={chip(status === "done")}>Delivered</Link>
          <Link href={href("all")} className={chip(sp.status === "all")}>All</Link>
          {(waiting > 0 || status === "approval") && (
            <Link href={href("approval")} className={`${chip(status === "approval")} ${status === "approval" ? "" : "border-amber-500/50! text-amber-600!"}`}>
              Waiting for approval · {waiting}
            </Link>
          )}
        </div>
      </div>

      {orders.length === 0 ? (
        <Card>
          <EmptyState icon={Package} title={sp.q ? "No orders match the search" : status === "open" ? "No open orders" : status === "partial" ? "No partially delivered orders" : status === "approval" ? "No orders waiting for approval" : status === "due" ? "No due orders" : "No orders yet"}>
            {status === "approval" ? "Orders a Supervisor enters wait here until an Admin or the CEO approves them." : status === "partial" ? "An order shows here when some of its products are delivered and others are not yet." : status === "due" ? "An order shows here when part of it was sent and the rest is still to go." :"Send vendors the order form link (Copy vendor link), or enter an order with New order."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {orders.map((o) => <OrderCard key={o.orderNo} o={o} today={today} />)}
        </div>
      )}
    </div>
  );
}
