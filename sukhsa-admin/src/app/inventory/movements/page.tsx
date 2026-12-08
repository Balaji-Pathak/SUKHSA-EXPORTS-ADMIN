import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeftRight, Search } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_ROLES } from "@/lib/access";
import { listMovements } from "@/lib/services/inventory";
import { MOVEMENT_KINDS, MOVEMENT_LABEL, fmtQty, type MovementKind } from "@/lib/inventory/catalog";
import { Card, EmptyState, PageHeader, Pagination, field, table } from "@/components/ui/ui";
import { FilterSelect } from "@/components/inventory/InventoryActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Stock Movements") };

type SP = { q?: string; kind?: string; productId?: string; page?: string };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

export default async function MovementsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRole(INVENTORY_ROLES);
  const sp = await searchParams;
  const kind = (MOVEMENT_KINDS as readonly string[]).includes(sp.kind ?? "") ? (sp.kind as MovementKind) : undefined;
  const list = await listMovements({ q: sp.q, kind, productId: sp.productId, page: Number(sp.page) || 1 });

  return (
    <div className="animate-rise">
      <PageHeader title="Stock Movements" subtitle="Every change to stock, newest first. Movements can't be edited or deleted: a mistake is corrected with a new change." />
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between">
          <form className="relative w-full lg:max-w-sm" action="/inventory/movements">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            {kind && <input type="hidden" name="kind" value={kind} />}
            {sp.productId && <input type="hidden" name="productId" value={sp.productId} />}
            <input name="q" defaultValue={sp.q} placeholder="Search product, code or reason" className={`${field.input} pl-9`} />
          </form>
          <div className="flex flex-wrap items-center gap-2">
            {sp.productId && (
              <Link href="/inventory/movements" className="text-xs font-semibold text-brand hover:underline">
                Show all products
              </Link>
            )}
            <FilterSelect name="kind" label="Kind of change" value={kind ?? ""} options={[{ value: "", label: "All changes" }, ...MOVEMENT_KINDS.map((k) => ({ value: k, label: MOVEMENT_LABEL[k] }))]} />
          </div>
        </div>
        {list.rows.length === 0 ? (
          <EmptyState icon={ArrowLeftRight} title="No stock movements yet">
            Opening stock and adjustments appear here once they are entered (product page or Stock Levels → Adjust).
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>When</th>
                  <th className={table.th}>Product</th>
                  <th className={table.th}>Change</th>
                  <th className={table.thNum}>Qty</th>
                  <th className={table.thNum}>Stock after</th>
                  <th className={table.th}>Reason</th>
                  <th className={table.th}>By</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((m) => (
                  <tr key={m._id} className={table.row}>
                    <td className={table.td}>{when(m.at)}</td>
                    <td className={table.tdStrong}>
                      <Link href={`/inventory/products/${m.productId}`} className="hover:text-brand">
                        {m.productName}
                      </Link>
                      <span className="font-normal text-ink-faint"> · {m.productCode}</span>
                    </td>
                    <td className={table.td}>{MOVEMENT_LABEL[m.kind]}</td>
                    <td className={`${table.num} ${m.qty < 0 ? "text-red-600!" : "text-brand!"}`}>
                      {m.qty > 0 ? "+" : ""}
                      {fmtQty(m.qty)} <span className="text-xs text-ink-faint">{m.uom}</span>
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
        {list.pages > 1 && (
          <div className="border-t border-line p-4">
            <Pagination page={list.page} pages={list.pages} basePath="/inventory/movements" params={{ ...sp, page: undefined }} />
          </div>
        )}
      </Card>
    </div>
  );
}
