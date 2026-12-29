import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee, type MonthlyTheka, type PayrollRun } from "@/lib/schema";
import { calculateMonth, calculateStatutory, countPayDays, inHandSalary, isSundayDate, minutesToHours, pfEsiMinFor, plDayRate } from "@/lib/payroll";
import { monthLabel } from "@/lib/dates";
import { getRun, STATUS_LABEL } from "./locks";
import { effectiveTheka, thekaTotals, type ThekaTotal } from "./theka";
import { teaTotals, type TeaTotal } from "./tea";
import { advanceTotals } from "./advance";
import { plDates } from "./pl";
import { getSettings } from "./settings";
import { COMPANY } from "@/lib/company";
import { DEFAULT_SETTINGS, type PayrollSwitches } from "@/lib/settings";

export interface PayrollRow {
  employeeId: string;
  empCode: string;
  name: string;
  department: string;
  category: "permanent" | "temporary";
  hourlyRate: number;
  days: number;
  workingHours: number;
  presentDays: number;
  thekaHours: number;
  normalHours: number;
  overtimeHours: number;
  otHours: number;
  grossPayable: number;
  thekaDeductionAmount: number;
  netPayableHours: number;
  /** (Working - Theka taken from H) hours x rate */
  hourlyPayable: number;
  /** Theka (contract) work: pieces x per-piece rate */
  contractPay: number;
  /** PL / holiday days (Sarvottam, permanent staff), pay for one such day, and their pay */
  plDays: number;
  plDayRate: number;
  plPay: number;
  /** Net Payable = hourly pay + contract pay + PL pay */
  payableAmount: number;
  openShifts: number;
  /** PF & ESI (permanent staff with a basic pay; 0 otherwise) */
  fatherName: string;
  basicPay: number;
  /** Days for PF / ESI: completed Mon-Sat shifts (full or short) plus PL days */
  payDays: number;
  daysInMonth: number;
  pfEsiAmount: number;
  esi: number;
  pf: number;
  /** Tea taken in the month (cups) and its rate; 0 when none entered */
  teaCups: number;
  teaRate: number;
  /** Tea expense = cups x rate, deducted from the in-hand salary */
  teaAmount: number;
  /** Advance cut of the month (whole rupees), deducted from the in-hand salary; 0 when none */
  advance: number;
  /** Net Payable (₹) - PF - ESI - Tea - Advance: what the employee is paid */
  inHand: number;
}

/**
 * Monthly payroll, same columns as the master Google Sheet.
 * Lists every active employee (zeros if no attendance) plus inactive ones who worked that month.
 */
export async function monthlyPayroll(month: string, category?: "permanent" | "temporary") {
  return (await monthlyPayrolls([month], category))[0];
}

/**
 * Payroll for one or more months in a single database round trip (4 queries side by side), e.g. the CEO's
 * 6-month trend. Employees are read in the same round trip and filtered here (active, or worked that month),
 * so a page doesn't wait for the attendance first and then for the employees.
 */
export async function monthlyPayrolls(months: string[], category?: "permanent" | "temporary") {
  const db = await getDb();
  const [records, theka, runs, allEmployees, entryTotals, tea, advances, pl, settings] = await Promise.all([
    // Large batches: months of attendance arrive in one reply instead of several follow-up round trips.
    db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ month: { $in: months } }, { projection: { employeeId: 1, calc: 1, month: 1, date: 1 }, batchSize: 20000 }).toArray(),
    db.collection<MonthlyTheka>(COLLECTIONS.monthlyTheka).find({ month: { $in: months } }).toArray(),
    db.collection<PayrollRun>(COLLECTIONS.payrollRuns).find({ _id: { $in: months } }).toArray(),
    db.collection<Employee>(COLLECTIONS.employees).find(category ? { category } : {}).sort({ empCode: 1 }).toArray(),
    // Theka entries: contract pay and Theka hours per employee and month
    thekaTotals({ months }),
    // Tea expenses (cups x rate) per employee and month: deducted from in-hand
    teaTotals({ months }),
    // Advance cuts per employee and month: deducted from in-hand
    advanceTotals({ months }),
    // PL / holiday days (Sarvottam)
    plDates({ months }),
    // PF / ESI / PL switches (Settings page) for months that aren't frozen yet
    getSettings(),
  ]);
  return months.map((month) =>
    buildPayroll(
      month,
      category,
      records.filter((r) => r.month === month),
      theka.filter((t) => t.month === month),
      runs.find((r) => r._id === month) ?? null,
      allEmployees,
      entryTotals,
      tea,
      advances,
      pl,
      { pf: settings.pf, esi: settings.esi, pl: settings.pl },
    ),
  );
}

function buildPayroll(month: string, category: "permanent" | "temporary" | undefined, records: AttendanceRecord[], theka: MonthlyTheka[], run: PayrollRun | null, allEmployees: Employee[], entryTotals: Map<string, ThekaTotal>, tea: Map<string, TeaTotal>, advances: Map<string, number>, pl: Map<string, string[]>, current: PayrollSwitches) {
  const byEmp = new Map<string, AttendanceRecord[]>();
  for (const r of records) byEmp.set(r.employeeId, [...(byEmp.get(r.employeeId) ?? []), r]);
  const thekaBy = new Map(theka.map((t) => [t.employeeId, t.thekaMinutes]));

  // Every active employee, plus inactive ones who worked, did Theka work, or have tea, an advance cut or PL that month.
  const employees = allEmployees.filter((e) => e.active || byEmp.has(e._id) || entryTotals.has(`${e._id}|${month}`) || tea.has(`${e._id}|${month}`) || advances.has(`${e._id}|${month}`) || pl.has(`${e._id}|${month}`));

  // A submitted / approved / paid month keeps the rates it was submitted with.
  const frozen = run && ["submitted", "approved", "paid"].includes(run.status);
  const frozenRates = frozen ? (run.rates ?? null) : null;
  const frozenBasics = frozen ? (run.basics ?? null) : null;
  // PF / ESI days: the month's rule (4 h from Dec 2026, 5.5 h before), or the rule the month was frozen with (months frozen before it: any length).
  const pfEsiMin = frozen ? (run.pfEsiMinMinutes ?? 0) : pfEsiMinFor(month);
  // PF / ESI / PL switches: the Settings page now, or the ones the month was frozen with (older frozen months: PF and ESI on).
  const switches: PayrollSwitches = frozen ? (run.switches ?? { pf: true, esi: true, pl: DEFAULT_SETTINGS.pl }) : current;
  const rows: PayrollRow[] = employees.map((e) => {
    const recs = byEmp.get(e._id) ?? [];
    const done = recs.filter((r) => r.calc).map((r) => r.calc!);
    const rate = frozenRates?.[e._id] ?? e.hourlyRate;
    // Theka entries when there are any this month, else the older single Theka number: never both.
    const th = effectiveTheka(entryTotals.get(`${e._id}|${month}`), thekaBy.get(e._id));
    const m = calculateMonth(month, done, th.minutes, rate, th.contractPay);
    const basic = e.category === "permanent" ? (frozenBasics?.[e._id] ?? e.basicPay ?? 0) : 0;
    // PL days: paid one day of minimum wages each (permanent staff only). A PL day that is also Present (working on a
    // holiday) is paid both: the PL day and the hours. For PF / ESI it is still one day.
    const plList = switches.pl && e.category === "permanent" ? (pl.get(`${e._id}|${month}`) ?? []) : [];
    const plDays = plList.length;
    const counted = new Set(recs.filter((r) => r.calc && countPayDays([r.calc], pfEsiMin) > 0).map((r) => r.date));
    const plRate = plDays ? plDayRate(month, basic) : 0;
    const plPay = plDays * plRate;
    const payable = Math.round((m.payableAmount + plPay) * 100) / 100;
    // (a PL Sunday is paid but, like any Sunday, is not a PF / ESI day)
    const payDays = countPayDays(done, pfEsiMin) + plList.filter((d) => !counted.has(d) && !isSundayDate(d)).length;
    const st = calculateStatutory(month, payDays, basic, switches);
    const t = tea.get(`${e._id}|${month}`);
    const advance = advances.get(`${e._id}|${month}`) ?? 0;
    return {
      employeeId: e._id,
      empCode: e.empCode,
      name: e.name,
      department: e.department,
      category: e.category,
      hourlyRate: rate,
      days: m.days,
      workingHours: minutesToHours(m.workingMinutes),
      presentDays: m.presentDays,
      thekaHours: minutesToHours(m.thekaMinutes),
      normalHours: minutesToHours(m.normalHMinutes),
      overtimeHours: minutesToHours(m.overtimeMinutes),
      /** OT typed apart from In / Out (Fill attendance OT field), already inside the hours */
      otHours: minutesToHours(recs.reduce((s, r) => s + (r.calc?.otMinutes ?? 0), 0)),
      grossPayable: m.grossPayable,
      thekaDeductionAmount: m.thekaDeductionAmount,
      hourlyPayable: m.hourlyPayable,
      contractPay: m.contractPay,
      netPayableHours: m.netPayableHours,
      plDays,
      plDayRate: plRate,
      plPay,
      payableAmount: payable,
      openShifts: recs.length - done.length,
      fatherName: e.fatherName ?? "",
      basicPay: basic,
      payDays,
      daysInMonth: st.daysInMonth,
      pfEsiAmount: st.amount,
      esi: st.esi,
      pf: st.pf,
      teaCups: t?.cups ?? 0,
      teaRate: t?.rate ?? 0,
      teaAmount: t?.amount ?? 0,
      advance,
      inHand: inHandSalary(payable, st.pf, st.esi, t?.amount ?? 0, advance),
    };
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const totals = rows.reduce(
    (t, r) => ({
      employees: t.employees + 1,
      workingHours: round2(t.workingHours + r.workingHours),
      presentDays: t.presentDays + r.presentDays,
      thekaHours: round2(t.thekaHours + r.thekaHours),
      normalHours: round2(t.normalHours + r.normalHours),
      hourlyPayable: round2(t.hourlyPayable + r.hourlyPayable),
      contractPay: round2(t.contractPay + r.contractPay),
      plDays: t.plDays + r.plDays,
      plPay: t.plPay + r.plPay,
      payableAmount: round2(t.payableAmount + r.payableAmount),
      openShifts: t.openShifts + r.openShifts,
      payDays: t.payDays + r.payDays,
      pfEsiAmount: t.pfEsiAmount + r.pfEsiAmount,
      esi: t.esi + r.esi,
      pf: t.pf + r.pf,
      teaCups: t.teaCups + r.teaCups,
      teaAmount: round2(t.teaAmount + r.teaAmount),
      advance: t.advance + r.advance,
      inHand: round2(t.inHand + r.inHand),
    }),
    { employees: 0, workingHours: 0, presentDays: 0, thekaHours: 0, normalHours: 0, hourlyPayable: 0, contractPay: 0, plDays: 0, plPay: 0, payableAmount: 0, openShifts: 0, payDays: 0, pfEsiAmount: 0, esi: 0, pf: 0, teaCups: 0, teaAmount: 0, advance: 0, inHand: 0 },
  );

  const status = run?.status ?? "draft";
  return {
    month,
    label: monthLabel(month),
    category: category ?? "all",
    /** Minimum net minutes a day needed to count for PF / ESI this month. */
    pfEsiMinMinutes: pfEsiMin,
    /** PF / ESI / PL switches used for this month */
    switches,
    run: { status, statusLabel: STATUS_LABEL[status], frozen: status === "submitted" || status === "approved" || status === "paid", submitted: run?.submitted ?? null, approved: run?.approved ?? null, paid: run?.paid ?? null, note: run?.note ?? null, events: run?.events ?? [], remarks: run?.remarks ?? [] },
    rows,
    totals,
  };
}

/** Basic pay used for PF / ESI in a month: the frozen value once the month is submitted, else the employee's current one. */
export async function basicPayFor(month: string, employeeId: string): Promise<number> {
  const run = await getRun(month);
  if (run && ["submitted", "approved", "paid"].includes(run.status) && run.basics) return run.basics[employeeId] ?? 0;
  const db = await getDb();
  const e = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId }, { projection: { basicPay: 1, category: 1 } });
  return e?.category === "permanent" ? (e.basicPay ?? 0) : 0;
}

/** CSV that opens directly in Excel (UTF-8 BOM so ₹ and Hindi names show correctly). */
export function payrollCsv(p: Awaited<ReturnType<typeof monthlyPayroll>>): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Employee ID", "Employee Name", "Department", "Category", "Attendance Hourly Rate", "Hours Worked", "Present (P)", "Theka Work (H)", "Total Working Hours (H)", "Net Payable Hours", "Hourly Pay", "Contract Pay", ...(p.switches.pl ? ["PL Days", "PL Pay"] : []), "Net Payable", "ESI", "PF", "Tea Cups", "Tea Rate (per cup)", "Tea Expense", "Advance Cut", "In-hand"];
  const lines = p.rows.map((r) =>
    [r.empCode, r.name, r.department, r.category, r.hourlyRate, r.workingHours, r.presentDays, r.thekaHours, r.normalHours, r.netPayableHours, r.hourlyPayable, r.contractPay, ...(p.switches.pl ? [r.plDays || "", r.plPay || ""] : []), r.payableAmount, r.esi, r.pf, r.teaCups || "", r.teaCups ? r.teaRate : "", r.teaAmount || "", r.advance, r.inHand].map(esc).join(","),
  );
  const t = p.totals;
  lines.push(["TOTAL", `${t.employees} Staff`, "", "", "", t.workingHours, t.presentDays, t.thekaHours, t.normalHours, "", t.hourlyPayable, t.contractPay, ...(p.switches.pl ? [t.plDays, t.plPay] : []), t.payableAmount, t.esi, t.pf, t.teaCups, "", t.teaAmount, t.advance, t.inHand].map(esc).join(","));
  return "﻿" + [`${COMPANY.name} payroll,${esc(p.label)},${esc(p.run.statusLabel)}`, "", head.join(","), ...lines].join("\r\n");
}
