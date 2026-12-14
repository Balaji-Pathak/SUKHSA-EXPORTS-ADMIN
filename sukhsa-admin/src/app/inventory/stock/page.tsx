import Link from "next/link";
import type { Metadata } from "next";
import { ArrowDownToLine, Boxes, CircleAlert, PackageX, Search, TriangleAlert, Warehouse, X } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_ROLES, STOCK_EDIT_ROLES } from "@/lib/access";
import { listCategories, listProducts, monthlyMovements, stockSummary, type ProductQuery } from "@/lib/services/inventory";
import { BarChart, compactNumber } from "@/components/ui/BarChart";
import { daysInMonth } from "@/lib/dates";
import { fmtQty } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, Pagination, StatCard, btn, field, table } from "@/components/ui/ui";
import { FilterSelect } from "@/components/inventory/InventoryActions";
import { StockStatusBadge } from "@/components/inventory/StockUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Stock Levels") };

type SP = { q?: string; category?: string; status?: string; sort?: string; page?: string };

export default async function StockPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = STOCK_EDIT_ROLES.includes(user.role);
  const sp = await searchParams;
  const status = (["critical", "low", "zero", "over"] as const).find((s) => s === sp.status);
  const byStock = sp.sort === "low" || sp.sort === "high";
  const sort: ProductQuery["sort"] = byStock ? "stock" : "name";
  const [list, summary, categories, months] = await Promise.all([
    listProducts({ q: sp.q, stocked: true, categoryIds: sp.category ? [sp.category] : undefined, stocks: status ? [status] : undefined, sort, dir: sp.sort === "high" ? "desc" : "asc", page: Number(sp.page) || 1 }),
    stockSummary(),
    listCategories(),
    monthlyMovements(6),
  ]);
  // Month by month: what came in, went out and was rejected; net = how much the available stock changed.
  const monthRows = months.map((m) => ({ ...m, rejected: m.rejectedSupplier + m.rejectedFactory, net: m.in - m.out - m.rejectedFactory, short: m.label.slice(0, 3) + " " + m.month.slice(2, 4) }));
  const historyOf = (m: string) => `/inventory/movements?from=${m}-01&to=${m}-${String(daysInMonth(m)).padStart(2, "0")}`;
  const stockCats = categories.filter((c) => c.tracksStock && c.active);

  const filtered = !!(sp.q || sp.category || status || byStock);
  const filters = [
    { name: "category", label: "Category", value: sp.category ?? "", options: [{ value: "", label: "All categories" }, ...stockCats.map((c) => ({ value: c._id, label: c.name }))] },
    {
      name: "status",
      label: "Stock",
      value: status ?? "",
      options: [
        { value: "", label: "All stock" },
        { value: "critical", label: `Critical (${summary.critical})` },
        { value: "low", label: `Below minimum (${summary.low})` },
        { value: "zero", label: `Out of stock (${summary.out})` },
        { value: "over", label: `Above maximum (${summary.over})` },
      ],
    },
    {
      name: "sort",
      label: "Sort by",
      value: byStock ? sp.sort! : "",
      options: [
        { value: "", label: "Name (A to Z)" },
        { value: "low", label: "Lowest stock first" },
        { value: "high", label: "Highest stock first" },
      ],
    },
  ];

  return (
    <div className="animate-rise">
      <PageHeader
        title="Stock Levels"
        subtitle="How much of each product is available now, against the levels you set."
        actions={
          canManage ? (
            <Link href="/inventory/record" className={btn.primary}>
              <ArrowDownToLine className="size-4" /> Record stock
            </Link>
          ) : undefined
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Boxes} label="Products" tone="ink" value={summary.items} hint={summary.unset ? `${summary.unset} without a minimum level` : "all have a minimum level"} />
        <StatCard icon={TriangleAlert} label="Critical" tone={summary.critical ? "red" : "ink"} value={summary.critical} hint="below the critical level" />
        <StatCard icon={CircleAlert} label="Below minimum" tone="accent" value={summary.low} hint="includes the critical ones" />
        <StatCard icon={PackageX} label="Out of stock" tone="ink" value={summary.out} hint="nothing available" />
      </div>

      {/* Stock movement, last 6 months */}
      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            <h2 className="text-sm font-bold text-ink">Stock movement by month</h2>
            <p className="text-xs text-ink-faint">Last 6 months · all products together · cancelled entries not counted · click a month to see its entries</p>
          </div>
          <Link href="/inventory/movements" className="text-xs font-semibold text-brand hover:underline">Stock History</Link>
        </div>
        <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <BarChart
            label="Stock IN, OUT and rejected for the last 6 months"
            series={[
              { key: "in", label: "IN", color: "bg-brand" },
              { key: "out", label: "OUT", color: "bg-accent" },
              { key: "rejected", label: "Rejected", color: "bg-red-500" },
            ]}
            groups={monthRows.map((m) => ({ label: m.short, values: { in: m.in, out: m.out, rejected: m.rejected }, href: historyOf(m.month), title: `${m.label}: open its entries` }))}
            format={compactNumber}
            height={170}
          />
          <div className={table.wrap}>
            <table className={`${table.table} text-xs`}>
              <thead>
                <tr>
                  <th className={table.th} />
                  {monthRows.map((m) => <th key={m.month} className={table.thNum}><Link href={historyOf(m.month)} className="hover:text-brand">{m.short}</Link></th>)}
                </tr>
              </thead>
              <tbody>
                {[
                  { l: "IN", k: "in" as const, c: "text-brand" },
                  { l: "OUT", k: "out" as const, c: "text-ink" },
                  { l: "Rejected · Supplier", k: "rejectedSupplier" as const, c: "text-red-600" },
                  { l: "Rejected · In Factory", k: "rejectedFactory" as const, c: "text-red-600" },
                ].map((r) => (
                  <tr key={r.k} className={table.row}>
                    <td className={`${table.td} whitespace-nowrap`}>{r.l}</td>
                    {monthRows.map((m) => <td key={m.month} className={`${table.num} ${m[r.k] ? `font-semibold ${r.c}` : "text-ink-faint"}`}>{m[r.k] ? fmtQty(m[r.k]) : "–"}</td>)}
                  </tr>
                ))}
                <tr className="border-t-2 border-line">
                  <td className={`${table.td} whitespace-nowrap font-bold text-ink`} title="IN − OUT − rejected in factory (supplier defects never entered the stock)">Net change</td>
                  {monthRows.map((m) => (
                    <td key={m.month} className={`${table.num} font-bold ${m.net > 0 ? "text-brand" : m.net < 0 ? "text-red-600" : "text-ink-faint"}`}>
                      {m.net > 0 ? "+" : ""}{m.net ? fmtQty(m.net) : "0"}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_12rem_13rem_13rem_auto] xl:items-end">
          <form className="sm:col-span-3 xl:col-span-1" action="/inventory/stock">
            <label>
              <span className={field.label}>Search</span>
              <span className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                {sp.category && <input type="hidden" name="category" value={sp.category} />}
                {status && <input type="hidden" name="status" value={status} />}
                {byStock && <input type="hidden" name="sort" value={sp.sort} />}
                <input key={sp.q ?? ""} name="q" defaultValue={sp.q} placeholder="Product name or code" className={`${field.input} pl-9`} />
              </span>
            </label>
          </form>
          {filters.map((f) => (
            <div key={f.name}>
              <span className={field.label}>{f.label}</span>
              <FilterSelect full name={f.name} label={f.label} value={f.value} options={f.options} />
            </div>
          ))}
          {filtered && (
            <Link href="/inventory/stock" className={`${btn.ghost} justify-self-start xl:mb-1.5`}>
              <X className="size-3.5" /> Clear
            </Link>
          )}
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={Warehouse} title={status === "critical" ? "Nothing is critical" : status === "low" ? "Nothing is below minimum" : "No products match"}>
            {status === "critical" || status === "low" ? "Only products with stock levels set can show here." : "Try a different search or filter."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Code</th>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Category</th>
                  <th className={table.thNum}>Available</th>
                  <th className={table.thNum}>Critical</th>
                  <th className={table.thNum}>Minimum</th>
                  <th className={table.thNum}>Maximum</th>
                  <th className={table.th}>Status</th>
                  {canManage && <th className={table.th} aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {list.rows.map((p) => {
                  const num = (v: number | null) => (v === null ? <span className="text-ink-faint">—</span> : fmtQty(v));
                  return (
                    <tr key={p._id} className={table.row}>
                      <td className={`${table.td} tabular-nums`}>{p.code}</td>
                      <td className={`${table.tdStrong} max-w-[22rem] truncate`} title={p.name}>
                        <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                          {p.name}
                        </Link>
                      </td>
                      <td className={table.td}>{p.categoryName}</td>
                      <td className={`${table.num} font-semibold`}>
                        {fmtQty(p.stockQty)} <span className="text-xs font-normal text-ink-faint">{p.uom}</span>
                      </td>
                      <td className={table.num}>{num(p.criticalStock)}</td>
                      <td className={table.num}>{num(p.minStock)}</td>
                      <td className={table.num}>{num(p.maxStock)}</td>
                      <td className={table.td}><StockStatusBadge p={p} /></td>
                      {canManage && (
                        <td className={`${table.td} text-right`}>
                          {p.active && (
                            <Link href={`/inventory/record?q=${encodeURIComponent(p.code)}`} className={btn.ghost}>
                              <ArrowDownToLine className="size-3.5" /> Record stock
                            </Link>
                          )}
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
        Available stock counts good pieces only and changes only through recorded entries.{" "}
        <Link href="/inventory/movements" className="font-semibold text-brand hover:underline">
          See stock history
        </Link>
      </p>
    </div>
  );
}
