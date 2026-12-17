import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { WorkLogEntryPage } from "@/components/worklog/WorkLogPage";

export const metadata: Metadata = { title: pageTitle("Edit work") };
export const dynamic = "force-dynamic";

/** Edit one Work Management entry (Sukhsa only). */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  return <WorkLogEntryPage basePath="/admin/work-management" id={id} searchParams={searchParams} />;
}
