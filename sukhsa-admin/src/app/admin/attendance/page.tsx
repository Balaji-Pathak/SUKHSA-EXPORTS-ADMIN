import Link from "next/link";
import type { Metadata } from "next";
import { CalendarCheck, CalendarOff, Lock } from "lucide-react";
import { listAttendance } from "@/lib/services/attendance";
import { listEmployees } from "@/lib/services/employees";
import { getLock } from "@/lib/services/locks";
import { currentMonthIST, dayLabel, fmtMinutes, isValidMonth, monthLabel, todayIST } from "@/lib/dates";
import { Badge, Card, EmptyState, MonthPicker, PageHeader, field, table } from "@/components/ui/ui";
import { EditAttendance } from "@/components/admin/AttendanceDialog";
import { FillAttendance } from "@/components/admin/FillAttendance";
import { AttendanceSheets } from "@/components/admin/MonthSheets";
import { googleStatus } from "@/lib/services/google";
import { monthSheets } from "@/lib/sheets/google-sync";
import { pageTitle } from "@/lib/company";
import { thekaByDay } from "@/lib/services/theka";
import { FULL_DAY_MINUTES, dayPaidMinutes } from "@/lib/payroll";
import { leaveByDay } from "@/lib/services/leaves";
import { LEAVE_TYPES, daysText, rangeText } from "@/lib/leave";

export const metadata: Metadata = { title: pageTitle("Attendance", " Admin") };

type SP = { month?: string; employeeId?: string; status?: string };
const STATUSES = { open: "Inside / no Out", completed: "Present", short_shift: "Short shift", overtime: "Over time", sunday: "Sunday" } as const;
/** Over time: on a weekday the hours worked (Net) beyond 8h; on a Sunday all hours worked. */
const otOf = (r: { calc?: { netMinutes: number; isSunday?: boolean } | null }) => (r.calc?.isSunday ? (r.calc.netMinutes ?? 0) : Math.max(0, (r.calc?.netMinutes ?? 0) - FULL_DAY_MINUTES));

export default async function AttendancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const status = sp.status && sp.status in STATUSES ? (sp.status as keyof typeof STATUSES) : undefined;
  // "Open shifts" from the Overview alert look across all months.
  const month = isValidMonth(sp.month) ? sp.month : status === "open" ? undefined : currentMonthIST();
  const [records, employees, lock, google, sheets, dayTheka, onLeave] = await Promise.all([
    listAttendance({ month, employeeId: sp.employeeId || undefined, status }),
    listEmployees({}),
    month ? getLock(month) : Promise.resolve(null),
    googleStatus(),
    monthSheets(month ?? currentMonthIST()),
    thekaByDay({ month }),
    month ? leaveByDay(month, sp.employeeId || undefined).then((r) => r.leaves) : Promise.resolve([]),
  ]);
  const thekaOf = (r: { employeeId: string; date: string }) => dayTheka.get(`${r.employeeId}|${r.date}`) ?? 0;
  const iso = (l: { url: string; syncedAt: Date } | null) => (l ? { url: l.url, syncedAt: new Date(l.syncedAt).toISOString() } : null);
  const names = new Map(employees.map((e) => [e._id, e.name]));
  const pickerMonth = month ?? currentMonthIST();
  const today = todayIST();

  const totals = records.reduce(
    (t, r) => ({ net: t.net + (r.calc?.netMinutes ?? 0), p: t.p + (r.calc?.presentDays ?? 0), h: t.h + (r.calc?.hMinutes ?? 0), th: t.th + thekaOf(r), ot: t.ot + otOf(r) }),
    { net: 0, p: 0, h: 0, th: 0, ot: 0 },
  );
  const showOt = status === "overtime" || status === "sunday";
  const otPeople = new Set(records.map((r) => r.employeeId)).size;

  return (
    <div className="animate-rise">
      <PageHeader
        title="Attendance"
        subtitle={month ? `${monthLabel(month)} · ${records.length} records` : `${records.length} open shifts across all months`}
        actions={
          <>
            <MonthPicker month={pickerMonth} basePath="/admin/attendance" params={{ employeeId: sp.employeeId, status }} />
            <AttendanceSheets
              month={pickerMonth}
              monthName={monthLabel(pickerMonth)}
              connected={google.connected}
              frozen={!!lock}
              links={{ "attendance-permanent": iso(sheets["attendance-permanent"]), "attendance-temporary": iso(sheets["attendance-temporary"]), payroll: iso(sheets.payroll) }}
            />
            {!lock && (
              <FillAttendance
                employees={employees.filter((e) => e.active).map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate, breakMinutes: e.breakMinutes }))}
                employeeId={sp.employeeId || undefined}
                defaultMonth={pickerMonth}
              />
            )}
          </>
        }
      />

      {lock && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-soft">
          <Lock className="size-4" /> {monthLabel(month!)} payroll is {lock.status === "submitted" ? "waiting for the CEO&apos;s approval" : lock.status}. Records can&apos;t be changed until it is sent back or reopened.
        </div>
      )}

      {/* Approved leave of the month (HR › Leaves): these days are L, not absent. */}
      {onLeave.length > 0 && month && (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
            <span className="inline-flex items-center gap-1.5 font-semibold text-ink"><CalendarOff className="size-4 text-brand" /> On leave (L) · {monthLabel(month)}</span>
            {onLeave.slice(0, 12).map((l) => (
              <span key={String(l._id)} className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-ink-soft" title={l.reason}>
                <b className="text-ink">{l.employeeName}</b> · {LEAVE_TYPES[l.type].short} · {rangeText(l.from, l.to, false)} · {daysText(l.totalDays)}
                {l.type !== "UL" && l.unpaidDays > 0 && <span className="font-semibold text-red-600"> ({daysText(l.unpaidDays)} unpaid)</span>}
              </span>
            ))}
            {onLeave.length > 12 && <span className="text-xs text-ink-faint">+{onLeave.length - 12} more</span>}
            <Link href={`/admin/leaves?status=approved&month=${month}`} className="ml-auto text-xs font-semibold text-brand">All leaves →</Link>
          </div>
        </Card>
      )}

      <Card>
        <form action="/admin/attendance" className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-end">
          {month && <input type="hidden" name="month" value={month} />}
          <label className="sm:w-72">
            <span className={field.label}>Employee</span>
            <select name="employeeId" defaultValue={sp.employeeId ?? ""} className={field.input}>
              <option value="">All employees</option>
              {employees.map((e) => (
                <option key={e._id} value={e._id}>{e.empCode} · {e.name}</option>
              ))}
            </select>
          </label>
          <label className="sm:w-60">
            <span className={field.label}>Status</span>
            <select name="status" defaultValue={status ?? ""} className={field.input}>
              <option value="">Any status</option>
              {Object.entries(STATUSES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" className="rounded-xl bg-ink px-4 py-2.5 text-sm font-semibold text-bg">Apply</button>
            {(sp.employeeId || status) && (
              <Link href={`/admin/attendance?month=${pickerMonth}`} className="rounded-xl px-3 py-2.5 text-sm font-semibold text-ink-soft hover:text-ink">Clear</Link>
            )}
          </div>
        </form>

        {showOt && records.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-brand-soft/40 px-4 py-3 text-sm text-ink-soft">
            <span>
              <b className="text-ink">{otPeople}</b> employee{otPeople === 1 ? "" : "s"} {status === "sunday" ? "worked on Sunday" : "did over time"} · <b className="text-ink">{records.length}</b> record{records.length === 1 ? "" : "s"}
            </span>
            <span>Total over time <b className="text-ink">{fmtMinutes(totals.ot)}</b></span>
            <span className="text-xs text-ink-faint">Over time = weekday hours worked − 8h; on Sunday all hours worked</span>
          </div>
        )}

        {records.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={status === "sunday" ? "No Sunday work" : showOt ? "No over time" : "No attendance records"}>{status === "sunday" ? "Nobody worked on a Sunday for this month and filter." : showOt ? "Nobody worked more than 8 hours on a weekday, or on a Sunday, for this month and filter." : "Nothing matches this month and filter."}</EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} ${showOt ? "min-w-[1150px]" : "min-w-[1060px]"}`}>
              <thead>
                <tr>
                  <th className={table.th}>Date</th>
                  <th className={table.th}>Employee</th>
                  <th className={table.th}>In</th>
                  <th className={table.th}>Out</th>
                  <th className={table.thNum}>Paused</th>
                  <th className={table.thNum}>Gross</th>
                  <th className={table.thNum}>Break</th>
                  <th className={table.thNum}>Net</th>
                  {showOt && <th className={table.thNum} title="Weekday: hours worked (Net) − 8h. Sunday: all hours worked.">Over time</th>}
                  <th className={table.thNum}>P</th>
                  <th className={table.thNum} title="Total Working Hours (H): overtime + short-day and Sunday hours">Total (H)</th>
                  <th className={table.thNum} title="Theka hours recorded for the day (Theka work page)">Theka</th>
                  <th className={table.thNum} title="Net − Theka (Theka comes off H only): paid by the hour">Normal hrs</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th} />
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const name = names.get(r.employeeId) ?? r.empCode;
                  return (
                    <tr key={r._id} className={table.row}>
                      <td className={table.td}>
                        {dayLabel(r.date)}
                        {r.calc?.isSunday && <span className="ml-1.5"><Badge tone="blue">Sun</Badge></span>}
                      </td>
                      <td className={table.tdStrong}>
                        <Link href={`/admin/employees/${r.employeeId}?month=${r.month}`} className="hover:text-brand">{name}</Link>
                        <span className="font-normal text-ink-faint"> · {r.empCode}</span>
                      </td>
                      <td className={table.td}>{r.inTime}{r.calc?.inUsed && r.calc.inUsed !== r.inTime && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {r.calc.inUsed}</span>}</td>
                      <td className={table.td}>{r.outTime ?? <span className="text-red-600">missing</span>}{r.calc?.outUsed && r.calc.outUsed !== r.outTime && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {r.calc.outUsed}</span>}</td>
                      <td className={table.num}>{r.pausedSeconds ? fmtMinutes(r.pausedSeconds / 60) : "—"}</td>
                      <td className={table.num}>{r.calc ? fmtMinutes(r.calc.grossMinutes) : "—"}</td>
                      <td className={table.num}>{r.calc?.breakMinutes ? `${r.calc.breakMinutes}m` : "—"}</td>
                      <td className={table.num}><b>{r.calc ? fmtMinutes(r.calc.netMinutes) : "—"}</b></td>
                      {showOt && <td className={table.num}>{otOf(r) ? <b className="text-brand">+{fmtMinutes(otOf(r))}</b> : "—"}</td>}
                      <td className={table.num}>{r.calc?.presentDays ?? "—"}</td>
                      <td className={table.num}>{r.calc ? fmtMinutes(r.calc.hMinutes) : "—"}</td>
                      <td className={table.num}>{thekaOf(r) ? <span className="text-red-600">{fmtMinutes(thekaOf(r))}</span> : "—"}</td>
                      <td className={table.num}>{r.calc ? fmtMinutes(dayPaidMinutes(r.calc.netMinutes, r.calc.hMinutes, thekaOf(r))) : "—"}</td>
                      <td className={table.td}>
                        {r.status === "open" ? <Badge tone="blue">Open</Badge> : r.status === "completed" ? <Badge tone="green">Present</Badge> : <Badge tone="amber">Short</Badge>}
                      </td>
                      <td className={`${table.td} text-right`}>
                        <EditAttendance
                          disabled={!!lock}
                          rec={{ _id: r._id, employeeId: r.employeeId, name, empCode: r.empCode, date: r.date, inTime: r.inTime, outTime: r.outTime, pausedSeconds: r.pausedSeconds }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60 font-semibold">
                  <td className={table.tdStrong} colSpan={7}>Total · {records.length} records</td>
                  <td className={table.num}>{fmtMinutes(totals.net)}</td>
                  {showOt && <td className={table.num}>{fmtMinutes(totals.ot)}</td>}
                  <td className={table.num}>{totals.p}</td>
                  <td className={table.num}>{fmtMinutes(totals.h)}</td>
                  <td className={table.num}>{totals.th ? fmtMinutes(totals.th) : "—"}</td>
                  <td className={table.num}>{fmtMinutes(Math.max(0, totals.net - totals.th))}</td>
                  <td className={table.td} colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
