import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, FileText, Hourglass, Inbox, Plus, Search, Send } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { Badge, Card, EmptyState, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { RFQ_TABS, listRfqs, rfqCounts, type RfqTab } from "@/lib/services/purchase";
import { STAGE_LABEL, STAGE_TONE, dateLabel, money, quoteFigures, rankQuotes, rfqStage } from "@/lib/purchase/rfq";
import { todayIST } from "@/lib/dates";
import { pageTitle } from "@/lib/company";
import { PdfPreviewButton } from "@/components/purchase/PdfPreviewButton";
import type { Rfq } from "@/lib/schema";
import { companyInfo } from "@/lib/services/settings";

export const metadata: Metadata = { title: pageTitle("Requests for Quotation") };
export const dynamic = "force-dynamic";

const TAB_LABEL: Record<RfqTab, string> = { open: "Open", awarded: "Vendor chosen", cancelled: "Cancelled", all: "All" };

/** The lowest full quote (L1) of an RFQ, or the chosen vendor. */
function best(r: Rfq) {
  if (r.award) return { name: r.award.name, total: r.award.total, chosen: true };
  const rank = rankQuotes(r.items, r.vendors);
  const l1 = r.vendors.find((v) => rank.get(v.vendorId) === 1);
  return l1?.quote ? { name: l1.name, total: quoteFigures(r.items, l1.quote).total, chosen: false } : null;
}

/** Purchase › Requests for Quotation: every RFQ with where it stands, its vendors and quotes, and the best quote. */
export default async function RfqListPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const sp = await searchParams;
  const tab: RfqTab = (RFQ_TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as RfqTab) : "open";
  const q = sp.q?.trim() ?? "";
  const [list, c] = await Promise.all([listRfqs({ tab, q }), rfqCounts()]);
  const today = todayIST();
  const { name, address } = await companyInfo();
  const company = { name, address };
  const href = (t: RfqTab) => `/purchase/rfq?${new URLSearchParams(Object.entries({ tab: t === "open" ? "" : t, q }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Requests for Quotation"
        subtitle="Ask vendors for their rates on WhatsApp, enter their quotes, compare them and choose the best."
        actions={
          <Link href="/purchase/rfq/new" className={btn.primary}>
            <Plus className="size-4" /> New RFQ
          </Link>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard icon={FileText} label="Open RFQs" value={c.open} hint={c.draft ? `${c.draft} not sent yet` : "all sent to vendors"} />
        <StatCard icon={Send} label="Waiting for quotes" value={c.waiting} hint="sent, no quote yet" tone="ink" />
        <StatCard icon={Inbox} label="Quotes to decide" value={c.quotes} hint="quotes in: compare and choose" tone="accent" />
        <StatCard icon={AlertTriangle} label="Quotes overdue" value={c.overdue} hint="due date passed, quotes missing" tone={c.overdue ? "red" : "ink"} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <nav aria-label="RFQs" className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1">
            {RFQ_TABS.map((t) => (
              <Link key={t} href={href(t)} aria-current={tab === t ? "page" : undefined} className={`rounded-xl px-3 py-1.5 text-sm font-semibold transition ${tab === t ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}>
                {TAB_LABEL[t]}
              </Link>
            ))}
          </nav>
          <form action="/purchase/rfq" className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {tab !== "open" && <input type="hidden" name="tab" value={tab} />}
            <input name="q" defaultValue={q} placeholder="Search RFQ, item, vendor" className={`${field.input} pl-9`} />
          </form>
        </div>

        {!list.length ? (
          <EmptyState icon={FileText} title={q ? "Nothing matches the search" : tab === "open" ? "No open RFQs" : `No ${TAB_LABEL[tab].toLowerCase()} RFQs`}>
            {tab === "open" && !q ? "Use “New RFQ” to ask vendors for their rates." : "Try another tab or word."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[980px]`}>
              <thead>
                <tr>
                  <th className={table.th}>RFQ</th>
                  <th className={table.th}>Items</th>
                  <th className={table.th}>Vendors</th>
                  <th className={table.th}>Quotes by</th>
                  <th className={table.th}>Best quote</th>
                  <th className={table.th}>Status</th>
                  <th className={`${table.th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => {
                  const stage = rfqStage(r);
                  const sent = r.vendors.filter((v) => v.sentCount > 0).length;
                  const quotes = r.vendors.filter((v) => v.quote).length;
                  const late = r.status === "open" && r.dueDate < today && quotes < r.vendors.length;
                  const b = best(r);
                  const link = `/purchase/rfq/${r.rfqNo}`;
                  return (
                    <tr key={String(r._id)} className={`${table.row} align-top`}>
                      <td className={table.td}>
                        <Link href={link} className="font-bold text-ink hover:text-brand">
                          {r.rfqNo}
                        </Link>
                        <span className="block text-xs text-ink-faint">{dateLabel(r.date)}</span>
                      </td>
                      <td className={`${table.td} max-w-72 whitespace-normal`}>
                        {r.subject && <span className="block font-semibold text-ink">{r.subject}</span>}
                        <span className="line-clamp-2 text-xs">{r.items.map((i) => i.name).join(", ")}</span>
                        <span className="text-xs text-ink-faint">
                          {r.items.length} item{r.items.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className={table.td}>
                        <span className="block text-ink">
                          {r.vendors.length} vendor{r.vendors.length === 1 ? "" : "s"}
                        </span>
                        <span className="block text-xs text-ink-faint">
                          Sent {sent} · Quotes {quotes}
                        </span>
                      </td>
                      <td className={table.td}>
                        <span className={late ? "font-semibold text-red-600" : "text-ink"}>{dateLabel(r.dueDate)}</span>
                        {late && (
                          <span className="flex items-center gap-1 text-xs font-semibold text-red-600">
                            <Hourglass className="size-3" /> Overdue
                          </span>
                        )}
                      </td>
                      <td className={table.td}>
                        {b ? (
                          <>
                            <span className="block font-bold tabular-nums text-ink">{money(b.total)}</span>
                            <span className="text-xs text-ink-soft">
                              {b.chosen ? "Chosen: " : "L1: "}
                              {b.name}
                            </span>
                          </>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                      <td className={table.td}>
                        <Badge tone={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Badge>
                      </td>
                      <td className={`${table.td} text-right`}>
                        <div className="inline-flex items-center gap-1">
                          <PdfPreviewButton
                            company={company}
                            doc={{ kind: "rfq", rfq: { rfqNo: r.rfqNo, subject: r.subject, date: r.date, dueDate: r.dueDate, deliveryBy: r.deliveryBy, deliveryPlace: r.deliveryPlace, paymentTerms: r.paymentTerms, terms: r.terms, items: r.items.map((i) => ({ productCode: i.productCode, name: i.name, uom: i.uom, quantity: i.quantity, spec: i.spec })), preparedBy: { name: r.preparedBy.name } } }}
                          />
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
