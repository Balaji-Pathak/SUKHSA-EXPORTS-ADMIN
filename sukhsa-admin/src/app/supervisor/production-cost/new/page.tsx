import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { ProductionCostEntryPage } from "@/components/production/ProductionCostPage";

export const metadata: Metadata = { title: pageTitle("Add production") };
export const dynamic = "force-dynamic";

/** Add production (Sarvottam only): stones made in a table, employees and hours. */
export default function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  return <ProductionCostEntryPage basePath="/supervisor/production-cost" searchParams={searchParams} />;
}
