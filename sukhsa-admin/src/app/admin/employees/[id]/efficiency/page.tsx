import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { pageTitle } from "@/lib/company";
import { currentMonthIST, isValidMonth, todayIST } from "@/lib/dates";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { getEmployee } from "@/lib/services/employees";
import { listWork, workView } from "@/lib/services/work-log";
import { listCycleTimes } from "@/lib/services/cycle-times";
import { loadWorkOptions } from "@/lib/services/work-options";
import { workShares } from "@/lib/cycle-times";
import { ApiError } from "@/lib/api/errors";
import { EmployeeEfficiency } from "@/components/worklog/EmployeeEfficiency";

export const metadata: Metadata = { title: pageTitle("Work efficiency") };
export const dynamic = "force-dynamic";

/** One employee's work efficiency (Sukhsa): a whole month, or one day of it. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string; date?: string }> }) {
  if (!WORK_MANAGEMENT) notFound();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  let e;
  try {
    e = await getEmployee(id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : null;
  const month = date ? date.slice(0, 7) : isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [entries, cycles, workOptions] = await Promise.all([listWork({ month }), listCycleTimes(), loadWorkOptions()]);
  const shares = workShares(cycles, entries.map(workView)).filter((s) => s.employeeId === id && (!date || s.date === date));
  return <EmployeeEfficiency employee={{ id, name: e.name, empCode: e.empCode, active: e.active }} month={month} date={date} today={todayIST()} shares={shares} workOptions={workOptions} />;
}
