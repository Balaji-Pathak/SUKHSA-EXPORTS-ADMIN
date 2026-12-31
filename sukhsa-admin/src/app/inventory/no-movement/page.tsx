import Link from "next/link";
import type { Metadata } from "next";
import { Hourglass, Search } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { idleProducts } from "@/lib/services/inventory";
import { IDLE_DAYS, fmtQty } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, Pagination, field, table } from "@/components/ui/ui";
import { StockStatusBadge } from "@/components/inventory/StockUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("No Movement") };

type SP = { q?: string; view?: string; page?: string };
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Slow and unused products: no IN or OUT for 60 days, and separately those that never moved at all. */
export default async function NoMovementPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole(INVENTORY_MANAGE_ROLES, ["no-movement"]);
  const sp = await searchParams;
  const view = sp.view === "never" ? "never" : "idle";
  const list = await idleProducts({ view, q: sp.q, page: Number(sp.page) || 1 });
  const tab = (v: "idle" | "never", label: string) => (
    <Link
      href={`/inventory/no-movement?${new URLSearchParams({ view: v, ...(sp.q ? { q: sp.q } : {}) })}`}
      aria-current={view === v ? "page" : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${view === v ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}
    >
      {label} <span className="tabular-nums opacity-70">{list.counts[v]}</span>
    </Link>
  );

  return (
    <div className="animate-rise">
      <PageHeader title={`No Movement – ${IDLE_DAYS} Days`} subtitle={`Products with no stock IN or OUT in the last ${IDLE_DAYS} days.`} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/no-movement">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input type="hidden" name="view" value={view} />
            <input name="q" defaultValue={sp.q} placeholder="Search name, code or category" className={`${field.input} pl-9`} />
          </form>
          <div className="flex gap-1.5">
            {tab("idle", `Not moved for ${IDLE_DAYS}+ days`)}
            {tab("never", "Never moved")}
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={Hourglass} title={sp.q ? "No products match" : view === "idle" ? `Nothing has been idle for ${IDLE_DAYS} days` : "Every product has moved"}>
            {view === "idle" && list.counts.never > 0 ? `${list.counts.never} product${list.counts.never === 1 ? " has" : "s have"} never moved: see the other tab.` : undefined}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Product</th>
                  <th className={table.thNum}>Available stock</th>
                  <th className={table.th}>Last movement</th>
                  {view === "never" ? <th className={table.th}>Added on</th> : <th className={table.thNum}>Days since</th>}
                  <th className={table.th}>Stock status</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((p) => (
                  <tr key={p._id} className={table.row}>
                    <td className={`${table.tdStrong} max-w-[24rem] truncate`} title={p.name}>
                      <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                        {p.name}
                      </Link>
                      <span className="font-normal text-ink-faint"> · {p.code}</span>
                    </td>
                    <td className={`${table.num} font-semibold`}>
                      {fmtQty(p.stockQty)} <span className="text-xs font-normal text-ink-faint">{p.uom}</span>
                    </td>
                    <td className={table.td}>{p.lastMoved ? day(p.lastMoved) : "Never moved"}</td>
                    {view === "never" ? <td className={table.td}>{day(p.addedOn)}</td> : <td className={`${table.num} font-semibold`}>{p.idleDays}</td>}
                    <td className={table.td}><StockStatusBadge p={p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="border-t border-line p-4">
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/no-movement" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
    </div>
  );
}
