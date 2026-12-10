import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { ApiError } from "@/lib/api/errors";
import { getEmployee } from "@/lib/services/employees";
import { employeeSheet } from "@/lib/services/employee-sheet";
import { currentMonthIST, isValidMonth, monthLabel } from "@/lib/dates";
import { MonthPicker } from "@/components/ui/ui";
import { ProfileCard } from "@/components/admin/EmployeeProfile";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Employee") };

/** One worker for supervisors: who they are and their attendance totals. No pay, PF / ESI, bank or personal details. */
export default async function SupervisorEmployee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [e, sheet] = await Promise.all([getEmployee(id), employeeSheet(id, month)]).catch((err) => {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  });
  const m = sheet.summary;

  return (
    <div className="animate-rise space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/supervisor/attendance?month=${month}`} className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft hover:text-brand">
          <ArrowLeft className="size-4" /> Attendance
        </Link>
        <MonthPicker month={month} basePath={`/supervisor/employees/${id}`} />
      </div>
      <ProfileCard
        e={e}
        facts={[
          { label: `Present · ${monthLabel(month)}`, value: m?.presentDays ?? 0 },
          { label: "Hours worked", value: `${(m?.workingHours ?? 0).toFixed(2)}h` },
          { label: "Theka hours", value: `${(m?.thekaHours ?? 0).toFixed(2)}h` },
          { label: "Break", value: `${e.breakMinutes} min` },
        ]}
      />
    </div>
  );
}
