import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageTitle } from "@/lib/company";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { cycleJobs, listCycleTimes } from "@/lib/services/cycle-times";
import { listEmployees } from "@/lib/services/employees";
import { PageHeader } from "@/components/ui/ui";
import { CycleTimesPanel } from "@/components/worklog/CycleTimesPanel";

export const metadata: Metadata = { title: pageTitle("Cycle Times") };
export const dynamic = "force-dynamic";

/** Cycle Times (Sukhsa only): standard time per piece / ton of each Daily Production job, for efficiency. */
export default async function Page() {
  if (!WORK_MANAGEMENT) notFound();
  const [rules, employees] = await Promise.all([listCycleTimes(), listEmployees({ active: true })]);
  return (
    <div className="animate-rise">
      <PageHeader title="Cycle Times" subtitle="The standard time for one piece of each job. Daily Production uses it to show each employee's efficiency." />
      <CycleTimesPanel rules={rules} jobs={cycleJobs()} employees={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode })).sort((a, b) => a.name.localeCompare(b.name))} />
    </div>
  );
}
