import Link from "next/link";
import type { Metadata } from "next";
import { Package, Plus, Search } from "lucide-react";
import { listOrders } from "@/lib/services/orders";
import { todayIST } from "@/lib/dates";
import { Card, EmptyState, btn, field } from "@/components/ui/ui";
import { OrderCard } from "@/components/orders/OrderUi";
import { OrdersHeader } from "@/components/orders/OrdersHeader";
import { CopyFormLink } from "@/components/orders/OrderActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Orders") };
export const dynamic = "force-dynamic";

/** All orders, newest first, one card each. Clicking an order opens its details. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const sp = await searchParams;
  const status = sp.status === "done" ? "done" : sp.status === "all" ? undefined : "open";
  const orders = await listOrders({ q: sp.q, status });
  const today = todayIST();
  const href = (s: string) => `/orders?${new URLSearchParams(Object.entries({ q: sp.q, status: s }).filter(([, v]) => v) as [string, string][])}`;
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

  return (
    <div className="animate-rise space-y-5">
      <OrdersHeader
        active="orders"
        subtitle="Orders from the vendor order form and orders entered here. Click an order to see all its products."
        actions={
          <>
            <CopyFormLink />
            <Link href="/orders/new" className={btn.primary}><Plus className="size-4" /> New order</Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <form className="relative w-full max-w-sm" action="/orders">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Search order ID, name, address, email, brand, size" className={`${field.input} pl-9`} />
          {sp.status && <input type="hidden" name="status" value={sp.status} />}
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-faint">{orders.length} order{orders.length === 1 ? "" : "s"}</span>
          <Link href={href("open")} className={chip(status === "open")}>Open</Link>
          <Link href={href("done")} className={chip(status === "done")}>Delivered</Link>
          <Link href={href("all")} className={chip(sp.status === "all")}>All</Link>
        </div>
      </div>

      {orders.length === 0 ? (
        <Card>
          <EmptyState icon={Package} title={sp.q ? "No orders match the search" : status === "open" ? "No open orders" : "No orders yet"}>
            Send vendors the order form link (Copy vendor link), or enter an order with New order.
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
