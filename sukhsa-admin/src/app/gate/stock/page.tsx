import type { Metadata } from "next";
import { PackageOpen } from "lucide-react";
import { requireRole } from "@/lib/session";
import { STOCK_ENTRY_ROLES } from "@/lib/access";
import { listMovements, stockProducts } from "@/lib/services/inventory";
import { fmtQty } from "@/lib/inventory/catalog";
import { Card, CardHeader, EmptyState, table } from "@/components/ui/ui";
import { EntryBadge } from "@/components/inventory/StockUi";
import { StockEntryForm } from "@/components/inventory/StockEntry";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Record Stock") };
export const dynamic = "force-dynamic";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * The simple stock screen for guards (and anyone at the gate): pick a product, IN, OUT or Rejected, quantity, save.
 * Guards can only record; corrections are made by a Supervisor / Admin in Stock History.
 */
export default async function GateStockPage() {
  const user = await requireRole(STOCK_ENTRY_ROLES);
  const [products, mine] = await Promise.all([stockProducts(), listMovements({ byId: user.id, perPage: 15 })]);

  return (
    <div className="animate-rise mx-auto grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <Card className="p-5 sm:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight mb-5 text-ink">Record Stock</h1>
        <StockEntryForm products={products} big />
      </Card>
      <Card>
        <CardHeader title="Your entries" />
        {!mine.rows.length ? (
          <EmptyState icon={PackageOpen} title="No entries yet">
            What you save shows here. To correct one, tell your Supervisor.
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-0!`}>
              <thead>
                <tr>
                  <th className={table.th}>Date &amp; time</th>
                  <th className={table.th}>Product</th>
                  <th className={table.thNum}>Entry</th>
                </tr>
              </thead>
              <tbody>
                {mine.rows.map((m) => (
                  <tr key={m._id} className={table.row}>
                    <td className={`${table.td} whitespace-nowrap`}>{when(m.at)}</td>
                    <td className={`${table.tdStrong} max-w-[11rem] truncate whitespace-nowrap`} title={m.productName}>
                      {m.productName}
                    </td>
                    <td className={`${table.num} whitespace-nowrap font-semibold`}>
                      <EntryBadge m={m} /> {fmtQty(m.qty)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
