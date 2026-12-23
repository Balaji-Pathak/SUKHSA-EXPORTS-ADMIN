import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { ProductionCostPage } from "@/components/production/ProductionCostPage";

export const metadata: Metadata = { title: pageTitle("Daily Production") };
export const dynamic = "force-dynamic";

/** Production cost (Sarvottam only): stones made, their weight and the workers' cost. */
export default function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  return <ProductionCostPage basePath="/supervisor/production-cost" searchParams={searchParams} />;
}
