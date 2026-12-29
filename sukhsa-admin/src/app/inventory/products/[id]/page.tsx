import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowDownToLine, ArrowLeft, Boxes, CheckCircle2, History, IndianRupee, Warehouse } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES, STOCK_EDIT_ROLES } from "@/lib/access";
import { ApiError } from "@/lib/api/errors";
import { getProduct, listCategories, listMovements, productView, rejectedTotal } from "@/lib/services/inventory";
import { fmtQty } from "@/lib/inventory/catalog";
import { todayIST } from "@/lib/dates";
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatCard, btn, table } from "@/components/ui/ui";
import { EditProductButton } from "@/components/inventory/ProductForm";
import { ProductStatusActions } from "@/components/inventory/InventoryActions";
import { OrderCheck } from "@/components/inventory/OrderCheck";
import { DispatchNote, EntryBadge, StockChange, StockStatusBadge } from "@/components/inventory/StockUi";
import { MovementActions, StockEntryButton } from "@/components/inventory/StockEntry";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Product") };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const canStock = STOCK_EDIT_ROLES.includes(user.role);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  let doc;
  try {
    doc = await getProduct(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const p = productView(doc);
  const stocked = p.tracksStock;
  const [categories, moves, rejected] = await Promise.all([listCategories(), stocked ? listMovements({ productId: id, perPage: 20 }) : null, stocked ? rejectedTotal(id) : 0]);
  const critical = stocked && p.criticalStock !== null && p.stockQty < p.criticalStock;
  const level = (v: number | null, unit = p.uom ?? "") => (v === null ? <span className="font-medium text-ink-faint">Not set</span> : `${fmtQty(v)} ${unit}`.trim());

  return (
    <div className="animate-rise">
      <Link href="/inventory/products" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Products
      </Link>
      {sp.added && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-brand-soft px-4 py-3 text-sm font-semibold text-brand">
          <CheckCircle2 className="size-4" /> Product added as {p.code}.{stocked && canStock ? " Now record its stock." : ""}
        </div>
      )}
      <PageHeader
        title={p.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{p.code}</span>·<span>{p.categoryName}</span>
            {COMPANY.productSizeWeight && (
              <>
                ·<span>Size {p.size ?? "—"}</span>·<span className="tabular-nums">Weight {p.weight ?? "—"}</span>
              </>
            )}
            {!stocked && <Badge>Stock not tracked</Badge>}
            {stocked && <StockStatusBadge p={p} />}
            {!p.active && <Badge>Inactive</Badge>}
          </span>
        }
        actions={
          canManage || canStock ? (
            <>
              {canStock && stocked && p.active && (
                <>
                  <Link href={`/inventory/record?q=${encodeURIComponent(p.code)}`} className={btn.secondary}>
                    <ArrowDownToLine className="size-4" /> Record stock
                  </Link>
                  <StockEntryButton product={p} initialKind="rejected" />
                </>
              )}
              {canManage && <EditProductButton categories={categories.map((c) => ({ _id: c._id, name: c.name, tracksStock: c.tracksStock, active: c.active }))} product={p} />}
              {canManage && <ProductStatusActions id={p._id} name={p.name} active={p.active} canDelete={!moves?.total} />}
            </>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Warehouse}
          label="Available stock"
          tone={critical ? "red" : "brand"}
          value={stocked ? `${fmtQty(p.stockQty)} ${p.uom ?? ""}`.trim() : "—"}
          hint={stocked ? (rejected ? `Usable pieces only · ${fmtQty(rejected)} rejected so far` : "Usable pieces only") : "Stock is not tracked for this category"}
        />
        <StatCard icon={IndianRupee} label="Sale price" tone="accent" value={p.salePrice ? rupees(p.salePrice) : "₹0"} hint={p.salePrice ? undefined : "Not set yet"} />
        <StatCard icon={Boxes} label="Stock value (at sale price)" tone="ink" value={stocked ? rupees(Math.round(p.stockQty * p.salePrice)) : "—"} />
      </div>

      {stocked && (
        <Card className="mt-6 overflow-hidden">
          <CardHeader title="Stock levels" />
          <dl className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
            {(
              [
                ["Critical", level(p.criticalStock)],
                ["Minimum", level(p.minStock)],
                ["Maximum", level(p.maxStock)],
                ["Lead time", level(p.leadTimeDays, p.leadTimeDays === 1 ? "day" : "days")],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="bg-surface px-5 py-4">
                <dt className="text-xs text-ink-faint">{k}</dt>
                <dd className="mt-1 font-bold text-ink tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}

      {stocked && canManage && p.active && (
        <Card className="mt-6">
          <CardHeader title="Can we supply an order?" />
          <OrderCheck stockQty={p.stockQty} leadTimeDays={p.leadTimeDays} uom={p.uom} today={todayIST()} />
        </Card>
      )}

      {p.description && (
        <Card className="mt-6 p-5 text-sm text-ink-soft">
          <div className="mb-1 font-bold text-ink">Description</div>
          {p.description}
        </Card>
      )}

      {stocked && (
        <Card className="mt-6">
          <CardHeader
            title="Stock history"
            action={
              moves && moves.total > 20 ? (
                <Link href={`/inventory/movements?productId=${p._id}`} className="text-xs font-semibold text-brand hover:underline">
                  All {moves.total} →
                </Link>
              ) : undefined
            }
          />
          {!moves?.rows.length ? (
            <EmptyState icon={History} title="No stock entries yet">
              {canStock ? "Use Record stock to add the first one." : "Entries show here once they are recorded."}
            </EmptyState>
          ) : (
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>Date &amp; time</th>
                    <th className={table.th}>Type</th>
                    <th className={table.thNum}>Quantity</th>
                    <th className={table.thNum}>Change in stock</th>
                    <th className={table.th}>Recorded by</th>
                    {canStock && <th className={table.th} aria-label="Actions" />}
                  </tr>
                </thead>
                <tbody>
                  {moves.rows.map((m) => (
                    <tr key={m._id} className={table.row}>
                      <td className={table.td}>{when(m.at)}</td>
                      <td className={table.td}><EntryBadge m={m} /><DispatchNote d={m.dispatch} orderNo={m.orderNo} poRef={m.poRef} inward={m.kind === "in"} />{m.reason && <div className="mt-0.5 text-xs text-ink-faint">{m.reason}</div>}</td>
                      <td className={`${table.num} ${m.cancelled ? "line-through opacity-60" : ""}`}>{fmtQty(m.qty)}</td>
                      <td className={table.num}><StockChange m={m} /></td>
                      <td className={table.td}>{m.by}</td>
                      {canStock && (
                        <td className={`${table.td} text-right`}>
                          <MovementActions movement={m} stockNow={p.stockQty} canManage={canManage} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      <p className="mt-4 text-xs text-ink-faint">Last changed {when(p.updatedAt)} · {p.source === "import" ? "Imported from a sheet" : "Added by hand"}</p>
    </div>
  );
}
