import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee } from "@/lib/schema";
import { basicPayFor, monthlyPayroll } from "@/lib/services/payroll";
import { calculateStatutory, countPayDays, dayPayable } from "@/lib/payroll";
import { employeeSheet } from "@/lib/services/employee-sheet";
import { STATUS_LABEL } from "@/lib/services/locks";
import { currentMonthIST, monthLabel } from "@/lib/dates";

/**
 * One definition of every sheet the system produces. Excel, CSV and Google Sheets are all
 * rendered from these, so the three always show the same numbers in the same columns.
 *
 *   Mega (master) workbook : one tab per month listing every employee + an "Employees" tab
 *   Individual workbook    : "Summary" (all months) + one tab per month with the day-by-day table
 *   Payroll statement      : "Payroll YYYY-MM", the company's payroll sheet layout with PF / ESI and in-hand
 *   Month attendance       : one company list, one month: every day of every employee ("Days") + per-employee totals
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

/** Extra register columns for permanent staff: PF / ESI and the in-hand salary. */
export const PF_COLUMNS: Column[] = [
  { header: "Basic Pay (₹)", kind: "money", width: 13 },
  { header: "Days Worked", kind: "int", width: 11 },
  { header: "PF/ESI Amount (₹)", kind: "money", width: 16 },
  { header: "ESI 0.75% (₹)", kind: "money", width: 13 },
  { header: "PF 12% (₹)", kind: "money", width: 12 },
  { header: "In-hand Salary (₹)", kind: "money", width: 17 },
];

export async function megaMonthTab(month: string, category?: "permanent" | "temporary"): Promise<SheetTab> {
  const p = await monthlyPayroll(month, category);
  const withPf = category !== "temporary";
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
    ...(withPf ? (r.category === "permanent" ? [r.basicPay, r.payDays, r.pfEsiAmount, r.esi, r.pf, r.inHand] : [null, null, null, null, null, r.inHand]) : []),
  ]);
  const t = p.totals;
  const sum = (k: "overtimeHours" | "netPayableHours" | "days") => r2(p.rows.reduce((s, r) => s + r[k], 0));
  return {
    name: month,
    title: [
      `Sukhsa Exports · ${category ? CATEGORY[category] : "All employees"} · ${p.label}`,
      `Payroll status: ${STATUS_LABEL[p.run.status]} · Payable = (Working − Theka) × Rate${withPf ? ` · PF/ESI Amount = Basic × Days Worked (Mon–Sat, full or short) ÷ ${p.rows[0]?.daysInMonth ?? ""} · In-hand = Net Payable − PF − ESI` : ""}`,
      generated(),
    ],
    columns: withPf ? [...MEGA_COLUMNS, ...PF_COLUMNS] : MEGA_COLUMNS,
    rows,
    footer: [
      {
        style: "total",
        cells: [
          "TOTAL",
          `${t.employees} staff`,
          "",
          "",
          null,
          sum("days"),
          t.workingHours,
          t.presentDays,
          sum("overtimeHours"),
          t.thekaHours,
          t.normalHours,
          sum("netPayableHours"),
          t.payableAmount,
          ...(withPf ? [null, t.payDays, t.pfEsiAmount, t.esi, t.pf, t.inHand] : []),
        ],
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
      { header: "Basic Pay / Month (₹)", kind: "money", width: 20 },
      { header: "Father's Name", kind: "text", width: 24 },
    ],
    rows: emps.map((e) => [
      e.empCode,
      e.name,
      e.department || "",
      CATEGORY[e.category],
      e.hourlyRate,
      e.breakMinutes,
      e.supervisorId ? (supName.get(e.supervisorId) ?? "") : "",
      e.active ? "Active" : "Inactive",
      e.category === "permanent" ? (e.basicPay ?? 0) : null,
      e.fatherName ?? "",
    ]),
    footer: [],
  };
}

export const PF_ESI_COLUMNS: Column[] = [
  { header: "Sr No", kind: "int", width: 6 },
  { header: "Employee ID", kind: "text", width: 12 },
  { header: "Worker Name", kind: "text", width: 24 },
  { header: "Father's Name", kind: "text", width: 24 },
  { header: "Minimum Wages (₹)", kind: "money", width: 16 },
  { header: "Total Days", kind: "int", width: 11 },
  { header: "Amount (₹)", kind: "money", width: 13 },
  { header: "ESI 0.75% (₹)", kind: "money", width: 13 },
  { header: "PF 12% (₹)", kind: "money", width: 12 },
  { header: "Net Amount (₹)", kind: "money", width: 14 },
  { header: "Days in Month", kind: "int", width: 12 },
  { header: "Net Payable (₹)", kind: "money", width: 15 },
  { header: "In-hand Salary (₹)", kind: "money", width: 17 },
];

/** Payroll of one month in the company's payroll sheet layout (PF / ESI for permanent staff, in-hand for all). */
export async function pfEsiTab(month: string, category?: "permanent" | "temporary"): Promise<SheetTab> {
  const p = await monthlyPayroll(month, category);
  const t = p.totals;
  const dim = p.rows[0]?.daysInMonth ?? calculateStatutory(month, 0, 0).daysInMonth;
  return {
    name: `Payroll ${month}`,
    title: [
      `Sukhsa Exports · Payroll of ${p.label} · ${category ? CATEGORY[category] : "All employees"}`,
      `Total Days = days worked Mon–Sat (full or short) · Amount = Minimum Wages × Total Days ÷ ${dim} (month without Sundays) · ESI 0.75% · PF 12% · In-hand = Net Payable − PF − ESI · Payroll ${STATUS_LABEL[p.run.status]}`,
      generated(),
    ],
    columns: PF_ESI_COLUMNS,
    rows: p.rows.map((r, i) => {
      const pf = r.basicPay > 0;
      return [i + 1, r.empCode, r.name, r.fatherName, pf ? r.basicPay : null, r.payDays, pf ? r.pfEsiAmount : null, pf ? r.esi : null, pf ? r.pf : null, pf ? r.pfEsiAmount - r.esi - r.pf : null, r.daysInMonth, r.payableAmount, r.inHand];
    }),
    footer: [
      {
        style: "total",
        cells: ["TOTAL", `${t.employees} staff`, "", "", null, t.payDays, t.pfEsiAmount, t.esi, t.pf, t.pfEsiAmount - t.esi - t.pf, null, t.payableAmount, t.inHand],
      },
    ],
  };
}

/** Payroll workbook: one statement tab per month (newest first). */
export async function pfEsiWorkbook(months?: string[], category?: "permanent" | "temporary"): Promise<Workbook> {
  const list = months?.length ? months : await monthsWithData();
  const tabs: SheetTab[] = [];
  for (const m of list) tabs.push(await pfEsiTab(m, category));
  return { title: `Sukhsa Exports · Payroll · ${category ? CATEGORY[category] : "All employees"}`, tabs };
}

/** The mega workbook: a tab per month (newest first; PF / ESI are columns of it) + Employees. */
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
      ...(e.category === "permanent"
        ? ([
            { header: "ESI (₹)", kind: "money", width: 11 },
            { header: "PF (₹)", kind: "money", width: 11 },
            { header: "In-hand (₹)", kind: "money", width: 14 },
          ] as Column[])
        : []),
    ],
    rows: [],
    footer: [],
  };
  const permanent = e.category === "permanent";

  const tabs: SheetTab[] = [];
  for (const month of months) {
    const s = await employeeSheet(employeeId, month);
    const m = s.summary;
    if (!m) continue;
    const st = permanent ? calculateStatutory(month, countPayDays(s.days.filter((d) => d.outTime)), await basicPayFor(month, employeeId)) : null;
    const inHand = st ? r2(m.payableAmount - st.pf - st.esi) : m.payableAmount;
    summary.rows.push([
      m.label,
      m.entries,
      m.presentDays,
      m.workingHours,
      m.overtimeHours,
      m.thekaHours,
      m.normalHours,
      m.payableHours,
      s.employee.hourlyRate,
      m.grossPayable,
      m.thekaDeductionAmount,
      m.payableAmount,
      ...(st ? [st.esi, st.pf, inHand] : []),
    ]);
    const pfLines: SheetTab["footer"] = st
      ? [
          { style: "less", cells: [`Less: ESI 0.75% of ₹${st.amount} (${st.payDays} days worked)`, "", "", "", null, null, null, null, null, -st.esi, ""] },
          { style: "less", cells: [`Less: PF 12% of ₹${st.amount}`, "", "", "", null, null, null, null, null, -st.pf, ""] },
          { style: "net", cells: ["IN-HAND SALARY", "", "", "", null, null, null, null, null, inHand, ""] },
        ]
      : [];
    tabs.push({
      name: month,
      title: [
        employeeLine(e.empCode, e.name),
        `${cat} · ${e.department || "No department"} · ${m.label} · Rate ₹${s.employee.hourlyRate.toFixed(2)}/hr${st ? ` · Basic ₹${st.basicPay}/month · ${st.daysInMonth} days without Sundays` : ""}`,
        generated(),
      ],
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
        ...pfLines,
      ],
    });
  }
  if (summary.rows.length) {
    const sum = (i: number) => r2(summary.rows.reduce((t, r) => t + Number(r[i] ?? 0), 0));
    summary.footer.push({ style: "total", cells: ["ALL MONTHS", sum(1), sum(2), sum(3), sum(4), sum(5), sum(6), sum(7), null, sum(9), sum(10), sum(11), ...(permanent ? [sum(12), sum(13), sum(14)] : [])] });
  }
  return { title: `${e.empCode} – ${e.name} – Attendance`, tabs: [summary, ...tabs] };
}

// ---------- Month attendance (one company list, one month) ----------

export const CAT_LABEL = { permanent: "Permanent", temporary: "Temporary" } as const;

export const MONTH_DAY_COLUMNS: Column[] = [
  { header: "Employee ID", kind: "text", width: 12 },
  { header: "Employee Name", kind: "text", width: 24 },
  ...DAY_COLUMNS,
];

/** Every attendance day of one company list in one month, one row per employee per day. Importable as is. */
export async function monthDaysTab(month: string, category: "permanent" | "temporary"): Promise<SheetTab> {
  const db = await getDb();
  const p = await monthlyPayroll(month, category);
  const emp = new Map(p.rows.map((r) => [r.employeeId, r]));
  const recs = (await db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ month, employeeId: { $in: [...emp.keys()] } }).toArray()).sort(
    (a, b) => (emp.get(a.employeeId)!.empCode.localeCompare(emp.get(b.employeeId)!.empCode) || a.date.localeCompare(b.date)),
  );
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const rows: Cell[][] = recs.map((r) => {
    const e = emp.get(r.employeeId)!;
    const c = r.calc;
    return [
      e.empCode,
      e.name,
      r.date,
      DAY[new Date(`${r.date}T00:00:00Z`).getUTCDay()],
      r.inTime,
      r.outTime ?? "",
      Math.round((r.pausedSeconds ?? 0) / 60),
      c ? r2(c.netMinutes / 60) : null,
      c ? c.presentDays : null,
      c ? r2((c.overtimeMinutes ?? 0) / 60) : null,
      c ? r2(c.hMinutes / 60) : null,
      c ? dayPayable(c.netMinutes, e.hourlyRate) : null,
      c ? (STATUS_WORD[c.status] ?? c.status) : "No Out",
    ];
  });
  const sum = (i: number) => r2(rows.reduce((t, r) => t + Number(r[i] ?? 0), 0));
  return {
    name: `Days ${month}`,
    title: [
      `Sukhsa Exports · ${CATEGORY[category]} · Attendance · ${monthLabel(month)}`,
      "Edit In Time / Out Time / Away (mins) or add a row for a missing day (Employee ID + Date + In + Out), then use “Pull edits” in the panel. Leave a day out for absent.",
      generated(),
    ],
    columns: MONTH_DAY_COLUMNS,
    rows,
    footer: rows.length
      ? [{ style: "total", cells: ["TOTAL", `${new Set(recs.map((r) => r.employeeId)).size} staff`, `${rows.length} days`, "", "", "", null, sum(7), sum(8), sum(9), sum(10), sum(11), ""] }]
      : [],
  };
}

/** Month attendance workbook for one company list: day-by-day + per-employee totals. */
export async function monthAttendanceWorkbook(month: string, category: "permanent" | "temporary"): Promise<Workbook> {
  const totals = await megaMonthTab(month, category);
  totals.name = `Totals ${month}`;
  return { title: `Sukhsa Exports – ${CAT_LABEL[category]} – Attendance – ${monthLabel(month)}`, tabs: [await monthDaysTab(month, category), totals] };
}

/** Payroll of a month as its own workbook: all staff, then each company list. */
export async function payrollMonthWorkbook(month: string): Promise<Workbook> {
  const all = await pfEsiTab(month);
  const perm = await pfEsiTab(month, "permanent");
  const temp = await pfEsiTab(month, "temporary");
  all.name = "All employees";
  perm.name = "Permanent";
  temp.name = "Temporary";
  return { title: `Sukhsa Exports – Payroll of ${monthLabel(month)}`, tabs: [all, perm, temp] };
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
