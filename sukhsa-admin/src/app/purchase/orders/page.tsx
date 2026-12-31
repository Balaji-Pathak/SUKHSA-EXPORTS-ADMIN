import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, FileCheck2, IndianRupee, PackageCheck, Plus, Search, Send } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { Badge, Card, EmptyState, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { PO_TABS, listPos, poCounts, poView, type PoTab } from "@/lib/services/purchase";
import { PdfPreviewButton } from "@/components/purchase/PdfPreviewButton";
import { dateLabel, money } from "@/lib/purchase/rfq";
import { PO_STATUS_LABEL } from "@/lib/purchase/po";
import { RECEIPT_STATUS_LABEL, RECEIPT_STATUS_TONE, receiptStatus } from "@/lib/purchase/receipts";
import { pageTitle } from "@/lib/company";
import { companyInfo } from "@/lib/services/settings";

export const metadata: Metadata = { title: pageTitle("Purchase Orders") };
export const dynamic = "force-dynamic";

const TAB_LABEL: Record<PoTab, string> = { issued: "Issued", receive: "To receive", cancelled: "Cancelled", all: "All" };

/** Purchase › Purchase Orders: every PO with its vendor, items, total and whether it was sent. */
export default async function PoListPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const sp = await searchParams;
  const tab: PoTab = (PO_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as PoTab) : "issued";
  const q = sp.q?.trim() ?? "";
  const [list, c] = await Promise.all([listPos({ tab, q }), poCounts()]);
  const { name, address } = await companyInfo();
  const company = { name, address };
  const href = (t: PoTab) => `/purchase/orders?${new URLSearchParams(Object.entries({ tab: t === "issued" ? "" : t, q }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Purchase Orders"
        subtitle="Made from an RFQ once a vendor is chosen, or directly with “New PO” (you type the rates)."
        actions={
          <>
            <Link href="/purchase/rfq?tab=awarded" className={btn.secondary}>
              <FileCheck2 className="size-4" /> RFQs with a vendor chosen
            </Link>
            <Link href="/purchase/orders/new" className={btn.primary}>
              <Plus className="size-4" /> New PO
            </Link>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatCard icon={FileCheck2} label="Issued POs" value={c.issued} hint="not cancelled" />
        <StatCard icon={CalendarDays} label="POs this month" value={c.monthCount} hint="by PO date" tone="ink" />
        <StatCard icon={IndianRupee} label="Ordered this month" value={money(Math.round(c.monthValue))} hint="with GST and freight" tone="accent" />
        <StatCard icon={PackageCheck} label="To receive" value={c.toReceive} hint="goods still pending" tone={c.toReceive ? "accent" : "ink"} />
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
            {q ? "Try another word." : "Use “New PO”, or choose a vendor on an RFQ and use “Create purchase order” there."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[1000px]`}>
              <thead>
                <tr>
                  <th className={table.th}>PO</th>
                  <th className={table.th}>Vendor</th>
                  <th className={table.th}>Items</th>
                  <th className={table.th}>Deliver by</th>
                  <th className={table.thNum}>Total</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th}>Goods</th>
                  <th className={`${table.th} text-right`}>Actions</th>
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
                          {dateLabel(p.date)} · {p.rfqNo ?? "Direct"}
                        </span>
                      </td>
                      <td className={table.td}>
                        {p.vendor ? (
                          <>
                            <span className="block font-semibold text-ink">{p.vendor.name}</span>
                            <span className="text-xs text-ink-faint">{p.vendor.city ?? ""}</span>
                          </>
                        ) : (
                          <span className="italic text-ink-faint">No vendor yet</span>
                        )}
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
                      </td>
                      <td className={table.td}>
                        {p.status === "issued" ? <Badge tone={RECEIPT_STATUS_TONE[receiptStatus(p)]}>{RECEIPT_STATUS_LABEL[receiptStatus(p)]}</Badge> : <span className="text-xs text-ink-faint">—</span>}
                      </td>
                      <td className={`${table.td} text-right`}>
                        <div className="inline-flex items-center gap-1">
                          <PdfPreviewButton company={company} doc={{ kind: "po", po: poView(p) }} />
                          <Link href={link} className={btn.ghost}>
                            Open
                          </Link>
                        </div>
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
