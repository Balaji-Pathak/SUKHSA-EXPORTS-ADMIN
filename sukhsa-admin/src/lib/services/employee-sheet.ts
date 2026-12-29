import "server-only";
import { getSettings } from "./settings";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee, type MonthlyTheka, type PayrollRun } from "@/lib/schema";
import { calculateMonth, dayPaidMinutes, dayPayable, minutesToHours, plDayRate } from "@/lib/payroll";
import { dayLabel, monthLabel } from "@/lib/dates";
import { notFound } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { effectiveTheka, thekaByDay, thekaTotals } from "./theka";
import { teaTotals } from "./tea";
import { advanceDueByMonth, advanceTotals } from "./advance";
import { plDates } from "./pl";

/**
 * One employee's "Individual Sheet" (spec §5): a summary row for every month they worked,
 * and a day-by-day sheet for one month with TOTAL (Before Theka) -> Less Theka -> NET PAYABLE.
 */
export async function employeeSheet(employeeId: string, month?: string) {
  const db = await getDb();
  // One round trip: the employee, their attendance and theka, and the frozen months' rates (one run per month, a small list).
  const [emp, records, theka, runs, entryTotals, dayTheka, tea, advances, pl, advanceDue, settings] = await Promise.all([
    db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId }),
    db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ employeeId }, { projection: { source: 0, legacy: 0 } }).sort({ date: 1 }).toArray(),
    db.collection<MonthlyTheka>(COLLECTIONS.monthlyTheka).find({ employeeId }).toArray(),
    db.collection<PayrollRun>(COLLECTIONS.payrollRuns).find({ status: { $in: ["submitted", "approved", "paid"] } }, { projection: { rates: 1, basics: 1, switches: 1 } }).toArray(),
    thekaTotals({ employeeId }),
    thekaByDay({ employeeId }),
    teaTotals({ employeeId }),
    advanceTotals({ employeeId }),
    plDates({ employeeId }),
    advanceDueByMonth(employeeId),
    getSettings(),
  ]);
  /** Show the OT column: the switch is on, or some day already has OT */
  const showOt = settings.overtime || records.some((r) => (r.otMinutes ?? 0) > 0);
  if (!emp) throw notFound("Employee");
  const thekaBy = new Map(theka.map((t) => [t.month, t.thekaMinutes]));

  const byMonth = new Map<string, AttendanceRecord[]>();
  for (const r of records) byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r]);
  for (const m of thekaBy.keys()) if (!byMonth.has(m)) byMonth.set(m, []);
  for (const k of [...entryTotals.keys(), ...tea.keys(), ...advances.keys(), ...pl.keys()]) {
    const m = k.split("|")[1];
    if (!byMonth.has(m)) byMonth.set(m, []);
  }

  // Months already submitted / approved / paid keep the rate they were submitted with.
  const frozen = new Map(runs.map((r) => [r._id, r.rates?.[employeeId]]));
  const rateFor = (m: string) => frozen.get(m) ?? emp.hourlyRate;
  const frozenBasic = new Map(runs.map((r) => [r._id, r.basics ? (r.basics[employeeId] ?? 0) : undefined]));
  const basicFor = (m: string) => (emp.category === "permanent" ? (frozenBasic.get(m) ?? emp.basicPay ?? 0) : 0);
  /** PL / holiday dates of a month (Sarvottam, permanent staff); a PL day that is also Present is paid both. */
  // Paid only while the PL switch is on (Settings page), or as the month was frozen.
  const plOn = new Map(runs.map((r) => [r._id, r.switches?.pl ?? DEFAULT_SETTINGS.pl]));
  const plFor = (m: string) => (emp.category === "permanent" && (plOn.get(m) ?? settings.pl) ? (pl.get(`${employeeId}|${m}`) ?? []) : []);

  const summarize = (m: string) => {
    const recs = byMonth.get(m) ?? [];
    const done = recs.filter((r) => r.calc).map((r) => r.calc!);
    // Theka entries when there are any this month, else the older single Theka number: never both.
    const th = effectiveTheka(entryTotals.get(`${employeeId}|${m}`), thekaBy.get(m));
    const s = calculateMonth(m, done, th.minutes, rateFor(m), th.contractPay);
    const t = tea.get(`${employeeId}|${m}`);
    const plList = plFor(m);
    const plRate = plList.length ? plDayRate(m, basicFor(m)) : 0;
    return {
      month: m,
      label: monthLabel(m),
      entries: recs.length,
      openShifts: recs.length - done.length,
      presentDays: s.presentDays,
      workingHours: minutesToHours(s.workingMinutes),
      overtimeHours: minutesToHours(s.overtimeMinutes),
      /** OT typed apart from In / Out (Fill attendance OT field) */
      otHours: minutesToHours(recs.reduce((t, r) => t + (r.otMinutes ?? 0), 0)),
      grossNormalHours: minutesToHours(s.totalHMinutes),
      thekaHours: minutesToHours(s.thekaMinutes),
      normalHours: minutesToHours(s.normalHMinutes),
      payableHours: s.netPayableHours,
      grossPayable: s.grossPayable,
      thekaDeductionAmount: s.thekaDeductionAmount,
      hourlyPayable: s.hourlyPayable,
      contractPay: s.contractPay,
      /** true: Theka hours come from Theka entries (the single Theka number is not used) */
      thekaFromEntries: th.fromEntries,
      /** PL / holiday days and their pay (one day of minimum wages each) */
      plDays: plList.length,
      plDates: plList,
      plDayRate: plRate,
      plPay: plList.length * plRate,
      payableAmount: Math.round((s.payableAmount + plList.length * plRate) * 100) / 100,
      /** Tea taken this month: cups x rate, deducted from the in-hand salary (0 when none entered) */
      teaCups: t?.cups ?? 0,
      teaRate: t?.rate ?? 0,
      teaAmount: t?.amount ?? 0,
      /** Advance cut of the month, deducted from the in-hand salary (0 when none) */
      advance: advances.get(`${employeeId}|${m}`) ?? 0,
      /** Advance still due after this month's cut (0 when nothing is due) */
      advanceDue: advanceDue.get(m) ?? [...advanceDue.entries()].filter(([k]) => k < m).at(-1)?.[1] ?? 0,
    };
  };

  const months = [...byMonth.keys()].sort().reverse().map(summarize);
  const selected = month ?? months[0]?.month ?? null;
  const days = selected
    ? (byMonth.get(selected) ?? []).map((r) => ({
        _id: r._id,
        date: r.date,
        day: dayLabel(r.date).split(",")[0],
        inTime: r.inTime,
        outTime: r.outTime,
        /** Times the hours were counted from (after the In / Out grace), when different */
        inUsed: r.calc?.inUsed && r.calc.inUsed !== r.inTime ? r.calc.inUsed : null,
        outUsed: r.calc?.outUsed && r.calc.outUsed !== r.outTime ? r.calc.outUsed : null,
        pausedSeconds: r.pausedSeconds ?? 0,
        awayMinutes: Math.round((r.pausedSeconds ?? 0) / 60),
        /** OT typed apart from In / Out (already inside workingHours and normalHours) */
        otHours: minutesToHours(r.otMinutes ?? 0),
        workingHours: r.calc ? minutesToHours(r.calc.netMinutes) : null,
        present: r.calc?.presentDays ?? null,
        overtimeHours: r.calc ? minutesToHours(r.calc.overtimeMinutes ?? 0) : null,
        normalHours: r.calc ? minutesToHours(r.calc.hMinutes) : null,
        /** Theka hours recorded for this day (day entries; whole-month entries show only in the month total) */
        thekaHours: minutesToHours(dayTheka.get(`${employeeId}|${r.date}`) ?? 0),
        /** Worked hours minus that day's Theka, taken from the day's H only (e.g. 10h day, H 2h, 5h Theka = 8h paid) */
        paidHours: r.calc ? minutesToHours(dayPaidMinutes(r.calc.netMinutes, r.calc.hMinutes, dayTheka.get(`${employeeId}|${r.date}`) ?? 0)) : null,
        payable: r.calc ? dayPayable(dayPaidMinutes(r.calc.netMinutes, r.calc.hMinutes, dayTheka.get(`${employeeId}|${r.date}`) ?? 0), rateFor(selected)) : null,
        status: r.status,
        isSunday: r.calc?.isSunday ?? false,
        isOvernight: r.calc?.isOvernight ?? false,
      }))
    : [];

  // Theka entered for the whole month (no date) can't be shown on a day; the page shows it as its own line.
  const summary = selected ? (months.find((m) => m.month === selected) ?? summarize(selected)) : null;
  const datedTheka = days.reduce((s, d) => s + d.thekaHours, 0);
  const undatedThekaHours = summary ? Math.max(0, Math.round((summary.thekaHours - datedTheka) * 100) / 100) : 0;

  return {
    employee: { id: emp._id, empCode: emp.empCode, name: emp.name, department: emp.department, category: emp.category, hourlyRate: selected ? rateFor(selected) : emp.hourlyRate },
    months,
    month: selected,
    summary,
    showOt,
    days,
    /** Theka hours of this month entered for the whole month (not on a date) */
    undatedThekaHours,
  };
}

/** The individual monthly tab as CSV, same layout as the old Google Sheet. */
export function employeeSheetCsv(s: Awaited<ReturnType<typeof employeeSheet>>): string {
  const esc = (v: unknown) => {
    const t = String(v ?? "");
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const e = s.employee;
  const lines = [
    [`${e.empCode} - ${e.name}`, COMPANY.category[e.category], s.summary?.label ?? "", `Attendance hourly rate ₹${e.hourlyRate}/hr`].map(esc).join(","),
    "",
    ["Date", "Day", "In Time", "Out Time", "Away (mins)", "Hours Worked", "Present (P)", "Total Working Hours (H)", "Theka Hours", "Normal Hrs (after Theka)", "Payable Amount"].join(","),
    ...s.days.map((d) => [d.date, d.day, d.inTime, d.outTime ?? "", d.awayMinutes, d.workingHours ?? "", d.present ?? "", d.normalHours ?? "", d.thekaHours || "", d.paidHours ?? "", d.payable ?? ""].map(esc).join(",")),
  ];
  if (s.summary) {
    const m = s.summary;
    lines.push("");
    lines.push(["TOTAL (Before Theka)", "", "", "", "", m.workingHours, m.presentDays, m.grossNormalHours, "", "", m.grossPayable].map(esc).join(","));
    lines.push([`Less: Theka Work (H)${s.undatedThekaHours ? ` (incl. ${s.undatedThekaHours}h for the whole month)` : ""}`, "", "", "", "", -m.thekaHours, "", -m.thekaHours, -m.thekaHours, "", -m.thekaDeductionAmount].map(esc).join(","));
    if (m.contractPay) lines.push(["Add: Contract Pay (Theka pieces × rate)", "", "", "", "", "", "", "", "", "", m.contractPay].map(esc).join(","));
    lines.push(["NET PAYABLE (After Theka)", "", "", "", "", m.payableHours, m.presentDays, m.normalHours, "", m.payableHours, m.payableAmount].map(esc).join(","));
    if (m.teaCups) lines.push([`Tea: ${m.teaCups} cups × ₹${m.teaRate.toFixed(2)} (deducted in payroll)`, "", "", "", "", "", "", "", "", "", m.teaAmount].map(esc).join(","));
    if (m.plDays) lines.push([`PL days (${m.plDates.join(", ")}) × ${m.plDayRate}`, "", "", "", "", "", "", "", "", "", m.plPay].map(esc).join(","));
    if (m.advance) lines.push(["Advance cut (deducted in payroll)", "", "", "", "", "", "", "", "", "", m.advance].map(esc).join(","));
  }
  return "﻿" + lines.join("\r\n");
}
