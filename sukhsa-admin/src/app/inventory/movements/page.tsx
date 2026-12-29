import Link from "next/link";
import type { Metadata } from "next";
import { ObjectId } from "mongodb";
import { ArrowDownToLine, History, Search } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES, STOCK_EDIT_ROLES } from "@/lib/access";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Product } from "@/lib/schema";
import { listMovements, movementTotals } from "@/lib/services/inventory";
import { DATE_RE, shiftDate, shiftMonth, todayIST } from "@/lib/dates";
import { ddmmyyyy } from "@/lib/orders/fields";
import { MOVEMENT_KINDS, fmtQty, type MovementKind } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, Pagination, btn, field, table } from "@/components/ui/ui";
import { DispatchNote, EntryBadge, StockChange } from "@/components/inventory/StockUi";
import { MovementActions } from "@/components/inventory/StockEntry";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Stock History") };

type SP = { q?: string; kind?: string; productId?: string; from?: string; to?: string; page?: string };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function MovementsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const canEdit = STOCK_EDIT_ROLES.includes(user.role);
  const sp = await searchParams;
  const kind: MovementKind | undefined = MOVEMENT_KINDS.find((k) => k === sp.kind);
  const from = DATE_RE.test(sp.from ?? "") ? sp.from : undefined;
  const to = DATE_RE.test(sp.to ?? "") ? sp.to : undefined;
  const query = { q: sp.q, kind, productId: sp.productId, from, to };
  const [list, totals] = await Promise.all([listMovements({ ...query, page: Number(sp.page) || 1 }), movementTotals(query)]);
  // Quick time ranges (India time); the From / To boxes give any other range.
  const today = todayIST();
  const month = today.slice(0, 7);
  const lastMonth = shiftMonth(month, -1);
  const RANGES: { label: string; from?: string; to?: string }[] = [
    { label: "All time" },
    { label: "Last 7 days", from: shiftDate(today, -6), to: today },
    { label: "This month", from: `${month}-01`, to: today },
    { label: "Last month", from: `${lastMonth}-01`, to: shiftDate(`${month}-01`, -1) },
  ];
  const activeRange = RANGES.find((r) => r.from === from && r.to === to);
  // Current stock of the products on this page (edit / delete show what the stock becomes).
  const ids = [...new Set(list.rows.map((m) => m.productId))].map((id) => new ObjectId(id));
  const stockNow = new Map(
    ids.length
      ? (await (await getDb()).collection<Product>(COLLECTIONS.products).find({ _id: { $in: ids } }, { projection: { stockQty: 1 } }).toArray()).map((p) => [String(p._id), p.stockQty])
      : [],
  );

  const href = (patch: Partial<SP>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, page: undefined, ...patch } as SP).filter((e): e is [string, string] => !!e[1]));
    return `/inventory/movements${q.size ? `?${q}` : ""}`;
  };
  const chip = (label: string, k: MovementKind | undefined) => (
    <Link key={label} href={href({ kind: k ?? "" })} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${kind === k ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}>
      {label}
    </Link>
  );

  return (
    <div className="animate-rise">
      <PageHeader
        title="Stock History"
        subtitle="Every IN, OUT and rejected entry, newest first. A cancelled entry stays here but no longer counts."
        actions={
          canEdit ? (
            <Link href="/inventory/record" className={btn.primary}>
              <ArrowDownToLine className="size-4" /> Record stock
            </Link>
          ) : undefined
        }
      />
      <Card>
        {/* time range: quick picks, or any From / To */}
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {RANGES.map((r) => (
              <Link key={r.label} href={href({ from: r.from ?? "", to: r.to ?? "" })} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${activeRange === r ? "bg-brand text-on-brand" : "bg-surface-2 text-ink-soft hover:text-ink"}`}>
                {r.label}
              </Link>
            ))}
          </div>
          <form action="/inventory/movements" className="flex flex-wrap items-center gap-2 text-sm">
            {Object.entries({ q: sp.q, kind, productId: sp.productId }).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
            <label className="flex items-center gap-1.5 text-ink-soft">
              From <input type="date" name="from" defaultValue={from} max={today} className={`${field.input} w-auto py-1.5`} />
            </label>
            <label className="flex items-center gap-1.5 text-ink-soft">
              To <input type="date" name="to" defaultValue={to} max={today} className={`${field.input} w-auto py-1.5`} />
            </label>
            <button type="submit" className={`${btn.secondary} px-3 py-1.5 text-xs`}>Show</button>
          </form>
        </div>
        {/* what this list adds up to */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line bg-surface-2/40 px-4 py-2.5 text-sm">
          <span className="font-semibold text-ink">
            {from || to ? <>{from ? ddmmyyyy(from) : "Start"} – {to ? ddmmyyyy(to) : "today"}</> : "All time"}
          </span>
          <span className="text-ink-soft">IN <b className="text-brand">{fmtQty(totals.in)}</b></span>
          <span className="text-ink-soft">OUT <b className="text-ink">{fmtQty(totals.out)}</b></span>
          <span className="text-ink-soft">Rejected <b className="text-red-600">{fmtQty(totals.rejected)}</b></span>
          <span className="text-xs text-ink-faint">{totals.entries} entr{totals.entries === 1 ? "y" : "ies"} · cancelled ones not counted</span>
        </div>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/movements">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {kind && <input type="hidden" name="kind" value={kind} />}
            {sp.productId && <input type="hidden" name="productId" value={sp.productId} />}
            {from && <input type="hidden" name="from" value={from} />}
            {to && <input type="hidden" name="to" value={to} />}
            <input name="q" defaultValue={sp.q} placeholder="Search product, vehicle, party or order" className={`${field.input} pl-9`} />
          </form>
          <div className="flex flex-wrap items-center gap-1.5">
            {sp.productId && (
              <Link href={href({ productId: "" })} className="mr-2 text-xs font-semibold text-brand hover:underline">
                Show all products
              </Link>
            )}
            {chip("All", undefined)}
            {chip("IN", "in")}
            {chip("OUT", "out")}
            {chip("Rejected", "rejected")}
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={History} title={sp.q || kind || from || to ? "No entries match" : "No stock entries yet"}>
            {sp.q || kind || from || to ? "Try a different search, filter or dates." : "Entries show here once they are recorded."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Date &amp; time</th>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Type</th>
                  <th className={table.thNum}>Quantity</th>
                  <th className={table.thNum}>Change in stock</th>
                  <th className={table.th}>Recorded by</th>
                  {canEdit && <th className={table.th} aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.rows.map((m) => (
                  <tr key={m._id} className={table.row}>
                    <td className={table.td}>
                      {when(m.at)}
                      {m.edited && <div className="text-xs text-ink-faint" title={`Edited ${when(m.edited.at)} by ${m.edited.by}`}>edited</div>}
                    </td>
                    <td className={table.tdStrong}>
                      <Link href={`/inventory/products/${m.productId}`} className="hover:text-brand">
                        {m.productName}
                      </Link>
                      <span className="font-normal text-ink-faint"> · {m.productCode}</span>
                    </td>
                    <td className={table.td}>
                      <EntryBadge m={m} />
                      <DispatchNote d={m.dispatch} orderNo={m.orderNo} poRef={m.poRef} inward={m.kind === "in"} />
                      {(m.cancelled || m.reason) && (
                        <div className="mt-0.5 max-w-56 truncate text-xs text-ink-faint" title={m.cancelled ? `Cancelled ${when(m.cancelled.at)} by ${m.cancelled.by}${m.cancelled.reason ? `: ${m.cancelled.reason}` : ""}` : (m.remarks ?? undefined)}>
                          {m.cancelled ? `by ${m.cancelled.by}${m.cancelled.reason ? `: ${m.cancelled.reason}` : ""}` : m.reason}
                        </div>
                      )}
                    </td>
                    <td className={`${table.num} ${m.cancelled ? "line-through opacity-60" : ""}`}>
                      {fmtQty(m.qty)} <span className="text-xs text-ink-faint">{m.uom}</span>
                    </td>
                    <td className={table.num}><StockChange m={m} /></td>
                    <td className={table.td}>{m.by}</td>
                    {canEdit && (
                      <td className={`${table.td} text-right`}>
                        <MovementActions movement={m} stockNow={stockNow.get(m.productId) ?? null} canManage={canManage} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="border-t border-line p-4">
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/movements" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
    </div>
  );
}
