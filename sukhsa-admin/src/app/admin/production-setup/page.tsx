import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageTitle } from "@/lib/company";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { cycleJobs, listCycleTimes } from "@/lib/services/cycle-times";
import { listWorkOptions } from "@/lib/services/work-options";
import { listEmployees } from "@/lib/services/employees";
import { PageHeader } from "@/components/ui/ui";
import { CycleTimesPanel } from "@/components/worklog/CycleTimesPanel";

export const metadata: Metadata = { title: pageTitle("Production Setup") };
export const dynamic = "force-dynamic";

/** Production Setup (Sukhsa only): Daily Production's departments, operations, Chakki parts and their cycle times. */
export default async function Page() {
  if (!WORK_MANAGEMENT) notFound();
  const [rules, employees, added] = await Promise.all([listCycleTimes(), listEmployees({ active: true }), listWorkOptions()]);
  return (
    <div className="animate-rise">
      <PageHeader title="Production Setup" subtitle="Departments, operations, Chakki parts and their cycle times. Daily Production uses these lists, and the cycle times for each employee's efficiency." />
      <CycleTimesPanel rules={rules} jobs={cycleJobs()} added={added} employees={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode })).sort((a, b) => a.name.localeCompare(b.name))} />
    </div>
  );
}
