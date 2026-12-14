import Link from "next/link";
import type { Metadata } from "next";
import { ArrowDown, ArrowUp, ChevronRight, Download, FileUp, PackageSearch, Plus, Search, X } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { listCategories, listProducts, productQueryFrom } from "@/lib/services/inventory";
import { STOCK_STATUS_LABEL, UOMS, fmtQty, stockStatus } from "@/lib/inventory/catalog";
import { Badge, Card, EmptyState, PageHeader, Pagination, btn, field, table } from "@/components/ui/ui";
import type { ReactNode } from "react";
import { EditProductButton } from "@/components/inventory/ProductForm";
import { ColumnFilter } from "@/components/inventory/ColumnFilter";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Products") };

type SP = Record<string, string | undefined>;
type SortKey = "name" | "code" | "category" | "uom" | "price" | "stock";
/** Column filters (all work together, with the search box and the category tab). */
const FILTERS = ["code", "name", "category", "uom", "price", "priceMin", "priceMax", "stock", "status"] as const;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const sp = await searchParams;
  const query = productQueryFrom(sp);
  const { sort, dir } = query;
  const onlyActive = !query.statuses?.length || (query.statuses.length === 1 && query.statuses[0] === "active");
  const [list, categories] = await Promise.all([listProducts(query), listCategories()]);
  const catOptions = categories.map((c) => ({ _id: c._id, name: c.name, tracksStock: c.tracksStock, active: c.active }));
  const active = FILTERS.filter((k) => sp[k]).length + (sp.q ? 1 : 0);

  const href = (patch: SP) => {
    const q = new URLSearchParams(Object.entries({ ...sp, page: undefined, ...patch } as SP).filter((e): e is [string, string] => !!e[1]));
    return `/inventory/products${q.size ? `?${q}` : ""}`;
  };
  // Clear: every filter, the category tab (same "category" filter) and the search; the sort order stays.
  const clearHref = href(Object.fromEntries([...FILTERS, "q"].map((k) => [k, ""])) as SP);
  const tab = (label: string, id: string | undefined, n: number) => {
    const on = (sp.category ?? undefined) === id;
    return (
      <Link
        key={label}
        href={href({ category: id ?? "" })}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${on ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}
      >
        {label} <span className={`tabular-nums ${on ? "opacity-70" : "text-ink-faint"}`}>{n}</span>
      </Link>
    );
  };
  /** Column heading: click the name to sort, the funnel to filter. */
  const head = (label: string, key: SortKey | null, filter: ReactNode, num = false) => {
    const on = key !== null && sort === key;
    const Icon = dir === "desc" ? ArrowDown : ArrowUp;
    return (
      <th className={num ? table.thNum : table.th} aria-sort={on ? (dir === "desc" ? "descending" : "ascending") : undefined}>
        <span className={`inline-flex items-center gap-1 ${num ? "flex-row-reverse" : ""}`}>
          {key ? (
            <Link href={href({ sort: key, dir: on && dir === "asc" ? "desc" : "asc" })} className={`inline-flex items-center gap-1 hover:text-ink ${on ? "text-ink" : ""}`}>
              {label}
              {on && <Icon className="size-3" />}
            </Link>
          ) : (
            label
          )}
          {filter}
        </span>
      </th>
    );
  };
  // Tabs: every active category, plus switched-off ones that still match something.
  const tabs = categories.filter((c) => c.active || list.counts[c._id]);

  return (
    <div className="animate-rise">
      <PageHeader
        title="Products"
        subtitle={`${list.total} ${onlyActive ? "active " : ""}product${list.total === 1 ? "" : "s"}${active ? " matching the filters" : ""}`}
        actions={
          <>
            <a href="/api/v1/inventory/export" className={btn.secondary}>
              <Download className="size-4" /> Export to Excel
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
          {tabs.map((c) => tab(c.name, c._id, list.counts[c._id] ?? 0))}
        </div>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/products">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {Object.entries(sp)
              .filter(([k, v]) => v && k !== "q" && k !== "page")
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <input name="q" defaultValue={sp.q} placeholder="Search everything (name, code, category)" className={`${field.input} pl-9`} />
          </form>
          {active > 0 && (
            <Link href={clearHref} className={btn.ghost}>
              <X className="size-3.5" /> Clear {active} filter{active === 1 ? "" : "s"}
            </Link>
          )}
        </div>

        {list.all === 0 && !active && !sp.category ? (
          <EmptyState icon={PackageSearch} title="No products yet">
            {canManage ? (
              <>
                <Link href="/inventory/import" className="font-semibold text-brand hover:underline">
                  Import your product sheet
                </Link>{" "}
                or add products one by one.
              </>
            ) : (
              "Products show here once they are added."
            )}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  {head("Code", "code", <ColumnFilter title="Code" boxes={[{ param: "code", label: "Code contains", placeholder: "e.g. PRD-01" }]} />)}
                  {head("Product", "name", <ColumnFilter title="Product" boxes={[{ param: "name", label: "Name contains", placeholder: "e.g. pulley or 32x14" }]} />)}
                  {head("Category", "category", <ColumnFilter title="Category" param="category" options={categories.map((c) => ({ value: c._id, label: c.active ? c.name : `${c.name} (inactive)` }))} />)}
                  {head("Unit", "uom", <ColumnFilter title="Unit" param="uom" options={UOMS.map((u) => ({ value: u, label: u }))} />)}
                  {COMPANY.productSizeWeight && <th className={table.th}>Size (MM)</th>}
                  {COMPANY.productSizeWeight && <th className={table.thNum}>Weight</th>}
                  {head(
                    "Sale price",
                    "price",
                    <ColumnFilter
                      title="Sale price"
                      param="price"
                      options={[
                        { value: "set", label: "Price set" },
                        { value: "unset", label: "₹0 (not set yet)" },
                      ]}
                      boxes={[
                        { param: "priceMin", label: "From ₹", type: "number", placeholder: "0" },
                        { param: "priceMax", label: "Up to ₹", type: "number", placeholder: "any" },
                      ]}
                    />,
                    true,
                  )}
                  {head(
                    "Available stock",
                    "stock",
                    <ColumnFilter
                      title="Stock"
                      param="stock"
                      options={[
                        { value: "in", label: "In stock" },
                        { value: "critical", label: "Critical" },
                        { value: "low", label: "Below minimum" },
                        { value: "zero", label: "Out of stock" },
                        { value: "over", label: "Above maximum" },
                        { value: "none", label: "Stock not tracked" },
                      ]}
                    />,
                    true,
                  )}
                  {head(
                    "Status",
                    null,
                    <ColumnFilter
                      title="Status"
                      param="status"
                      defaults={["active"]}
                      options={[
                        { value: "active", label: "Active" },
                        { value: "inactive", label: "Inactive" },
                      ]}
                    />,
                  )}
                  <th className={table.th} aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {list.rows.length === 0 && (
                  <tr>
                    <td colSpan={COMPANY.productSizeWeight ? 10 : 8} className="px-4 py-12 text-center text-sm text-ink-faint">
                      No products match these filters.
                    </td>
                  </tr>
                )}
                {list.rows.map((p) => {
                  const status = stockStatus(p);
                  const low = p.tracksStock && (status === "critical" || status === "low");
                  return (
                    <tr key={p._id} className={table.row}>
                      <td className={`${table.td} tabular-nums`}>{p.code}</td>
                      <td className={`${table.tdStrong} max-w-[22rem] truncate`} title={p.name}>
                        <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                          {p.name}
                        </Link>
                      </td>
                      <td className={table.td}>{p.categoryName}</td>
                      <td className={table.td}>{p.uom ?? <span className="text-ink-faint">—</span>}</td>
                      {COMPANY.productSizeWeight && <td className={table.td}>{p.size ?? <span className="text-ink-faint">—</span>}</td>}
                      {COMPANY.productSizeWeight && <td className={table.num}>{p.weight ?? <span className="text-ink-faint">—</span>}</td>}
                      <td className={table.num}>{p.salePrice ? `₹${p.salePrice.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : <span className="text-ink-faint">₹0</span>}</td>
                      <td className={table.num}>
                        {p.tracksStock ? (
                          <span className={low ? "font-semibold text-red-600" : p.stockQty ? "" : "text-ink-faint"} title={low ? STOCK_STATUS_LABEL[status] : undefined}>
                            {fmtQty(p.stockQty)}
                          </span>
                        ) : (
                          <span className="text-ink-faint" title={`Stock is not tracked for ${p.categoryName}`}>
                            —
                          </span>
                        )}
                      </td>
                      <td className={table.td}>{p.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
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
