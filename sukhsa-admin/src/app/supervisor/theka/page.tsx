import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { ThekaPage } from "@/components/theka/ThekaPage";

export const metadata: Metadata = { title: pageTitle("Theka work") };
export const dynamic = "force-dynamic";

/** Theka (contract) work: pieces x per-piece rate, by employee, for a day or a whole month. */
export default function Page({ searchParams }: { searchParams: Promise<{ month?: string; employee?: string }> }) {
  return <ThekaPage basePath="/supervisor/theka" searchParams={searchParams} />;
}
