import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { STOCK_EDIT_ROLES } from "@/lib/access";
import { stockProducts } from "@/lib/services/inventory";
import { Card, PageHeader } from "@/components/ui/ui";
import { BulkStockEntry } from "@/components/inventory/BulkStock";
import { StockEntryButton } from "@/components/inventory/StockEntry";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Record Stock") };
export const dynamic = "force-dynamic";

/**
 * Record IN / OUT for many products in one go (category or search, a quantity per product, one save).
 * Rejected stock keeps its own form (button at the top). ?q= opens with a search, e.g. from a product page.
 */
export default async function RecordStockPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireRole(STOCK_EDIT_ROLES);
  const [{ q }, products] = await Promise.all([searchParams, stockProducts()]);
  return (
    <div className="animate-rise">
      <PageHeader
        title="Record Stock"
        subtitle="Choose IN or OUT, find the products by category or search, type each quantity and save them together."
        actions={<StockEntryButton products={products} initialKind="rejected" />}
      />
      <Card className="p-4 sm:p-5">
        <BulkStockEntry products={products} initialQuery={q ?? ""} canOrders />
      </Card>
    </div>
  );
}
