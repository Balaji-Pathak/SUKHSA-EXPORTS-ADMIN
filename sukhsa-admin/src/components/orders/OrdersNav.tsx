"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { OrderGroup } from "@/lib/orders/order-stats";
import { STONE_ORDERS } from "@/lib/orders/stone";

/**
 * The parts of the Orders header that depend on which tab is open. The header itself lives in the tabs' shared
 * layout and is not re-rendered when the tab changes, so these read the address bar in the browser instead.
 */
type Tab = "orders" | "summary" | "models";

function useTab(): Tab {
  const path = usePathname();
  if (path.startsWith("/orders/summary")) return "summary";
  if (path.startsWith("/orders/models")) return "models";
  return "orders";
}

const SUBTITLE: Record<Tab, string> = {
  orders: "Orders from the vendor order form and orders entered here. Click an order to see all its products.",
  summary: "Orders by expected delivery date: what's late, what's due this week, what's next.",
  models: "Product models make ordering faster: pick a model, then only Quantity, Color, Brand and the date are left to fill in.",
};

export function TabSubtitle() {
  return <>{SUBTITLE[useTab()]}</>;
}

/** The buttons on the right of the header: each tab has its own (rendered on the server, picked here). */
export function TabActions(actions: Partial<Record<Tab, ReactNode>>) {
  const a = actions[useTab()];
  return a ? <>{a}</> : null;
}

/** A stat card link; outlined when Order summary is showing that group. */
export function GroupLink({ group, children }: { group: OrderGroup; children: ReactNode }) {
  const tab = useTab();
  const view = useSearchParams().get("view");
  const on = tab === "summary" && view === group;
  return (
    <Link href={`/orders/summary?view=${group}`} className={`block rounded-2xl transition hover:-translate-y-0.5 ${on ? "ring-2 ring-brand/60" : ""}`} aria-current={on ? "true" : undefined}>
      {children}
    </Link>
  );
}

/** The "Partially delivered" card: opens the order list with only part-done orders. */
export function PartialLink({ children }: { children: ReactNode }) {
  const tab = useTab();
  const on = useSearchParams().get("status") === "partial" && tab === "orders";
  return (
    <Link href="/orders?status=partial" className={`block rounded-2xl transition hover:-translate-y-0.5 ${on ? "ring-2 ring-brand/60" : ""}`} aria-current={on ? "true" : undefined}>
      {children}
    </Link>
  );
}

/** Orders | Order summary | Product models */
export function OrdersTabs() {
  const active = useTab();
  const tab = (on: boolean) =>
    `inline-flex items-center rounded-xl px-4 py-2 text-sm font-semibold transition ${on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`;
  const item = (key: Tab, href: string, label: string) => (
    <Link href={href} className={tab(active === key)} aria-current={active === key ? "page" : undefined}>{label}</Link>
  );
  return (
    <nav aria-label="Orders" className="inline-flex gap-1 rounded-2xl border border-line bg-surface p-1 shadow-sm">
      {item("orders", "/orders", "Orders")}
      {item("summary", "/orders/summary", "Order summary")}
      {!STONE_ORDERS && item("models", "/orders/models", "Product models")}
    </nav>
  );
}
