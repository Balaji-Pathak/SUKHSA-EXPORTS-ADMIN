import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Boxes, CheckCircle2, IndianRupee, Warehouse } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES, STOCK_EDIT_ROLES } from "@/lib/access";
import { ApiError } from "@/lib/api/errors";
import { getProduct, listCategories, listMovements, productView } from "@/lib/services/inventory";
import { fmtQty } from "@/lib/inventory/catalog";
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatCard, table } from "@/components/ui/ui";
import { EditProductButton } from "@/components/inventory/ProductForm";
import { ProductStatusActions } from "@/components/inventory/InventoryActions";
import { MovementActions, StockEntryButton } from "@/components/inventory/StockEntry";
import { pageTitle } from "@/lib/company";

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
  const [categories, moves] = await Promise.all([listCategories(), stocked ? listMovements({ productId: id, perPage: 20 }) : null]);
  const low = stocked && p.reorderLevel !== null && p.stockQty <= p.reorderLevel;

  return (
    <div className="animate-rise">
      <Link href="/inventory/products" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> All Products
      </Link>
      {sp.added && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-brand-soft px-4 py-3 text-sm font-semibold text-brand">
          <CheckCircle2 className="size-4" /> Product added as {p.code}.{stocked && canStock ? " Record its stock with IN / OUT." : ""}
        </div>
      )}
      <PageHeader
        title={p.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{p.code}</span>·<span>{p.categoryName}</span>
            {!stocked && <Badge>No stock</Badge>}
            {p.active ? <Badge tone="green">Active</Badge> : <Badge>Switched off</Badge>}
          </span>
        }
        actions={
          canManage || canStock ? (
            <>
              {canStock && stocked && p.active && <StockEntryButton product={p} />}
              {canManage && <EditProductButton categories={categories.map((c) => ({ _id: c._id, name: c.name, tracksStock: c.tracksStock, active: c.active }))} product={p} />}
              {canManage && <ProductStatusActions id={p._id} name={p.name} active={p.active} canDelete={!moves?.total} />}
            </>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Warehouse}
          label="In stock"
          tone={low ? "red" : "brand"}
          value={stocked ? `${fmtQty(p.stockQty)} ${p.uom}` : "—"}
          hint={stocked ? (p.reorderLevel !== null ? `${low ? "Low: " : ""}reorder at ${fmtQty(p.reorderLevel)} ${p.uom}` : "No reorder level set") : "Services and non-inventory items keep no stock"}
        />
        <StatCard icon={IndianRupee} label={`Sale price / ${p.uom}`} tone="accent" value={p.salePrice ? rupees(p.salePrice) : "₹0"} hint={p.salePrice ? undefined : "Not set yet"} />
        <StatCard icon={Boxes} label="Stock value (at sale price)" tone="ink" value={stocked ? rupees(Math.round(p.stockQty * p.salePrice)) : "—"} hint={`Unit: ${p.uom}`} />
      </div>

      {p.description && (
        <Card className="mt-6 p-5 text-sm text-ink-soft">
          <div className="mb-1 font-bold text-ink">Description</div>
          {p.description}
        </Card>
      )}

      {stocked && (
        <Card className="mt-6">
          <CardHeader
            title="Stock movements"
            action={
              moves && moves.total > 20 ? (
                <Link href={`/inventory/movements?productId=${p._id}`} className="text-xs font-semibold text-brand hover:underline">
                  All {moves.total} →
                </Link>
              ) : undefined
            }
          />
          {!moves?.rows.length ? (
            <EmptyState icon={ArrowLeftRight} title="No stock changes yet">
              {canStock ? "Use Record IN / OUT to add or take out stock." : "Every IN and OUT shows here once it is recorded."}
            </EmptyState>
          ) : (
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>When</th>
                    <th className={table.th}>IN / OUT</th>
                    <th className={table.thNum}>Qty</th>
                    <th className={table.th}>By</th>
                    {canStock && <th className={table.th} aria-label="Actions" />}
                  </tr>
                </thead>
                <tbody>
                  {moves.rows.map((m) => (
                    <tr key={m._id} className={table.row}>
                      <td className={table.td}>{when(m.at)}</td>
                      <td className={table.td}>{m.kind === "in" ? <Badge tone="green">IN</Badge> : <Badge tone="red">OUT</Badge>}</td>
                      <td className={`${table.num} font-semibold ${m.kind === "out" ? "text-red-600!" : "text-brand!"}`}>
                        {m.kind === "in" ? "+" : "−"}
                        {fmtQty(m.qty)}
                      </td>
                      <td className={table.td}>{m.by}</td>
                      {canStock && (
                        <td className={`${table.td} text-right`}>
                          <MovementActions movement={m} stockNow={p.stockQty} />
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
