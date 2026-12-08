import Link from "next/link";
import type { Metadata } from "next";
import { ArrowDown, ArrowUp, ChevronRight, Download, FileUp, PackageSearch, Plus, Search } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { listCategories, listProducts, type ProductQuery } from "@/lib/services/inventory";
import { PRODUCT_TYPES, TYPE_LABEL, TYPE_TAB, TYPE_TONE, fmtQty, isStocked, type ProductType } from "@/lib/inventory/catalog";
import { Badge, Card, EmptyState, PageHeader, Pagination, btn, field, table } from "@/components/ui/ui";
import { EditProductButton } from "@/components/inventory/ProductForm";
import { FilterSelect } from "@/components/inventory/InventoryActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Products") };

type SP = { q?: string; type?: string; category?: string; status?: string; sort?: string; dir?: string; page?: string };
const SORTS = ["name", "code", "category", "price", "stock", "updated"] as const;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const sp = await searchParams;
  const type = (PRODUCT_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as ProductType) : undefined;
  const status = sp.status === "inactive" || sp.status === "all" ? sp.status : "active";
  const sort = (SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as ProductQuery["sort"]) : "name";
  const dir = sp.dir === "desc" ? "desc" : "asc";
  const [list, categories] = await Promise.all([
    listProducts({ q: sp.q, type, categoryId: sp.category, status, sort, dir, page: Number(sp.page) || 1 }),
    listCategories(),
  ]);
  const catOptions = categories.map((c) => ({ _id: c._id, name: c.name, defaultType: c.defaultType, active: c.active }));

  const href = (patch: Partial<SP>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, page: undefined, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/inventory/products${q.size ? `?${q}` : ""}`;
  };
  const tab = (label: string, t: ProductType | undefined, n: number) => {
    const on = type === t;
    return (
      <Link
        key={label}
        href={href({ type: t ?? "" })}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${on ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}
      >
        {label} <span className={`tabular-nums ${on ? "opacity-70" : "text-ink-faint"}`}>{n}</span>
      </Link>
    );
  };
  const sortHead = (label: string, key: (typeof SORTS)[number], num = false) => {
    const on = sort === key;
    const Icon = dir === "desc" ? ArrowDown : ArrowUp;
    return (
      <th className={num ? table.thNum : table.th} aria-sort={on ? (dir === "desc" ? "descending" : "ascending") : undefined}>
        <Link href={href({ sort: key, dir: on && dir === "asc" ? "desc" : "asc" })} className={`inline-flex items-center gap-1 hover:text-ink ${on ? "text-ink" : ""}`}>
          {label}
          {on && <Icon className="size-3" />}
        </Link>
      </th>
    );
  };

  return (
    <div className="animate-rise">
      <PageHeader
        title="All Products"
        subtitle={`${list.total} ${status === "active" ? "active " : ""}product${list.total === 1 ? "" : "s"}${sp.q ? ` matching "${sp.q}"` : ""}`}
        actions={
          <>
            <a href="/api/v1/inventory/export" className={btn.secondary}>
              <Download className="size-4" /> Download list
            </a>
            {canManage && (
              <>
                <Link href="/inventory/import" className={btn.secondary}>
                  <FileUp className="size-4" /> Import
                </Link>
                <Link href="/inventory/products/new" className={btn.primary}>
                  <Plus className="size-4" /> Add product
                </Link>
              </>
            )}
          </>
        }
      />

      <Card>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-line px-4 pt-4 pb-3">
          {tab("All", undefined, list.all)}
          {PRODUCT_TYPES.map((t) => tab(TYPE_TAB[t], t, list.counts[t]))}
        </div>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/products">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {Object.entries(sp)
              .filter(([k, v]) => v && k !== "q" && k !== "page")
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <input name="q" defaultValue={sp.q} placeholder="Search name, code or category" className={`${field.input} pl-9`} />
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              name="category"
              label="Category"
              value={sp.category ?? ""}
              options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c._id, label: `${c.name} (${c.products})` }))]}
            />
            <FilterSelect
              name="status"
              label="Status"
              value={status === "active" ? "" : status}
              options={[
                { value: "", label: "Active" },
                { value: "inactive", label: "Switched off" },
                { value: "all", label: "All statuses" },
              ]}
            />
          </div>
        </div>

        {list.rows.length === 0 ? (
          <EmptyState icon={PackageSearch} title={list.all === 0 && !sp.q ? "No products yet" : "No products match"}>
            {list.all === 0 && !sp.q && canManage ? (
              <>
                <Link href="/inventory/import" className="font-semibold text-brand hover:underline">
                  Import your product sheet
                </Link>{" "}
                or add products one by one.
              </>
            ) : (
              "Try a different search, tab or filter."
            )}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  {sortHead("Code", "code")}
                  {sortHead("Product", "name")}
                  {sortHead("Category", "category")}
                  <th className={table.th}>Type</th>
                  <th className={table.th}>UOM</th>
                  {sortHead("Sale price", "price", true)}
                  {sortHead("Stock", "stock", true)}
                  <th className={table.th}>Status</th>
                  <th className={table.th} aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {list.rows.map((p) => {
                  const low = isStocked(p.type) && p.reorderLevel !== null && p.stockQty <= p.reorderLevel;
                  return (
                    <tr key={p._id} className={table.row}>
                      <td className={`${table.td} tabular-nums`}>{p.code}</td>
                      <td className={`${table.tdStrong} max-w-[22rem] truncate`} title={p.name}>
                        <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                          {p.name}
                        </Link>
                      </td>
                      <td className={table.td}>{p.categoryName}</td>
                      <td className={table.td}>
                        <Badge tone={TYPE_TONE[p.type]}>{TYPE_LABEL[p.type]}</Badge>
                      </td>
                      <td className={table.td}>{p.uom}</td>
                      <td className={table.num}>{p.salePrice ? `₹${p.salePrice.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : <span className="text-ink-faint">₹0</span>}</td>
                      <td className={table.num}>
                        {isStocked(p.type) ? (
                          <span className={low ? "font-semibold text-red-600" : p.stockQty ? "" : "text-ink-faint"} title={low ? `At or below the reorder level (${p.reorderLevel})` : undefined}>
                            {fmtQty(p.stockQty)}
                          </span>
                        ) : (
                          <span className="text-ink-faint" title="Services and non-inventory items keep no stock">
                            —
                          </span>
                        )}
                      </td>
                      <td className={table.td}>{p.active ? <Badge tone="green">Active</Badge> : <Badge>Off</Badge>}</td>
                      <td className={`${table.td} text-right`}>
                        <span className="inline-flex items-center gap-1">
                          {canManage && <EditProductButton compact categories={catOptions} product={p} />}
                          <Link href={`/inventory/products/${p._id}`} className="inline-flex p-1 text-ink-faint hover:text-brand" aria-label={`Open ${p.name}`}>
                            <ChevronRight className="size-4" />
                          </Link>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {list.pages > 1 && (
          <div className="border-t border-line p-4">
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/products" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
    </div>
  );
}
