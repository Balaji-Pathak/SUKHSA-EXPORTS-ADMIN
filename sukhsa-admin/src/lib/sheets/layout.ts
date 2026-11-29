import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee } from "@/lib/schema";
import { monthlyPayroll } from "@/lib/services/payroll";
import { employeeSheet } from "@/lib/services/employee-sheet";
import { STATUS_LABEL } from "@/lib/services/locks";
import { currentMonthIST, monthLabel } from "@/lib/dates";

/**
 * One definition of every sheet the system produces. Excel, CSV and Google Sheets are all
 * rendered from these, so the three always show the same numbers in the same columns.
 *
 *   Mega (master) workbook : one tab per month listing every employee + an "Employees" tab
 *   Individual workbook    : "Summary" (all months) + one tab per month with the day-by-day table
 */

export type Cell = string | number | null;
export type ColKind = "text" | "int" | "hours" | "money" | "rate";
export interface Column {
  header: string;
  kind: ColKind;
  width: number; // characters
}
export interface SheetTab {
  /** Tab name; month tabs are "YYYY-MM" so imports can find the month. */
  name: string;
  /** Lines above the table (first one = title). */
  title: string[];
  columns: Column[];
  rows: Cell[][];
  /** Total rows under the table, each with a style. */
  footer: { cells: Cell[]; style: "total" | "less" | "net" }[];
}
export interface Workbook {
  /** File / spreadsheet title */
  title: string;
  tabs: SheetTab[];
}

const CATEGORY = { permanent: "Sukhsa Export Permanent", temporary: "Sukhsa Export Temporary" } as const;
const r2 = (n: number) => Math.round(n * 100) / 100;
const generated = () =>
  `Generated ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} (IST) · Sukhsa Exports Admin`;

/** Months that have attendance or Theka, newest first (always includes the current month). */
export async function monthsWithData(employeeId?: string): Promise<string[]> {
  const db = await getDb();
  const filter = employeeId ? { employeeId } : {};
  const months = (await db.collection<AttendanceRecord>(COLLECTIONS.attendance).distinct("month", filter)) as string[];
  const theka = (await db.collection(COLLECTIONS.monthlyTheka).distinct("month", filter)) as string[];
  const set = new Set([...months, ...theka]);
  if (!employeeId) set.add(currentMonthIST());
  return [...set].sort().reverse();
}

// ---------- Mega (master) ----------

export const MEGA_COLUMNS: Column[] = [
  { header: "Employee ID", kind: "text", width: 12 },
  { header: "Employee Name", kind: "text", width: 26 },
  { header: "Department", kind: "text", width: 14 },
  { header: "Category", kind: "text", width: 11 },
  { header: "Hourly Rate (₹)", kind: "rate", width: 14 },
  { header: "Days", kind: "int", width: 7 },
  { header: "Working Hours", kind: "hours", width: 14 },
  { header: "Present (P)", kind: "int", width: 11 },
  { header: "Overtime (h)", kind: "hours", width: 12 },
  { header: "Theka Work (H)", kind: "hours", width: 14 },
  { header: "Normal Hours (H)", kind: "hours", width: 16 },
  { header: "Net Payable Hours", kind: "hours", width: 17 },
  { header: "Net Payable (₹)", kind: "money", width: 16 },
];

export async function megaMonthTab(month: string, category?: "permanent" | "temporary"): Promise<SheetTab> {
  const p = await monthlyPayroll(month, category);
  const rows: Cell[][] = p.rows.map((r) => [
    r.empCode,
    r.name,
    r.department || "",
    r.category === "permanent" ? "Permanent" : "Temporary",
    r.hourlyRate,
    r.days,
    r.workingHours,
    r.presentDays,
    r.overtimeHours,
    r.thekaHours,
    r.normalHours,
    r.netPayableHours,
    r.payableAmount,
  ]);
  const t = p.totals;
  const sum = (k: "overtimeHours" | "netPayableHours" | "days") => r2(p.rows.reduce((s, r) => s + r[k], 0));
  return {
    name: month,
    title: [
      `Sukhsa Exports · ${category ? CATEGORY[category] : "All employees"} · ${p.label}`,
      `Payroll status: ${STATUS_LABEL[p.run.status]} · Payable = (Working − Theka) × Rate`,
      generated(),
    ],
    columns: MEGA_COLUMNS,
    rows,
    footer: [
      {
        style: "total",
        cells: ["TOTAL", `${t.employees} staff`, "", "", null, sum("days"), t.workingHours, t.presentDays, sum("overtimeHours"), t.thekaHours, t.normalHours, sum("netPayableHours"), t.payableAmount],
      },
    ],
  };
}

export async function employeesTab(category?: "permanent" | "temporary"): Promise<SheetTab> {
  const db = await getDb();
  const filter: Record<string, unknown> = category ? { category } : {};
  const [emps, sups] = await Promise.all([
    db.collection<Employee>(COLLECTIONS.employees).find(filter).sort({ empCode: 1 }).toArray(),
    db.collection(COLLECTIONS.users).find({ role: "supervisor" }, { projection: { email: 1, displayName: 1 } }).toArray(),
  ]);
  const supName = new Map(sups.map((s) => [String(s._id), String(s.displayName || s.email)]));
  return {
    name: "Employees",
    title: [`Sukhsa Exports · Employee directory · ${category ? CATEGORY[category] : "All employees"}`, generated()],
    columns: [
      { header: "Employee ID", kind: "text", width: 12 },
      { header: "Employee Name", kind: "text", width: 26 },
      { header: "Department", kind: "text", width: 14 },
      { header: "Category", kind: "text", width: 24 },
      { header: "Hourly Rate (₹)", kind: "rate", width: 14 },
      { header: "Break (min)", kind: "int", width: 11 },
      { header: "Supervisor", kind: "text", width: 22 },
      { header: "Status", kind: "text", width: 10 },
    ],
    rows: emps.map((e) => [e.empCode, e.name, e.department || "", CATEGORY[e.category], e.hourlyRate, e.breakMinutes, e.supervisorId ? (supName.get(e.supervisorId) ?? "") : "", e.active ? "Active" : "Inactive"]),
    footer: [],
  };
}

/** The mega workbook: a tab per month (newest first) + Employees. */
export async function megaWorkbook(opts: { months?: string[]; category?: "permanent" | "temporary" } = {}): Promise<Workbook> {
  const months = opts.months?.length ? opts.months : await monthsWithData();
  const tabs: SheetTab[] = [];
  for (const m of months) tabs.push(await megaMonthTab(m, opts.category));
  tabs.push(await employeesTab(opts.category));
  return { title: `Sukhsa Exports · ${opts.category ? CATEGORY[opts.category] : "All employees"} · Master Attendance`, tabs };
}

// ---------- Individual ----------

export const DAY_COLUMNS: Column[] = [
  { header: "Date", kind: "text", width: 12 },
  { header: "Day", kind: "text", width: 7 },
  { header: "In Time", kind: "text", width: 9 },
  { header: "Out Time", kind: "text", width: 9 },
  { header: "Away (mins)", kind: "int", width: 11 },
  { header: "Working Hours", kind: "hours", width: 14 },
  { header: "Present (P)", kind: "int", width: 11 },
  { header: "Overtime (hrs)", kind: "hours", width: 14 },
  { header: "Normal Hours (H)", kind: "hours", width: 16 },
  { header: "Payable Amount (₹)", kind: "money", width: 18 },
  { header: "Status", kind: "text", width: 12 },
];

const STATUS_WORD: Record<string, string> = { completed: "Done", short_shift: "Short", on_duty: "Inside", open: "No Out" };

/** "Employee: EMP-001 · Ramu Ram" — the import reads the employee code from this line. */
export const employeeLine = (empCode: string, name: string) => `Employee: ${empCode} · ${name}`;

export async function individualWorkbook(employeeId: string, onlyMonths?: string[]): Promise<Workbook> {
  const base = await employeeSheet(employeeId);
  const e = base.employee;
  const cat = CATEGORY[e.category];
  const months = (onlyMonths?.length ? onlyMonths : base.months.map((m) => m.month)).slice().sort().reverse();

  const summary: SheetTab = {
    name: "Summary",
    title: [employeeLine(e.empCode, e.name), `${cat} · ${e.department || "No department"} · Monthly summary`, generated()],
    columns: [
      { header: "Month", kind: "text", width: 16 },
      { header: "Days", kind: "int", width: 7 },
      { header: "Present (P)", kind: "int", width: 11 },
      { header: "Working Hours", kind: "hours", width: 14 },
      { header: "Overtime (h)", kind: "hours", width: 12 },
      { header: "Theka Work (H)", kind: "hours", width: 14 },
      { header: "Normal Hours (H)", kind: "hours", width: 16 },
      { header: "Net Payable Hours", kind: "hours", width: 17 },
      { header: "Hourly Rate (₹)", kind: "rate", width: 14 },
      { header: "Gross (₹)", kind: "money", width: 14 },
      { header: "Theka Deduction (₹)", kind: "money", width: 18 },
      { header: "Net Payable (₹)", kind: "money", width: 16 },
    ],
    rows: [],
    footer: [],
  };

  const tabs: SheetTab[] = [];
  for (const month of months) {
    const s = await employeeSheet(employeeId, month);
    const m = s.summary;
    if (!m) continue;
    summary.rows.push([m.label, m.entries, m.presentDays, m.workingHours, m.overtimeHours, m.thekaHours, m.normalHours, m.payableHours, s.employee.hourlyRate, m.grossPayable, m.thekaDeductionAmount, m.payableAmount]);
    tabs.push({
      name: month,
      title: [employeeLine(e.empCode, e.name), `${cat} · ${e.department || "No department"} · ${m.label} · Rate ₹${s.employee.hourlyRate.toFixed(2)}/hr`, generated()],
      columns: DAY_COLUMNS,
      rows: s.days.map((d) => [
        d.date,
        d.day,
        d.inTime,
        d.outTime ?? "",
        d.awayMinutes,
        d.workingHours,
        d.present,
        d.overtimeHours,
        d.normalHours,
        d.payable,
        STATUS_WORD[d.status] ?? d.status,
      ]),
      footer: [
        { style: "total", cells: ["TOTAL (Before Theka)", "", "", "", null, m.workingHours, m.presentDays, m.overtimeHours, m.grossNormalHours, m.grossPayable, ""] },
        { style: "less", cells: ["Less: Theka Work (H)", "", "", "", null, -m.thekaHours, null, null, -m.thekaHours, -m.thekaDeductionAmount, ""] },
        { style: "net", cells: ["NET PAYABLE (After Theka)", "", "", "", null, m.payableHours, m.presentDays, m.overtimeHours, m.normalHours, m.payableAmount, ""] },
      ],
    });
  }
  if (summary.rows.length) {
    const sum = (i: number) => r2(summary.rows.reduce((t, r) => t + Number(r[i] ?? 0), 0));
    summary.footer.push({ style: "total", cells: ["ALL MONTHS", sum(1), sum(2), sum(3), sum(4), sum(5), sum(6), sum(7), null, sum(9), sum(10), sum(11)] });
  }
  return { title: `${e.empCode} – ${e.name} – Attendance`, tabs: [summary, ...tabs] };
}

// ---------- CSV ----------

/** One tab as CSV (opens in Excel; UTF-8 BOM so ₹ shows correctly). */
export function tabToCsv(tab: SheetTab): string {
  const esc = (v: Cell) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ...tab.title.map((t) => esc(t)),
    "",
    tab.columns.map((c) => esc(c.header)).join(","),
    ...tab.rows.map((r) => r.map(esc).join(",")),
    ...tab.footer.map((f) => f.cells.map(esc).join(",")),
  ];
  return "﻿" + lines.join("\r\n");
}

export const monthTitle = monthLabel;
