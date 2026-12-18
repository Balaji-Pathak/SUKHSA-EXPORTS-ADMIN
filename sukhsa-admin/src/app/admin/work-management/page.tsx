import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { WorkLogPage } from "@/components/worklog/WorkLogPage";

export const metadata: Metadata = { title: pageTitle("Daily Production") };
export const dynamic = "force-dynamic";

/** Work Management (Sukhsa only): daily work per department, employee, quantity and hours. */
export default function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  return <WorkLogPage basePath="/admin/work-management" searchParams={searchParams} />;
}
