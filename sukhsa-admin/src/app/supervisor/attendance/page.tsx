import Link from "next/link";
import type { Metadata } from "next";
import { Lock, Users } from "lucide-react";
import { listEmployees } from "@/lib/services/employees";
import { getLock, STATUS_LABEL } from "@/lib/services/locks";
import { currentMonthIST, isValidMonth, monthLabel } from "@/lib/dates";
import { Card, EmptyState, MonthPicker, PageHeader, table } from "@/components/ui/ui";
import { FillAttendance } from "@/components/admin/FillAttendance";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Build attendance") };

/** Supervisors build a worker's month of attendance here. Same pop-up as Admin ; the worker's name opens their month. */
export default async function BuildAttendance({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  // Attendance can't be entered ahead of time, so a future month falls back to this one.
  const month = isValidMonth(sp.month) && sp.month <= currentMonthIST() ? sp.month : currentMonthIST();
  const [employees, lock] = await Promise.all([listEmployees({ active: true }), getLock(month)]);
  // Only these fields reach the browser. The rate is for the pop-up's Payable amount.
  const workers = employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate, breakMinutes: e.breakMinutes }));

  return (
    <div className="animate-rise">
      <PageHeader
        title="Build attendance"
        subtitle={`${monthLabel(month)} · choose a worker and fill their month`}
        actions={
          <>
            <MonthPicker month={month} basePath="/supervisor/attendance" />
            {!lock && workers.length > 0 && <FillAttendance employees={workers} defaultMonth={month} basePath="/supervisor" label="Build attendance" />}
          </>
        }
      />
      {lock && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-soft">
          <Lock className="size-4 shrink-0" /> {monthLabel(month)} payroll is {STATUS_LABEL[lock.status].toLowerCase()}, so its attendance can&apos;t be changed. Ask Admin if something must change.
        </div>
      )}
      <Card>
        {employees.length === 0 ? (
          <EmptyState icon={Users} title="No active workers" />
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[520px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Code</th>
                  <th className={table.th}>Worker</th>
                  <th className={table.th}>Department</th>
                  <th className={table.th} aria-label="Build attendance" />
                </tr>
              </thead>
              <tbody>
                {employees.map((e, i) => (
                  <tr key={e._id} className={table.row}>
                    <td className={table.td}>{e.empCode}</td>
                    <td className={table.tdStrong}>
                      <Link href={`/supervisor/employees/${e._id}?month=${month}`} className="hover:text-brand">{e.name}</Link>
                    </td>
                    <td className={table.td}>{e.department || "—"}</td>
                    <td className={`${table.td} text-right`}>
                      {!lock && <FillAttendance employees={[workers[i]]} employeeId={e._id} defaultMonth={month} basePath="/supervisor" label="Build attendance" compact />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
