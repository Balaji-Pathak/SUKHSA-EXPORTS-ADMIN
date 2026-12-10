import Link from "next/link";
import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { listAttendance } from "@/lib/services/attendance";
import { listEmployees } from "@/lib/services/employees";
import { thekaByDay } from "@/lib/services/theka";
import { dayPaidMinutes } from "@/lib/payroll";
import { currentMonthIST, dayLabel, fmtMinutes, isValidMonth, monthLabel } from "@/lib/dates";
import { Badge, Card, EmptyState, MonthPicker, PageHeader, table } from "@/components/ui/ui";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Attendance") };

/** Read-only attendance of all workers for supervisors (no pay information). */
export default async function TeamAttendance({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [records, employees, dayTheka] = await Promise.all([listAttendance({ month }), listEmployees({}), thekaByDay({ month })]);
  const names = new Map(employees.map((e) => [e._id, e.name]));

  return (
    <div className="animate-rise">
      <PageHeader title="Attendance" subtitle={`${monthLabel(month)} · ${records.length} records`} actions={<MonthPicker month={month} basePath="/supervisor/attendance" />} />
      <Card>
        {records.length === 0 ? (
          <EmptyState icon={CalendarCheck} title="No attendance this month" />
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[900px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Date</th>
                  <th className={table.th}>Worker</th>
                  <th className={table.th}>In</th>
                  <th className={table.th}>Out</th>
                  <th className={table.thNum}>Away</th>
                  <th className={table.thNum}>Worked</th>
                  <th className={table.thNum} title="Theka hours recorded for the day">Theka</th>
                  <th className={table.thNum} title="Worked − Theka">Normal hrs</th>
                  <th className={table.thNum}>P</th>
                  <th className={table.th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r._id} className={table.row}>
                    <td className={table.td}>{dayLabel(r.date)}</td>
                    <td className={table.tdStrong}><Link href={`/supervisor/employees/${r.employeeId}?month=${r.month}`} className="hover:text-brand">{names.get(r.employeeId) ?? r.empCode}</Link> <span className="font-normal text-ink-faint">· {r.empCode}</span></td>
                    <td className={table.td}>{r.inTime}{r.calc?.inUsed && r.calc.inUsed !== r.inTime && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {r.calc.inUsed}</span>}</td>
                    <td className={table.td}>{r.outTime ?? "—"}{r.calc?.outUsed && r.calc.outUsed !== r.outTime && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {r.calc.outUsed}</span>}</td>
                    <td className={table.num}>{r.pausedSeconds ? fmtMinutes(Math.round(r.pausedSeconds / 60)) : "—"}</td>
                    <td className={table.num}>{r.calc ? fmtMinutes(r.calc.netMinutes) : "—"}</td>
                    <td className={table.num}>{dayTheka.get(`${r.employeeId}|${r.date}`) ? <span className="text-red-600">{fmtMinutes(dayTheka.get(`${r.employeeId}|${r.date}`)!)}</span> : "—"}</td>
                    <td className={table.num}>{r.calc ? fmtMinutes(dayPaidMinutes(r.calc.netMinutes, r.calc.hMinutes, dayTheka.get(`${r.employeeId}|${r.date}`) ?? 0)) : "—"}</td>
                    <td className={table.num}>{r.calc?.presentDays ?? "—"}</td>
                    <td className={table.td}>
                      {!r.outTime ? <Badge tone="blue">Inside</Badge> : r.calc?.presentDays ? <Badge tone="green">Present</Badge> : <Badge tone="amber">Short</Badge>}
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
