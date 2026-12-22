import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, FileCheck2, IndianRupee, Search, Send } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { Badge, Card, EmptyState, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { PO_TABS, listPos, poCounts, type PoTab } from "@/lib/services/purchase";
import { dateLabel, money } from "@/lib/purchase/rfq";
import { PO_STATUS_LABEL } from "@/lib/purchase/po";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Purchase Orders") };
export const dynamic = "force-dynamic";

const TAB_LABEL: Record<PoTab, string> = { issued: "Issued", cancelled: "Cancelled", all: "All" };

/** Purchase › Purchase Orders: every PO with its vendor, items, total and whether it was sent. */
export default async function PoListPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireRole(PURCHASE_ROLES);
  const sp = await searchParams;
  const tab: PoTab = (PO_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as PoTab) : "issued";
  const q = sp.q?.trim() ?? "";
  const [list, c] = await Promise.all([listPos({ tab, q }), poCounts()]);
  const href = (t: PoTab) => `/purchase/orders?${new URLSearchParams(Object.entries({ tab: t === "issued" ? "" : t, q }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Purchase Orders"
        subtitle="Made from an RFQ once a vendor is chosen. Open an RFQ with a chosen vendor and use “Create purchase order”."
        actions={
          <Link href="/purchase/rfq?tab=awarded" className={btn.primary}>
            <FileCheck2 className="size-4" /> RFQs with a vendor chosen
          </Link>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard icon={FileCheck2} label="Issued POs" value={c.issued} hint="not cancelled" />
        <StatCard icon={CalendarDays} label="POs this month" value={c.monthCount} hint="by PO date" tone="ink" />
        <StatCard icon={IndianRupee} label="Ordered this month" value={money(Math.round(c.monthValue))} hint="with GST and freight" tone="accent" />
        <StatCard icon={Send} label="Not sent yet" value={c.notSent} hint="share them with the vendor" tone={c.notSent ? "red" : "ink"} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <nav aria-label="Purchase orders" className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1">
            {PO_TABS.map((t) => (
              <Link key={t} href={href(t)} aria-current={tab === t ? "page" : undefined} className={`rounded-xl px-3 py-1.5 text-sm font-semibold transition ${tab === t ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}>
                {TAB_LABEL[t]}
              </Link>
            ))}
          </nav>
          <form action="/purchase/orders" className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {tab !== "issued" && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={q} placeholder="Search PO, RFQ, vendor, item" className={`${field.input} pl-9`} />
          </form>
        </div>

        {!list.length ? (
          <EmptyState icon={FileCheck2} title={q ? "Nothing matches the search" : `No ${TAB_LABEL[tab].toLowerCase()} purchase orders`}>
            {q ? "Try another word." : "Choose a vendor on an RFQ, then use “Create purchase order” there."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[900px]`}>
              <thead>
                <tr>
                  <th className={table.th}>PO</th>
                  <th className={table.th}>Vendor</th>
                  <th className={table.th}>Items</th>
                  <th className={table.th}>Deliver by</th>
                  <th className={table.thNum}>Total</th>
                  <th className={table.th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const link = `/purchase/orders/${p.poNo}`;
                  return (
                    <tr key={String(p._id)} className={`${table.row} align-top`}>
                      <td className={table.td}>
                        <Link href={link} className="font-bold text-ink hover:text-brand">
                          {p.poNo}
                        </Link>
                        <span className="block text-xs text-ink-faint">
                          {dateLabel(p.date)} · {p.rfqNo}
                        </span>
                      </td>
                      <td className={table.td}>
                        <span className="block font-semibold text-ink">{p.vendor.name}</span>
                        <span className="text-xs text-ink-faint">{p.vendor.city ?? ""}</span>
                      </td>
                      <td className={`${table.td} max-w-72 whitespace-normal`}>
                        <span className="line-clamp-2 text-xs">{p.items.map((i) => i.name).join(", ")}</span>
                        <span className="text-xs text-ink-faint">
                          {p.items.length} item{p.items.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className={table.td}>{p.deliveryBy ? dateLabel(p.deliveryBy) : "Earliest"}</td>
                      <td className={`${table.num} font-bold`}>{money(p.total)}</td>
                      <td className={table.td}>
                        <Badge tone={p.status === "cancelled" ? "red" : p.sentCount ? "green" : "amber"}>{p.status === "cancelled" ? PO_STATUS_LABEL.cancelled : p.sentCount ? "Sent" : "Not sent"}</Badge>
                        <Link href={link} className={`${btn.ghost} ml-2`}>
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
