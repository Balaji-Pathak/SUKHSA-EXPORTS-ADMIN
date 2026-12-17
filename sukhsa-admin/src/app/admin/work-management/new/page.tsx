import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { WorkLogEntryPage } from "@/components/worklog/WorkLogPage";

export const metadata: Metadata = { title: pageTitle("Add work") };
export const dynamic = "force-dynamic";

/** Add work (Sukhsa only). */
export default function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  return <WorkLogEntryPage basePath="/admin/work-management" searchParams={searchParams} />;
}
