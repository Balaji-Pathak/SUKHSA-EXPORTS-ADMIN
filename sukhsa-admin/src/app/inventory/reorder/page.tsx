import Link from "next/link";
import type { Metadata } from "next";
import { ShoppingCart } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { reorderList, stockSummary } from "@/lib/services/inventory";
import { fmtQty } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, table } from "@/components/ui/ui";
import { StockStatusBadge } from "@/components/inventory/StockUi";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("To Reorder") };

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** What to buy next: products below their minimum, how much, and when it would arrive if ordered today. */
export default async function ReorderPage() {
  await requireRole(INVENTORY_MANAGE_ROLES, ["reorder"]);
  const [rows, summary] = await Promise.all([reorderList(), stockSummary()]);
  const none = <span className="text-ink-faint">—</span>;
  return (
    <div className="animate-rise">
      <PageHeader title="To Reorder" subtitle="Products below their minimum stock, most urgent first. The order quantity fills them up to the maximum." />
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="Nothing to reorder">
            {summary.unset ? "No product with a minimum level is below it." : "Every product is at or above its minimum."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[900px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Status</th>
                  <th className={table.thNum}>Available</th>
                  <th className={table.thNum}>Minimum</th>
                  <th className={table.thNum}>Order quantity</th>
                  <th className={table.thNum}>Lead time</th>
                  <th className={table.th}>Arrives if ordered today</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p._id} className={table.row}>
                    <td className={table.tdStrong}>
                      <Link href={`/inventory/products/${p._id}`} className="hover:text-brand">
                        {p.name}
                      </Link>
                      <span className="font-normal text-ink-faint"> · {p.code}</span>
                    </td>
                    <td className={table.td}><StockStatusBadge p={p} /></td>
                    <td className={table.num}>{fmtQty(p.stockQty)}</td>
                    <td className={table.num}>{p.minStock === null ? none : fmtQty(p.minStock)}</td>
                    <td className={`${table.num} font-semibold`}>
                      {fmtQty(p.toOrder)} <span className="text-xs font-normal text-ink-faint">{p.uom}</span>
                    </td>
                    <td className={table.num}>{p.leadTimeDays === null ? none : `${p.leadTimeDays} day${p.leadTimeDays === 1 ? "" : "s"}`}</td>
                    <td className={table.td}>{p.arrival ? day(p.arrival) : "Set a lead time first"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {summary.unset > 0 && (
        <p className="mt-4 text-xs text-ink-faint">
          {summary.unset} of {summary.items} products have no minimum level, so they can&apos;t show here. Set it on the product, or for many at once: Products → Export to Excel, fill in the levels, then Import.
        </p>
      )}
    </div>
  );
}
