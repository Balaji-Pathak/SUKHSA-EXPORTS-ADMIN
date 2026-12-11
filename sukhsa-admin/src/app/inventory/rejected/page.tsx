import Link from "next/link";
import type { Metadata } from "next";
import { PackageX, Search } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { listMovements, stockProducts } from "@/lib/services/inventory";
import { fmtQty, type StockDirection } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, Pagination, field, table } from "@/components/ui/ui";
import { MovementActions, StockEntryButton } from "@/components/inventory/StockEntry";
import { EntryBadge } from "@/components/inventory/StockUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Rejected Stock") };

type SP = { q?: string; type?: string; page?: string };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The permanent record of rejected goods: what, how many, why, when and by whom. */
export default async function RejectedPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const sp = await searchParams;
  const direction: StockDirection | undefined = sp.type === "in" || sp.type === "out" ? sp.type : undefined;
  const [list, products] = await Promise.all([listMovements({ kind: "rejected", direction, q: sp.q, page: Number(sp.page) || 1 }), stockProducts()]);
  const stockNow = new Map(products.map((p) => [p._id, p.stockQty]));
  const href = (patch: Partial<SP>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, page: undefined, ...patch } as SP).filter((e): e is [string, string] => !!e[1]));
    return `/inventory/rejected${q.size ? `?${q}` : ""}`;
  };
  const chip = (label: string, d: StockDirection | undefined) => (
    <Link key={label} href={href({ type: d ?? "" })} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${direction === d ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}>
      {label}
    </Link>
  );

  return (
    <div className="animate-rise">
      <PageHeader title="Rejected Stock" subtitle="Bad pieces, kept apart from the available stock. Coming IN = bad when they reached us. Going OUT = bad pieces from our stock." actions={<StockEntryButton products={products} initialKind="rejected" />} />
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/rejected">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {direction && <input type="hidden" name="type" value={direction} />}
            <input name="q" defaultValue={sp.q} placeholder="Search product name or code" className={`${field.input} pl-9`} />
          </form>
          <div className="flex flex-wrap gap-1.5">
            {chip("All", undefined)}
            {chip("Coming IN", "in")}
            {chip("Going OUT", "out")}
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={PackageX} title={sp.q || direction ? "No rejections match" : "No rejected stock"}>
            {sp.q || direction ? "Try a different search or filter." : "Rejected pieces show here once they are recorded."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[900px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Date</th>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Type</th>
                  <th className={table.thNum}>Quantity</th>
                  <th className={table.th}>Reason</th>
                  <th className={table.th}>Recorded by</th>
                  {canManage && <th className={table.th} aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.rows.map((m) => (
                  <tr key={m._id} className={table.row}>
                    <td className={table.td}>{m.date ? day(m.date) : when(m.at)}</td>
                    <td className={table.tdStrong}>
                      <Link href={`/inventory/products/${m.productId}`} className="hover:text-brand">
                        {m.productName}
                      </Link>
                      <span className="font-normal text-ink-faint"> · {m.productCode}</span>
                    </td>
                    <td className={table.td}>
                      <EntryBadge m={m} />
                      {m.cancelled && <div className="mt-0.5 max-w-56 whitespace-normal text-xs text-ink-faint">{m.cancelled.by}, {when(m.cancelled.at)}: {m.cancelled.reason}</div>}
                    </td>
                    <td className={`${table.num} font-semibold ${m.cancelled ? "line-through opacity-60" : ""}`}>
                      {fmtQty(m.qty)} <span className="text-xs font-normal text-ink-faint">{m.uom}</span>
                    </td>
                    <td className={`${table.td} max-w-72 whitespace-normal!`}>
                      <span className="text-ink">{m.reason}</span>
                      {m.remarks && <div className="text-xs text-ink-faint">{m.remarks}</div>}
                    </td>
                    <td className={table.td}>
                      {m.by}
                      <div className="text-xs text-ink-faint">{when(m.at)}</div>
                    </td>
                    {canManage && (
                      <td className={`${table.td} text-right`}>
                        <MovementActions movement={m} stockNow={stockNow.get(m.productId) ?? null} canManage />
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
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/rejected" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
    </div>
  );
}
