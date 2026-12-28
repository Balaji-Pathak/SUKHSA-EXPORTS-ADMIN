import Link from "next/link";
import type { Metadata } from "next";
import { IndianRupee, Lock, TriangleAlert, MessageSquareWarning } from "lucide-react";
import { auth } from "@/auth";
import { monthlyPayroll } from "@/lib/services/payroll";
import { allowedActions } from "@/lib/services/payroll-runs";
import { currentMonthIST, fmtRupees, isValidMonth } from "@/lib/dates";
import { Badge, Card, EmptyState, MonthPicker, PageHeader, btn, table } from "@/components/ui/ui";
import { SalarySlipButtons } from "@/components/admin/SalarySlip";
import { salarySlips } from "@/lib/services/salary-slips";
import { PayrollWorkflow } from "@/components/admin/PayrollWorkflow";
import { RunStatus, stampText } from "@/components/admin/RunStatus";
import { AddRemark, RemarksPanel, type RemarkView } from "@/components/admin/PayrollRemarks";
import { NetPayrollButtons, PayrollSheetButtons } from "@/components/admin/MonthSheets";
import { googleStatus } from "@/lib/services/google";
import { netPayroll } from "@/lib/payroll-summary";
import { monthSheets } from "@/lib/sheets/google-sync";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Payroll", " Admin") };

type SP = { month?: string; category?: string; worked?: string };

const rs = (n: number) => n.toLocaleString("en-IN");

/**
 * Payroll of a month: one statement per employee (the company's payroll sheet layout) with PF / ESI and
 * the in-hand salary, CEO notes on any row, and the approval workflow. Day-by-day detail lives in Attendance.
 */
export default async function PayrollPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const category = sp.category === "permanent" || sp.category === "temporary" ? sp.category : undefined;
  const onlyWorked = sp.worked === "1";
  // The whole month (for approval) loads side by side with the filtered view, not after it.
  const [p, fullIfFiltered, session, google, sheets] = await Promise.all([monthlyPayroll(month, category), category ? monthlyPayroll(month) : null, auth(), googleStatus(), monthSheets(month)]);
  // Salary slips: the Permanent tab only.
  const slips = category === "permanent" ? await salarySlips(p) : null;
  const payrollSheet = sheets.payroll ? { url: sheets.payroll.url, syncedAt: new Date(sheets.payroll.syncedAt).toISOString() } : null;
  const netLink = sheets["payroll-summary"];
  const netSheet = netLink ? { url: netLink.url, syncedAt: new Date(netLink.syncedAt).toISOString() } : null;
  // Approval always covers the whole month (both categories), even when a filter is on.
  const full = fullIfFiltered ?? p;
  const run = p.run;
  const openNoteCount = run.remarks.filter((r) => r.status === "open").length;
  // Approve appears only when nothing is left open (a submitted month is checked when it is approved).
  const actions = (session?.user?.role ? allowedActions(run.status, session.user.role) : []).filter((a) => !(a === "approve" && run.status !== "submitted" && openNoteCount > 0));
  const rows = onlyWorked ? p.rows.filter((r) => r.days > 0) : p.rows;
  const role = session?.user?.role ?? "";
  const reviewing = run.status === "submitted" || run.status === "rejected";
  const canNote = role === "super_admin" && reviewing;
  const remarks: RemarkView[] = run.remarks.map((r) => ({ ...r, at: new Date(r.at).toISOString(), doneAt: r.doneAt ? new Date(r.doneAt).toISOString() : null }));
  const openNotes = new Map<string, number>();
  for (const r of run.remarks) if (r.status === "open" && r.employeeId) openNotes.set(r.employeeId, (openNotes.get(r.employeeId) ?? 0) + 1);
  const people = full.rows.map((r) => ({ id: r.employeeId, name: r.name, empCode: r.empCode }));
  const t = p.totals;
  const dim = p.rows[0]?.daysInMonth ?? 0;
  const view = rows.reduce((s, r) => ({ payDays: s.payDays + r.payDays, amount: s.amount + r.pfEsiAmount, esi: s.esi + r.esi, pf: s.pf + r.pf, hourly: s.hourly + r.hourlyPayable, contract: s.contract + r.contractPay, plDays: s.plDays + r.plDays, plPay: s.plPay + r.plPay, payable: s.payable + r.payableAmount, teaCups: s.teaCups + r.teaCups, tea: s.tea + r.teaAmount, advance: s.advance + r.advance, inHand: s.inHand + r.inHand }), {
    payDays: 0,
    amount: 0,
    esi: 0,
    pf: 0,
    hourly: 0,
    contract: 0,
    plDays: 0,
    plPay: 0,
    payable: 0,
    teaCups: 0,
    tea: 0,
    advance: 0,
    inHand: 0,
  });

  // PL / holiday pay (Sarvottam): one day of minimum wages per PL day
  const showPl = !!COMPANY.plHalfDay;
  const href = (o: Partial<SP>) => `/admin/payroll?${new URLSearchParams(Object.entries({ month, category, worked: sp.worked, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const tab = (label: string, c?: string) => {
    const on = (c ?? "") === (category ?? "");
    return (
      <Link key={label} href={href({ category: c })} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${on ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}>
        {label}
      </Link>
    );
  };

  return (
    <div className="animate-rise">
      <PageHeader
        title={`Payroll of ${p.label}`}
        actions={
          <>
            <MonthPicker month={month} basePath="/admin/payroll" params={{ category, worked: sp.worked }} />
            <PayrollSheetButtons month={month} category={category} link={payrollSheet} connected={google.connected} />
            <NetPayrollButtons month={month} monthName={p.label} category={category} summary={netPayroll(p.rows)} link={netSheet} connected={google.connected} />
          </>
        }
      />

      {/* Approval status for the month */}
      <Card className="mb-4 p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-ink">Payroll of {p.label}</span>
              <RunStatus status={run.status} />
              {run.frozen && <Badge><Lock className="size-3" /> Attendance frozen</Badge>}
            </div>
            <div className="space-y-0.5 text-xs text-ink-faint">
              {[stampText("Submitted", run.submitted), stampText("Approved", run.approved), stampText("Paid", run.paid)].filter(Boolean).map((x) => (
                <div key={x}>{x}</div>
              ))}
              {run.status === "draft" && <div>Accounts checks the payroll, then sends it to the CEO for approval.</div>}
              {run.status === "rejected" && (
                <div>
                  {openNoteCount > 0
                    ? `${openNoteCount} note(s) still open. Accounts fixes them and marks each one done.`
                    : role === "super_admin"
                      ? "All notes are done. You can approve now, or wait for Accounts to resubmit."
                      : "All notes are done. Resubmit for approval."}
                </div>
              )}
            </div>
            {run.note && run.status === "draft" && (
              <div className="flex items-start gap-2 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400">
                <MessageSquareWarning className="mt-0.5 size-4 shrink-0" /> CEO note: {run.note}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <PayrollWorkflow month={month} label={p.label} actions={actions} status={run.status} total={fmtRupees(full.totals.payableAmount)} />
          </div>
        </div>
      </Card>

      {(remarks.length > 0 || canNote) && (
        <div className="mb-4">
          <RemarksPanel month={month} remarks={remarks} role={role} editable={run.status === "rejected" || canNote} employees={people} />
        </div>
      )}
      {t.openShifts > 0 && (
        <Link href={`/admin/attendance?month=${month}&status=open`} className="mb-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-500/5 px-4 py-3 text-sm text-ink">
          <TriangleAlert className="size-4 text-red-600" /> {t.openShifts} shift(s) without an Out time are not counted. Fix them in Attendance.
        </Link>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div className="flex flex-wrap gap-1.5">
            {tab("All")}
            {tab("Permanent", "permanent")}
            {tab("Temporary", "temporary")}
          </div>
          <Link href={href({ worked: onlyWorked ? undefined : "1" })} className="text-xs font-semibold text-brand">
            {onlyWorked ? "Show everyone" : "Only staff who worked"}
          </Link>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={IndianRupee} title="No staff to show" />
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[1560px]`}>
              <thead>
                <tr>
                  <th className={table.thNum}>Sr</th>
                  <th className={table.th}>Worker name</th>
                  <th className={table.th}>Father&apos;s name</th>
                  <th className={table.thNum}>Minimum wages</th>
                  <th className={table.thNum} title={`Mon–Sat days with at least ${p.pfEsiMinMinutes / 60} hours worked, after the break (Sundays not counted)${showPl ? ", plus PL days (not PL Sundays)" : ""}`}>Total days</th>
                  <th className={table.thNum} title="Minimum wages × Total days ÷ Days in month">Amount</th>
                  <th className={table.thNum} title="0.75% of Amount">ESI</th>
                  <th className={table.thNum} title="12% of Amount">PF</th>
                  <th className={table.thNum}>Net amount</th>
                  <th className={table.thNum} title="Days in the month without Sundays">Days in month</th>
                  <th className={table.thNum} title="(Hours worked − Theka hours) × Attendance hourly rate">Hourly pay</th>
                  <th className={table.thNum} title="Theka work: pieces × per-piece rate">Contract pay</th>
                  {showPl && <th className={table.thNum} title="PL / holiday days × ½ day of minimum wages (Minimum wages ÷ Days in month ÷ 2, rounded off)">PL pay</th>}
                  <th className={table.thNum} title={showPl ? "Hourly pay + Contract pay + PL pay" : "Hourly pay + Contract pay"}>Net payable</th>
                  <th className={table.thNum} title="Tea cups × ₹2.50, rounded off; entered in Fill attendance">Tea</th>
                  <th className={table.thNum} title="This month's cut of the employee's advance (set in Build attendance or on the employee page)">Advance cut</th>
                  <th className={table.thNum} title="Net payable − PF − ESI − Tea − Advance cut, rounded off">In-hand</th>
                  {slips && <th className={`${table.th} text-center`}>Salary slip</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const pf = r.basicPay > 0;
                  return (
                    <tr key={r.employeeId} className={`${table.row} ${r.days === 0 ? "opacity-60" : ""}`}>
                      <td className={table.num}>{i + 1}</td>
                      <td className={table.tdStrong}>
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <Link href={`/admin/employees/${r.employeeId}?month=${month}`} className="hover:text-brand">{r.name}</Link>
                          {r.openShifts > 0 && <Badge tone="red">{r.openShifts} open</Badge>}
                          {openNotes.get(r.employeeId) ? <Badge tone="amber">{openNotes.get(r.employeeId)} CEO note</Badge> : null}
                          {canNote && <AddRemark month={month} employees={people} employeeId={r.employeeId} compact />}
                        </span>
                        <div className="text-xs font-normal text-ink-faint">
                          {r.empCode} · {r.category === "permanent" ? "Permanent" : "Temporary"}
                        </div>
                      </td>
                      <td className={table.td}>{r.fatherName || "—"}</td>
                      <td className={table.num}>{pf ? rs(r.basicPay) : "—"}</td>
                      <td className={table.num}>{r.payDays}</td>
                      <td className={table.num}>{pf ? rs(r.pfEsiAmount) : "—"}</td>
                      <td className={table.num}>{pf ? rs(r.esi) : "—"}</td>
                      <td className={table.num}>{pf ? rs(r.pf) : "—"}</td>
                      <td className={table.num}>{pf ? rs(r.pfEsiAmount - r.esi - r.pf) : "—"}</td>
                      <td className={table.num}>{r.daysInMonth}</td>
                      <td className={table.num}>{fmtRupees(r.hourlyPayable)}</td>
                      <td className={table.num}>{r.contractPay ? fmtRupees(r.contractPay) : "—"}</td>
                      {showPl && (
                        <td className={table.num}>
                          {r.plPay ? (
                            <>
                              {fmtRupees(r.plPay)}
                              <span className="block text-[11px] font-normal text-ink-faint">{r.plDays} PL × {fmtRupees(r.plDayRate)}</span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                      <td className={table.num}>{fmtRupees(r.payableAmount)}</td>
                      <td className={table.num}>
                        {r.teaAmount ? (
                          <span className="text-red-600">
                            −{fmtRupees(r.teaAmount)}
                            <span className="block text-[11px] font-normal text-ink-faint">{r.teaCups} cups × ₹{r.teaRate.toFixed(2)}</span>
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={table.num}>{r.advance ? <span className="text-red-600">−{fmtRupees(r.advance)}</span> : "₹0"}</td>
                      <td className={table.num}><b className="text-brand">{fmtRupees(r.inHand)}</b></td>
                      {slips && <td className={table.td}>{slips.has(r.employeeId) && <SalarySlipButtons slip={slips.get(r.employeeId)!} />}</td>}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-surface-2/60">
                  <td className={table.td} />
                  <td className={table.tdStrong}>TOTAL · {rows.length} staff</td>
                  <td className={table.td} colSpan={2} />
                  <td className={table.num}><b>{view.payDays}</b></td>
                  <td className={table.num}><b>{rs(view.amount)}</b></td>
                  <td className={table.num}><b>{rs(view.esi)}</b></td>
                  <td className={table.num}><b>{rs(view.pf)}</b></td>
                  <td className={table.num}><b>{rs(view.amount - view.esi - view.pf)}</b></td>
                  <td className={table.num}>{dim}</td>
                  <td className={table.num}><b>{fmtRupees(Math.round(view.hourly * 100) / 100)}</b></td>
                  <td className={table.num}><b>{fmtRupees(Math.round(view.contract * 100) / 100)}</b></td>
                  {showPl && (
                    <td className={table.num}>
                      <b>{view.plPay ? fmtRupees(view.plPay) : "—"}</b>
                      {view.plDays > 0 && <span className="block text-[11px] text-ink-faint">{view.plDays} PL days</span>}
                    </td>
                  )}
                  <td className={table.num}><b>{fmtRupees(Math.round(view.payable * 100) / 100)}</b></td>
                  <td className={table.num}>
                    <b className="text-red-600">{view.tea ? `−${fmtRupees(Math.round(view.tea * 100) / 100)}` : "—"}</b>
                    {view.teaCups > 0 && <span className="block text-[11px] text-ink-faint">{view.teaCups} cups</span>}
                  </td>
                  <td className={table.num}><b className={view.advance ? "text-red-600" : ""}>{view.advance ? `−${fmtRupees(view.advance)}` : "₹0"}</b></td>
                  <td className={table.num}><b className="text-brand">{fmtRupees(Math.round(view.inHand * 100) / 100)}</b></td>
                  {slips && <td className={table.td} />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
