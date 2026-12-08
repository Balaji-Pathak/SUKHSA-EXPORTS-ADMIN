import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Boxes, CheckCircle2, IndianRupee, Warehouse } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { ApiError } from "@/lib/api/errors";
import { getProduct, listCategories, listMovements, productView } from "@/lib/services/inventory";
import { MOVEMENT_LABEL, TYPE_LABEL, TYPE_TONE, fmtQty, isStocked } from "@/lib/inventory/catalog";
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatCard, table } from "@/components/ui/ui";
import { EditProductButton } from "@/components/inventory/ProductForm";
import { ProductStatusActions, StockDialog } from "@/components/inventory/InventoryActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Product") };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  let doc;
  try {
    doc = await getProduct(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const p = productView(doc);
  const stocked = isStocked(p.type);
  const [categories, moves] = await Promise.all([listCategories(), stocked ? listMovements({ productId: id, perPage: 20 }) : null]);
  const low = stocked && p.reorderLevel !== null && p.stockQty <= p.reorderLevel;

  return (
    <div className="animate-rise">
      <Link href="/inventory/products" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> All Products
      </Link>
      {sp.added && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-brand-soft px-4 py-3 text-sm font-semibold text-brand">
          <CheckCircle2 className="size-4" /> Product added as {p.code}.{stocked && canManage ? " Set its opening stock with Change stock." : ""}
        </div>
      )}
      <PageHeader
        title={p.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums">{p.code}</span>·<span>{p.categoryName}</span>
            <Badge tone={TYPE_TONE[p.type]}>{TYPE_LABEL[p.type]}</Badge>
            {p.active ? <Badge tone="green">Active</Badge> : <Badge>Switched off</Badge>}
          </span>
        }
        actions={
          canManage ? (
            <>
              {stocked && p.active && <StockDialog product={p} hasHistory={(moves?.total ?? 0) > 0} />}
              <EditProductButton categories={categories.map((c) => ({ _id: c._id, name: c.name, defaultType: c.defaultType, active: c.active }))} product={p} />
              <ProductStatusActions id={p._id} name={p.name} active={p.active} canDelete={!moves?.total} />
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
              {canManage ? "Use Change stock to enter the opening stock." : "The stock is 0 until Admin enters it."}
            </EmptyState>
          ) : (
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>When</th>
                    <th className={table.th}>Change</th>
                    <th className={table.thNum}>Qty</th>
                    <th className={table.thNum}>Stock after</th>
                    <th className={table.th}>Reason</th>
                    <th className={table.th}>By</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.rows.map((m) => (
                    <tr key={m._id} className={table.row}>
                      <td className={table.td}>{when(m.at)}</td>
                      <td className={table.td}>{MOVEMENT_LABEL[m.kind]}</td>
                      <td className={`${table.num} ${m.qty < 0 ? "text-red-600!" : "text-brand!"}`}>
                        {m.qty > 0 ? "+" : ""}
                        {fmtQty(m.qty)}
                      </td>
                      <td className={table.num}>{fmtQty(m.balance)}</td>
                      <td className={`${table.td} max-w-xs truncate`} title={m.note}>
                        {m.note || "—"}
                      </td>
                      <td className={table.td}>{m.by}</td>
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
