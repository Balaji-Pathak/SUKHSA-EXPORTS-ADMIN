import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { LeavesPage, type LeaveSearch } from "@/components/hr/LeavesPage";

export const metadata: Metadata = { title: pageTitle("Leaves") };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<LeaveSearch> }) {
  return <LeavesPage sp={await searchParams} base="/supervisor/leaves" />;
}
