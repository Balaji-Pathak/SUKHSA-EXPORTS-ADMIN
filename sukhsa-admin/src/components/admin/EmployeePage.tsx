import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarCheck, Download, ExternalLink, FileSpreadsheet, Gauge, IndianRupee, Clock, Hourglass, Lock, Timer } from "lucide-react";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { ApiError } from "@/lib/api/errors";
import { getEmployee, listDepartments } from "@/lib/services/employees";
import { employeeSheet } from "@/lib/services/employee-sheet";
import { monthlyPayroll } from "@/lib/services/payroll";
import { salarySlips } from "@/lib/services/salary-slips";
import { FROZEN, allRuns } from "@/lib/services/locks";
import { TEA_RATE_PER_CUP } from "@/lib/payroll";
import { listAudit } from "@/lib/services/audit";
import { fmtRate, fmtRupees, isValidMonth, monthLabel, todayIST } from "@/lib/dates";
import { Badge, Card, CardHeader, EmptyState, MonthPicker, StatCard, btn, table } from "@/components/ui/ui";
import { DeleteEmployeeButton, EmployeeDialog, ToggleActiveButton } from "@/components/admin/EmployeeDialog";
import { PrivateDetails, ProfileCard } from "@/components/admin/EmployeeProfile";
import { SalarySlipButtons } from "@/components/admin/SalarySlip";
import { EditAttendance } from "@/components/admin/AttendanceDialog";
import { FillAttendance } from "@/components/admin/FillAttendance";
import { AuditList } from "@/components/admin/AuditList";
import { openSheetHref } from "@/lib/sheet-link";
import { BuildEmployeeSheet } from "@/components/admin/BuildEmployeeSheet";
import { AdvanceBox } from "@/components/admin/AdvanceBox";
import { getSettings } from "@/lib/services/settings";
import { balanceOf, listLeaves } from "@/lib/services/leaves";
import { LeaveBox } from "@/components/hr/LeaveBox";
import { listExits, listLetters } from "@/lib/services/hr";
import { EmployeeHr } from "@/components/hr/HrPanels";

/** Everything the page needs, in one database round trip (the queries run side by side). */
async function load(id: string, month: string | undefined) {
  try {
    return await Promise.all([
      getEmployee(id),
      employeeSheet(id, month),
      listDepartments(),
      listAudit({ entity: "employee", entityId: id, limit: 20 }),
      listAudit({ entity: "theka", entityId: id, limit: 20 }),
      allRuns(),
      listAudit({ entity: "tea", entityId: id, limit: 20 }),
      listAudit({ entity: "advance", entityId: id, limit: 20 }),
      balanceOf(id, Number(todayIST().slice(0, 4))),
      listLeaves({ employeeId: id, year: Number(todayIST().slice(0, 4)) }, 50),
    ]);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

const h2 = (n: number | null) => (n === null ? "—" : `${n.toFixed(2)}h`);

/**
 * One employee: their months, day sheet and attendance, for Admin and supervisors alike.
 * Supervisors don't get the private part: pay strip, PF / ESI and bank details, edit / delete buttons,
 * changes to those details, or the Google Sheets (only Admins are given access to those).
 */
export async function EmployeePage({ id, month: wanted, viewer }: { id: string; month?: string; viewer: "admin" | "supervisor" }) {
  const admin = viewer === "admin";
  const base = `/${viewer}`;
  const [e, sheet, departments, history, thekaHistory, runs, teaHistory, advanceHistory, leaveBalance, leaves] = await load(id, isValidMonth(wanted) ? wanted : undefined);
  const month = sheet.month ?? new Date().toISOString().slice(0, 7);
  const plOn = (await getSettings()).pl;
  // Letters & exit (CEO and Admin only)
  const hr = admin ? { letters: await listLetters({ employeeId: id }), exits: await listExits({ employeeId: id }) } : null;
  // The month's payroll figures (the same numbers as the Payroll page), and the salary slip for permanent staff.
  const payroll = admin ? await monthlyPayroll(month) : null;
  const pay = payroll?.rows.find((r) => r.employeeId === id) ?? null;
  const slip = payroll && pay ? ((await salarySlips({ ...payroll, rows: [pay] })).get(id) ?? null) : null;
  const run = runs.find((r) => r._id === month) ?? null;
  const lock = run && FROZEN.includes(run.status) ? run : null;
  const m = sheet.summary;
  const notes = (run?.remarks ?? []).filter((r) => r.employeeId === id && r.status === "open");
  const totalRecords = sheet.months.reduce((s, x) => s + x.entries, 0);
  const changes = [...(admin ? history : []), ...thekaHistory, ...teaHistory, ...advanceHistory].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 20);

  // The employee's Google Sheet (one spreadsheet: Summary + a tab per month) and which months it has.
  const gs = (e as { sheets?: { googleUrl?: string; googleTabs?: Record<string, number>; googleSyncedAt?: Date } }).sheets;
  const gSheet = { url: gs?.googleUrl ?? null, tabs: gs?.googleTabs ?? {}, syncedAt: gs?.googleSyncedAt ? new Date(gs.googleSyncedAt) : null };
  const syncedText = gSheet.syncedAt ? gSheet.syncedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <div className="animate-rise space-y-6">
      <Link href={admin ? "/admin/employees" : `/supervisor/attendance?month=${month}`} className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft hover:text-brand">
        <ArrowLeft className="size-4" /> {admin ? "All employees" : "Build attendance"}
      </Link>

      <ProfileCard
        e={admin ? e : { empCode: e.empCode, name: e.name, department: e.department, category: e.category, active: e.active, breakMinutes: e.breakMinutes }}
        actions={
          admin && <>
            {/* Daily Production efficiency (Sukhsa) */}
            {WORK_MANAGEMENT && (
              <Link href={`/admin/employees/${e._id}/efficiency?month=${month}`} className={btn.secondary}>
                <Gauge className="size-4" /> Work efficiency
              </Link>
            )}
            <EmployeeDialog departments={departments} employee={{ _id: e._id, empCode: e.empCode, name: e.name, department: e.department, category: e.category, hourlyRate: e.hourlyRate, breakMinutes: e.breakMinutes, basicPay: e.basicPay ?? 0, fatherName: e.fatherName ?? "", payslip: e.payslip }} />
            <ToggleActiveButton id={e._id} active={e.active} name={e.name} />
            <DeleteEmployeeButton id={e._id} empCode={e.empCode} name={e.name} records={totalRecords} />
          </>
        }
        facts={
          !admin
            ? []
            : pay
            ? [
                { label: `Net payable · ${monthLabel(month)}`, value: fmtRupees(pay.payableAmount), hint: `${pay.presentDays} present · ${pay.workingHours.toFixed(2)}h worked` },
                ...(e.category === "temporary" ? [{ label: "Hourly rate", value: `₹${fmtRate(e.hourlyRate)}`, hint: `${e.breakMinutes} min break` }, { label: "Father's name", value: e.fatherName || "—" }] : [
                { label: "PF", value: pay.pf ? `−${fmtRupees(pay.pf)}` : "—", hint: pay.pf ? `${pay.payDays} days worked` : undefined },
                { label: "ESI", value: pay.esi ? `−${fmtRupees(pay.esi)}` : "—" },
                ]),
                { label: "Tea", value: pay.teaAmount ? `−${fmtRupees(pay.teaAmount)}` : "—", hint: pay.teaCups ? `${pay.teaCups} cups` : undefined },
                { label: "Advance", value: pay.advance ? `−${fmtRupees(pay.advance)}` : "₹0" },
                { label: "In-hand salary", value: fmtRupees(pay.inHand), strong: true },
                ...(slip ? [{ label: "Salary slip", value: <span className="-ml-2 inline-block"><SalarySlipButtons slip={slip} /></span> }] : []),
              ]
            : [{ label: "Hourly rate", value: `₹${fmtRate(e.hourlyRate)}` }]
        }
      >
        {admin && <PrivateDetails e={e} />}
      </ProfileCard>

      {/* Saved monthly summaries */}
      <Card>
        <CardHeader title="Monthly summaries" />
        {sheet.months.length === 0 ? (
          <EmptyState icon={CalendarCheck} title="No attendance yet" />
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[900px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Month</th>
                  <th className={table.thNum}>Present (P)</th>
                  <th className={table.thNum}>Hours worked</th>
                  <th className={table.thNum}>Theka</th>
                  <th className={table.thNum} title="Overtime + hours on short days and Sundays, after Theka">Total working hrs (H)</th>
                  <th className={table.thNum}>Contract pay</th>
                  {plOn && <th className={table.thNum} title="PL / holiday days × one day of minimum wages">PL</th>}
                  <th className={table.thNum}>Net payable</th>
                  <th className={table.thNum} title="Tea cups × ₹2.50 (deducted in Payroll)">Tea</th>
                  <th className={table.thNum} title="Advance still due after this month's cut">Advance due</th>
                  {admin && <th className={table.th}>Google Sheet</th>}
                  <th className={table.th} />
                </tr>
              </thead>
              <tbody>
                {sheet.months.map((s) => (
                  <tr key={s.month} className={`${table.row} ${s.month === month ? "bg-brand-soft/40" : ""}`}>
                    <td className={table.tdStrong}>
                      {s.label}
                      <span className="block text-xs font-normal text-ink-faint">{s.entries} entries{s.openShifts ? ` · ${s.openShifts} open` : ""}</span>
                    </td>
                    <td className={table.num}>{s.presentDays}</td>
                    <td className={table.num}>{h2(s.workingHours)}</td>
                    <td className={table.num}>{s.thekaHours ? `−${s.thekaHours.toFixed(2)}h` : "—"}</td>
                    <td className={table.num}>{h2(s.normalHours)}</td>
                    <td className={table.num}>{s.contractPay ? fmtRupees(s.contractPay) : "—"}</td>
                    {plOn && <td className={table.num}>{s.plDays ? <span title={s.plDates.join(", ")}>{s.plDays} · {fmtRupees(s.plPay)}</span> : "—"}</td>}
                    <td className={table.num}><b>{fmtRupees(s.payableAmount)}</b></td>
                    <td className={table.num}>{s.teaAmount ? <span title={`${s.teaCups} cups × ₹${s.teaRate.toFixed(2)}`}>{s.teaCups} cups · {fmtRupees(s.teaAmount)}</span> : "—"}</td>
                    <td className={table.num}>{s.advanceDue ? <b className="text-accent">{fmtRupees(s.advanceDue)}</b> : "₹0"}</td>
                    {admin && <td className={table.td}>
                      {gSheet.url && gSheet.tabs[s.month] !== undefined ? (
                        <a href={openSheetHref(`${gSheet.url}#gid=${gSheet.tabs[s.month]}`)} target="_blank" rel="noreferrer" className={`${btn.ghost} text-brand`}>
                          <ExternalLink className="size-3.5" /> Open sheet
                        </a>
                      ) : s.entries > 0 ? (
                        <BuildEmployeeSheet employeeId={id} />
                      ) : (
                        <span className="text-xs text-ink-faint">—</span>
                      )}
                    </td>}
                    <td className={`${table.td} text-right`}>
                      <Link href={`${base}/employees/${id}?month=${s.month}`} className={btn.ghost}>View days</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {notes.length > 0 && (
        <div className="rounded-2xl border border-accent/40 bg-accent-soft px-5 py-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink">CEO asked for {notes.length} change(s) in {monthLabel(month)}</span>
            {admin && <Link href={`/admin/payroll?month=${month}`} className="text-xs font-semibold text-brand">Mark done in Payroll</Link>}
          </div>
          <ul className="space-y-1.5">
            {notes.map((n) => (
              <li key={n.id} className="text-sm text-ink">
                {n.date && <b className="mr-1.5 font-mono text-xs">{n.date}</b>}
                {n.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Selected month */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
          History attendance · {monthLabel(month)} {lock && <Badge><Lock className="size-3" /> Locked</Badge>}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={`${base}/employees/${id}`} />
          <a href={`/api/v1/employees/${id}/sheet?month=${month}&format=csv`} className={btn.secondary}>
            <Download className="size-4" /> CSV
          </a>
          <a href={`/api/v1/exports?kind=employee&employeeId=${id}&format=xlsx`} className={btn.secondary} title="Excel workbook: summary + a tab per month">
            <FileSpreadsheet className="size-4" /> Excel
          </a>
          {admin && (gSheet.url ? (
            <>
              <a href={openSheetHref(gSheet.url)} target="_blank" rel="noreferrer" className={btn.secondary} title={`The employee's Google Sheet: Summary of all months + a tab per month${syncedText ? ` · last updated ${syncedText}` : ""}`}>
                <ExternalLink className="size-4" /> Google Sheet
              </a>
              <BuildEmployeeSheet employeeId={id} label="Update sheet" compact={false} />
            </>
          ) : (
            sheet.months.length > 0 && <BuildEmployeeSheet employeeId={id} label="Build Google Sheet" compact={false} />
          ))}
          {e.active && !lock && (
            <FillAttendance
              employees={[{ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate, breakMinutes: e.breakMinutes }]}
              employeeId={e._id}
              defaultMonth={month}
              basePath={base}
            />
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard icon={CalendarCheck} label="Present (P)" value={m?.presentDays ?? 0} tone="accent" />
        <StatCard icon={Clock} label="Hours worked" value={`${(m?.workingHours ?? 0).toFixed(2)}h`} tone="ink" />
        <StatCard icon={Timer} label="Theka working" value={m?.thekaHours ? `−${m.thekaHours.toFixed(2)}h` : "0.00h"} tone="red" />
        <StatCard icon={Hourglass} label="Total working hrs (H)" value={`${(m?.normalHours ?? 0).toFixed(2)}h`} tone="accent" />
        <StatCard icon={IndianRupee} label="Net payable" value={fmtRupees(m?.payableAmount ?? 0)} hint={`${(m?.payableHours ?? 0).toFixed(2)}h${admin ? ` × ₹${fmtRate(e.hourlyRate)} attendance rate` : ""}${m?.contractPay ? ` + ${fmtRupees(m.contractPay)} contract` : ""}`} />
      </div>

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title="Day sheet" action={<Link href={admin ? `/admin/attendance?month=${month}&employeeId=${id}` : `/supervisor/attendance?month=${month}`} className="text-xs font-semibold text-brand">Fill attendance</Link>} />
          {sheet.undatedThekaHours > 0 && (
            <div className="border-b border-line bg-amber-50 px-5 py-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <b>{sheet.undatedThekaHours.toFixed(2)}h of Theka</b> was entered for the whole month (not on a date), so it isn&apos;t on any day below. It is included in the month&apos;s Theka total and payroll.{" "}
              <Link href={`${base}/theka?month=${month}&employee=${id}`} className="font-semibold underline">See Theka work</Link>
            </div>
          )}
          {sheet.days.length === 0 ? (
            <EmptyState icon={CalendarCheck} title={`No attendance in ${monthLabel(month)}`} />
          ) : (
            <div className={table.wrap}>
              <table className={`${table.table} min-w-[1100px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Date</th>
                    <th className={table.th}>Day</th>
                    <th className={table.th}>In</th>
                    <th className={table.th}>Out</th>
                    <th className={table.thNum}>Away</th>
                    <th className={table.thNum} title="In to Out, minus away time and break">Hours worked</th>
                    <th className={table.thNum}>P</th>
                    <th className={table.thNum} title="Overtime beyond 8h + hours on short days and Sundays">Total working hrs (H)</th>
                    <th className={table.thNum} title="Theka hours recorded for this day on the Theka work page">Theka</th>
                    <th className={table.thNum} title="Worked hours − Theka hours: paid by the hour">Normal hrs (after Theka)</th>
                    <th className={table.thNum} title="Normal hrs (after Theka) × rate">Payable</th>
                    <th className={table.th}>Status</th>
                    <th className={table.th} />
                  </tr>
                </thead>
                <tbody>
                  {sheet.days.map((d) => (
                    <tr key={d._id} className={table.row}>
                      <td className={`${table.td} font-mono text-xs`}>{d.date}</td>
                      <td className={table.td}>{d.isSunday ? <Badge tone="blue">Sun</Badge> : d.day}</td>
                      <td className={table.td}>{d.inTime}{d.inUsed && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {d.inUsed}</span>}</td>
                      <td className={table.td}>{d.outTime ?? <span className="text-red-600">—</span>}{d.isOvernight && <span className="ml-1 text-xs text-accent">+1d</span>}{d.outUsed && <span className="block text-xs text-ink-faint" title="Counted time after the grace adjustment">counted {d.outUsed}</span>}</td>
                      <td className={table.num}>{d.awayMinutes}m</td>
                      <td className={table.num}><b>{h2(d.workingHours)}</b></td>
                      <td className={table.num}>{d.present ?? "—"}</td>
                      <td className={`${table.num} ${d.normalHours ? "text-accent" : ""}`}>{h2(d.normalHours)}</td>
                      <td className={`${table.num} ${d.thekaHours ? "text-red-600" : ""}`}>{d.thekaHours ? `−${d.thekaHours.toFixed(2)}h` : "—"}</td>
                      <td className={table.num}>{h2(d.paidHours)}</td>
                      <td className={table.num}>{d.payable === null ? "—" : fmtRupees(d.payable)}</td>
                      <td className={table.td}>
                        {d.status === "on_duty" || d.status === "open" ? <Badge tone="blue">Inside</Badge> : d.present ? <Badge tone="green">Done</Badge> : <Badge tone="amber">Short</Badge>}
                      </td>
                      <td className={`${table.td} text-right`}>
                        <EditAttendance disabled={!!lock} rec={{ _id: d._id, employeeId: id, name: e.name, empCode: e.empCode, date: d.date, inTime: d.inTime, outTime: d.outTime, pausedSeconds: d.pausedSeconds }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                {m && (
                  <tfoot className="text-sm">
                    <tr className="bg-surface-2/60">
                      <td className={table.tdStrong} colSpan={5}>TOTAL (Before Theka)</td>
                      <td className={table.num}><b>{h2(m.workingHours)}</b></td>
                      <td className={table.num}>{m.presentDays}</td>
                      <td className={table.num}>{h2(m.grossNormalHours)}</td>
                      <td className={table.td} colSpan={2} />
                      <td className={table.num}>{fmtRupees(m.grossPayable)}</td>
                      <td className={table.td} colSpan={2} />
                    </tr>
                    <tr className="bg-surface-2/60 text-red-600">
                      <td className={table.td} colSpan={5}><span className="text-red-600">Less: Theka Work (H)</span></td>
                      <td className={`${table.num} !text-red-600`}>−{m.thekaHours.toFixed(2)}h</td>
                      <td className={table.td} />
                      <td className={`${table.num} !text-red-600`}>−{m.thekaHours.toFixed(2)}h</td>
                      <td className={`${table.num} !text-red-600`} title="Day entries and whole-month entries together">−{m.thekaHours.toFixed(2)}h</td>
                      <td className={table.td} />
                      <td className={`${table.num} !text-red-600`}>−{fmtRupees(m.thekaDeductionAmount)}</td>
                      <td className={table.td} colSpan={2} />
                    </tr>
                    {m.contractPay > 0 && (
                      <tr className="bg-surface-2/60">
                        <td className={table.td} colSpan={5}>
                          Add: Contract pay (Theka work: pieces × rate) ·{" "}
                          <Link href={`${base}/theka?month=${month}&employee=${id}`} className="font-semibold text-brand">see entries</Link>
                        </td>
                        <td className={table.td} colSpan={5} />
                        <td className={table.num}>+{fmtRupees(m.contractPay)}</td>
                        <td className={table.td} colSpan={2} />
                      </tr>
                    )}
                    {m.plDays > 0 && (
                      <tr className="bg-accent-soft/40">
                        <td className={table.td} colSpan={10}>
                          Add: PL / holiday pay · {m.plDays} day{m.plDays === 1 ? "" : "s"} ({m.plDates.map((d) => d.slice(8)).join(", ")}) × {fmtRupees(m.plDayRate)} (one day of minimum wages)
                        </td>
                        <td className={table.num}>+{fmtRupees(m.plPay)}</td>
                        <td className={table.td} colSpan={2} />
                      </tr>
                    )}
                    <tr className="bg-brand-soft/60">
                      <td className={table.tdStrong} colSpan={5}>NET PAYABLE (After Theka)</td>
                      <td className={table.num}><b>{h2(m.payableHours)}</b></td>
                      <td className={table.num}><b>{m.presentDays}</b></td>
                      <td className={table.num}><b>{h2(m.normalHours)}</b></td>
                      <td className={table.td} />
                      <td className={table.num}><b>{h2(m.payableHours)}</b></td>
                      <td className={table.num}><b>{fmtRupees(m.payableAmount)}</b></td>
                      <td className={table.td} colSpan={2} />
                    </tr>
                    <tr>
                      <td className={`${table.td} text-xs`} colSpan={10}>
                        Tea: <b className="text-ink">{m.teaCups} cups</b> × ₹{(m.teaRate || TEA_RATE_PER_CUP).toFixed(2)} ={" "}
                        <b className="text-ink">{fmtRupees(m.teaAmount)}</b> · Advance due: <b className="text-accent">{m.advanceDue ? fmtRupees(m.advanceDue) : "₹0"}</b>
                        <span className="ml-1 text-ink-faint">· deducted in {admin ? <Link href={`/admin/payroll?month=${month}`} className="font-semibold text-brand">Payroll</Link> : "payroll"} with PF and ESI</span>
                      </td>
                      <td className={table.td} colSpan={3} />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={`Leaves · ${leaveBalance.year}`} action={<Link href={`${base}/leaves?q=${encodeURIComponent(e.empCode)}`} className="text-xs font-semibold text-brand">All leaves</Link>} />
            <LeaveBox balance={leaveBalance} leaves={leaves.slice(0, 5).map((l) => ({ id: String(l._id), type: l.type, from: l.from, to: l.to, totalDays: l.totalDays, unpaidDays: l.unpaidDays, status: l.status }))} />
          </Card>
          <Card>
            <CardHeader title={`Advance · ${monthLabel(month)}`} />
            <div className="p-5">
              <AdvanceBox employeeId={e._id} month={month} locked={!!lock} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Change history" />
            <AuditList entries={changes} />
          </Card>
        </div>
      </div>
      {hr && <EmployeeHr person={{ id: e._id, name: e.name, empCode: e.empCode, department: e.department, active: e.active }} letters={hr.letters} exits={hr.exits} today={todayIST()} />}
    </div>
  );
}
