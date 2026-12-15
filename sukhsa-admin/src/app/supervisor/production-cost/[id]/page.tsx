import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { ProductionCostEntryPage } from "@/components/production/ProductionCostPage";

export const metadata: Metadata = { title: pageTitle("Edit production") };
export const dynamic = "force-dynamic";

/** Edit one production entry (Sarvottam only). */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  return <ProductionCostEntryPage basePath="/supervisor/production-cost" id={id} searchParams={searchParams} />;
}
