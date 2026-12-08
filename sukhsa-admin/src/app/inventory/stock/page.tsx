import Link from "next/link";
import type { Metadata } from "next";
import { Boxes, Factory, Search, TriangleAlert, Warehouse } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { listProducts, productsWithHistory, stockSummary, type ProductQuery } from "@/lib/services/inventory";
import { STOCKED_TYPES, TYPE_LABEL, TYPE_TAB, TYPE_TONE, fmtQty, type ProductType } from "@/lib/inventory/catalog";
import { Badge, Card, EmptyState, PageHeader, Pagination, StatCard, field, table } from "@/components/ui/ui";
import { StockDialog } from "@/components/inventory/InventoryActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Stock Levels") };

type SP = { q?: string; type?: string; low?: string; sort?: string; page?: string };
const ICON: Record<string, typeof Boxes> = { raw_material: Factory, semi_finished: Boxes, finished_good: Warehouse };

export default async function StockPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const sp = await searchParams;
  const type = STOCKED_TYPES.includes(sp.type as ProductType) ? (sp.type as ProductType) : undefined;
  const low = sp.low === "1";
  const sort: ProductQuery["sort"] = sp.sort === "stock" ? "stock" : "name";
  const [list, summary] = await Promise.all([
    listProducts({ q: sp.q, type: type ?? "stocked", low, sort, dir: "asc", page: Number(sp.page) || 1 }),
    stockSummary(),
  ]);
  const withHistory = await productsWithHistory(list.rows.map((r) => r._id));
  const lowTotal = STOCKED_TYPES.reduce((s, t) => s + summary[t].low, 0);

  const href = (patch: Partial<SP>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, page: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/inventory/stock${q.size ? `?${q}` : ""}`;
  };
  const chip = (label: string, patch: Partial<SP>, on: boolean) => (
    <Link key={label} href={href(patch)} className={`rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${on ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}>
      {label}
    </Link>
  );

  return (
    <div className="animate-rise">
      <PageHeader title="Stock Levels" subtitle="Raw materials, semi-finished and finished goods. Services and non-inventory items keep no stock." />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STOCKED_TYPES.map((t) => (
          <StatCard key={t} icon={ICON[t] ?? Boxes} label={TYPE_TAB[t]} tone={t === "finished_good" ? "brand" : t === "semi_finished" ? "accent" : "ink"} value={`${summary[t].inStock} / ${summary[t].items}`} hint="items in stock / active items" />
        ))}
        <StatCard icon={TriangleAlert} label="Low stock" tone={lowTotal ? "red" : "ink"} value={lowTotal} hint="at or below the reorder level" />
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/stock">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {type && <input type="hidden" name="type" value={type} />}
            {low && <input type="hidden" name="low" value="1" />}
            <input name="q" defaultValue={sp.q} placeholder="Search name, code or category" className={`${field.input} pl-9`} />
          </form>
          <div className="flex flex-wrap gap-1.5">
            {chip("All stocked", { type: "" }, !type)}
            {STOCKED_TYPES.map((t) => chip(TYPE_TAB[t], { type: t }, type === t))}
            <span className="mx-1 w-px self-stretch bg-line" />
            {chip(`Low stock${lowTotal ? ` (${lowTotal})` : ""}`, { low: low ? "" : "1" }, low)}
            {chip(sort === "stock" ? "Sorted: lowest first" : "Sort: lowest first", { sort: sort === "stock" ? "" : "stock" }, sort === "stock")}
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={Warehouse} title={low ? "Nothing is low on stock" : "No stocked products match"}>
            {low ? "Products at or below their reorder level show here." : "Try a different search or filter."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Code</th>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Type</th>
                  <th className={table.thNum}>In stock</th>
                  <th className={table.th}>UOM</th>
                  <th className={table.thNum}>Reorder at</th>
                  {canManage && <th className={table.th} aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.rows.map((p) => {
                  const isLow = p.reorderLevel !== null && p.stockQty <= p.reorderLevel;
                  return (
                    <tr key={p._id} className={table.row}>
                      <td className={`${table.td} tabular-nums`}>{p.code}</td>
                      <td className={`${table.tdStrong} max-w-[22rem] truncate`} title={p.name}>
                        <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                          {p.name}
                        </Link>
                        <div className="text-xs font-normal text-ink-faint">{p.categoryName}</div>
                      </td>
                      <td className={table.td}>
                        <Badge tone={TYPE_TONE[p.type]}>{TYPE_LABEL[p.type]}</Badge>
                      </td>
                      <td className={`${table.num} font-semibold ${isLow ? "text-red-600!" : p.stockQty ? "" : "text-ink-faint!"}`}>
                        {fmtQty(p.stockQty)}
                        {isLow && <span className="ml-1.5"><Badge tone="red">Low</Badge></span>}
                      </td>
                      <td className={table.td}>{p.uom}</td>
                      <td className={table.num}>{p.reorderLevel !== null ? fmtQty(p.reorderLevel) : <span className="text-ink-faint">—</span>}</td>
                      {canManage && (
                        <td className={`${table.td} text-right`}>
                          {p.active && <StockDialog compact product={p} hasHistory={withHistory.has(p._id)} />}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="border-t border-line p-4">
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/stock" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
      <p className="mt-4 text-xs text-ink-faint">
        Stock changes only through Change stock (opening, add, remove, count) for now; purchase, production and sales entries will post here automatically when those modules are added.{" "}
        <Link href="/inventory/movements" className="font-semibold text-brand hover:underline">
          See all movements
        </Link>
      </p>
    </div>
  );
}
