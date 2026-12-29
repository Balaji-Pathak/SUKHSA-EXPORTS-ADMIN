import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee } from "@/lib/schema";
import { monthlyPayroll } from "@/lib/services/payroll";
import { netPayroll } from "@/lib/payroll-summary";
import { calculateStatutory, dayPaidMinutes, dayPayable } from "@/lib/payroll";
import { employeeSheet } from "@/lib/services/employee-sheet";
import { STATUS_LABEL } from "@/lib/services/locks";
import { thekaByDay } from "@/lib/services/theka";
import { currentMonthIST, monthLabel } from "@/lib/dates";
import { COMPANY } from "@/lib/company";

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
/** qty = a plain number (stock, weight): no ₹, decimals only when there are some */
/** hm = hours shown as hours:minutes (4.25 -> 4:15); the cell holds a time, so sums stay right */
export type ColKind = "text" | "int" | "hours" | "hm" | "money" | "rupees" | "rate" | "qty";
/** The value written in a cell: an "hm" column turns hours (4.25) into a time of day-fraction, to whole minutes. */
export const sheetValue = (kind: ColKind | undefined, v: Cell): Cell => (kind === "hm" && typeof v === "number" ? Math.round(v * 60) / 1440 : v);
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
  /** Words shown after the number in a money cell, e.g. "₹500.00 (from Theka)". The cell stays a number, so sums work. `row` / `col` count from 0 in `rows`. */
  notes?: { row: number; col: number; text: string }[];
  /** "a4": laid out to print on one A4 portrait page */
  print?: "a4";
}
export interface Workbook {
  /** File / spreadsheet title */
  title: string;
  tabs: SheetTab[];
}

const CATEGORY = COMPANY.category;

/** The OT column (Fill attendance OT field): hours and minutes typed apart from In / Out. */
const OT_COLUMN: Column = { header: "OT Hours (h:mm)", kind: "hm", width: 14 };
const OT_NOTE = "OT Hours = overtime typed apart from In / Out: paid at the hourly rate and inside Hours Worked and H, but it never makes a day Present (8h+ from In / Out) or a PF day";
/** Put a column in at `at`, with a value for every row and every footer line. */
function insertColumn(tab: SheetTab, at: number, col: Column, rowValues: Cell[], footerValues: Cell[]) {
  tab.columns = [...tab.columns.slice(0, at), col, ...tab.columns.slice(at)];
  tab.rows = tab.rows.map((row, i) => [...row.slice(0, at), rowValues[i] ?? null, ...row.slice(at)]);
  tab.footer = tab.footer.map((f, i) => ({ ...f, cells: [...f.cells.slice(0, at), footerValues[i] ?? null, ...f.cells.slice(at)] }));
  tab.notes = tab.notes?.map((n) => (n.col >= at ? { ...n, col: n.col + 1 } : n));
}
const r2 = (n: number) => Math.round(n * 100) / 100;
const generated = () =>
  `Generated ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} (IST) · ${COMPANY.name} Admin`;

/** Months that have attendance, Theka, tea or an advance, newest first (always includes the current month). */
export async function monthsWithData(employeeId?: string): Promise<string[]> {
  const db = await getDb();
  const filter = employeeId ? { employeeId } : {};
  const [months, theka, tea, adv, pl] = (await Promise.all([
    db.collection<AttendanceRecord>(COLLECTIONS.attendance).distinct("month", filter),
    db.collection(COLLECTIONS.monthlyTheka).distinct("month", filter),
    db.collection(COLLECTIONS.teaExpenses).distinct("month", filter),
    (await import("@/lib/services/advance")).advanceTotals(employeeId ? { employeeId } : {}).then((m) => [...m.keys()].map((k) => k.split("|")[1])),
    db.collection(COLLECTIONS.plDays).distinct("month", filter),
  ])) as [string[], string[], string[], string[], string[]];
  const set = new Set([...months, ...theka, ...tea, ...adv, ...pl]);
  if (!employeeId) set.add(currentMonthIST());
  return [...set].sort().reverse();
}

// ---------- Mega (master) ----------

export const MEGA_COLUMNS: Column[] = [
  { header: "Employee ID", kind: "text", width: 12 },
  { header: "Employee Name", kind: "text", width: 26 },
  { header: "Department", kind: "text", width: 14 },
  { header: "Category", kind: "text", width: 11 },
  { header: "Attendance Hourly Rate (₹)", kind: "rate", width: 16 },
  { header: "Days", kind: "int", width: 7 },
  { header: "Hours Worked", kind: "hours", width: 13 },
  { header: "Present (P)", kind: "int", width: 11 },
  { header: "Theka Work (H)", kind: "hours", width: 14 },
  { header: "Total Working Hours (H)", kind: "hours", width: 20 },
  { header: "Net Payable Hours", kind: "hours", width: 17 },
  { header: "Hourly Pay (₹)", kind: "money", width: 14 },
  { header: "Contract Pay (₹)", kind: "money", width: 15 },
  { header: "Net Payable (₹)", kind: "money", width: 16 },
];

/** Tea cups entered in Fill attendance, and their expense (deducted in payroll). */
export const TEA_COLUMNS: Column[] = [
  { header: "Tea Cups", kind: "int", width: 9 },
  { header: "Tea Rate per Cup (₹)", kind: "rate", width: 13 },
  { header: "Tea Expense (₹)", kind: "money", width: 14 },
];
/** The month's advance cut, whole rupees: ₹0 when none (deducted in payroll). */
export const ADVANCE_COLUMN: Column = { header: "Advance Cut (₹)", kind: "rupees", width: 15 };
/** PL / holiday days and their pay (when the PL switch is on, Settings page). */
const plColumns = (pl: boolean): Column[] =>
  pl
  ? [
      { header: "PL Days", kind: "int", width: 8 },
      { header: "PL Pay (₹)", kind: "money", width: 12 },
    ]
  : [];
export const IN_HAND_COLUMN: Column = { header: "In-hand Salary (₹)", kind: "money", width: 17 };

/** Tea cells of a row: blank when the employee has no tea that month. */
const teaCells = (r: { teaCups: number; teaRate: number; teaAmount: number }): Cell[] => (r.teaCups || r.teaAmount ? [r.teaCups, r.teaRate, r.teaAmount] : [null, null, null]);

/**
 * One month of the master attendance sheet: attendance, Theka and pay up to Net Payable, plus the month's tea cups and advance.
 * PF, ESI, the tea and advance deductions and the in-hand salary are on the payroll sheet only.
 */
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
    r.thekaHours,
    r.normalHours,
    r.netPayableHours,
    r.hourlyPayable,
    r.contractPay,
    r.payableAmount,
    ...teaCells(r),
    r.advance,
  ]);
  const t = p.totals;
  const sum = (k: "netPayableHours" | "days") => r2(p.rows.reduce((s, r) => s + r[k], 0));
  const tab: SheetTab = {
    name: month,
    title: [
      `${COMPANY.name} · ${category ? CATEGORY[category] : "All employees"} · ${p.label}`,
      `Payroll status: ${STATUS_LABEL[p.run.status]} · Hourly Pay = (Hours Worked − Theka, taken from H only) × Attendance Hourly Rate · Total Working Hours (H) = overtime + short-day and Sunday hours, after Theka · Net Payable = Hourly Pay + Contract Pay (Theka pieces × rate) · Tea Expense = Tea Cups × Rate per Cup · PF, ESI, tea and advance deductions and the in-hand salary are on the payroll sheet`,
      generated(),
    ],
    columns: [...MEGA_COLUMNS, ...TEA_COLUMNS, ADVANCE_COLUMN],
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
          t.thekaHours,
          t.normalHours,
          sum("netPayableHours"),
          t.hourlyPayable,
          t.contractPay,
          t.payableAmount,
          t.teaCups,
          null,
          t.teaAmount,
          t.advance,
        ],
      },
    ],
  };
  if (await showOtColumn(p.rows.some((r) => r.otHours > 0))) {
    insertColumn(tab, 7, OT_COLUMN, p.rows.map((r) => r.otHours || null), [r2(p.rows.reduce((s, r) => s + r.otHours, 0))]);
    tab.title.splice(2, 0, OT_NOTE);
  }
  return tab;
}

/** Sheets show the OT column when the Overtime switch is on (Settings page), or some day already has OT. */
async function showOtColumn(hasOt: boolean) {
  return hasOt || (await (await import("@/lib/services/settings")).getSettings()).overtime;
}

export async function employeesTab(category?: "permanent" | "temporary"): Promise<SheetTab> {
  const db = await getDb();
  const filter: Record<string, unknown> = category ? { category } : {};
  const emps = await db.collection<Employee>(COLLECTIONS.employees).find(filter).sort({ empCode: 1 }).toArray();
  return {
    name: "Employees",
    title: [`${COMPANY.name} · Employee directory · ${category ? CATEGORY[category] : "All employees"}`, generated()],
    columns: [
      { header: "Employee ID", kind: "text", width: 12 },
      { header: "Employee Name", kind: "text", width: 26 },
      { header: "Department", kind: "text", width: 14 },
      { header: "Category", kind: "text", width: 24 },
      { header: "Attendance Hourly Rate (₹)", kind: "rate", width: 16 },
      { header: "Break (min)", kind: "int", width: 11 },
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
      e.active ? "Active" : "Inactive",
      e.category === "permanent" ? (e.basicPay ?? 0) : null,
      e.fatherName ?? "",
    ]),
    footer: [],
  };
}

export const pfEsiColumns = (pl: boolean): Column[] => [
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
  { header: "Hourly Pay (₹)", kind: "money", width: 14 },
  { header: "Contract Pay (₹)", kind: "money", width: 15 },
  ...plColumns(pl),
  { header: "Net Payable (₹)", kind: "money", width: 15 },
  ...TEA_COLUMNS,
  ADVANCE_COLUMN,
  IN_HAND_COLUMN,
];

/** Payroll of one month in the company's payroll sheet layout (PF / ESI for permanent staff, in-hand for all). */
export async function pfEsiTab(month: string, category?: "permanent" | "temporary"): Promise<SheetTab> {
  const p = await monthlyPayroll(month, category);
  const t = p.totals;
  const dim = p.rows[0]?.daysInMonth ?? calculateStatutory(month, 0, 0).daysInMonth;
  const PL = p.switches.pl;
  const sw = p.switches;
  return {
    name: `Payroll ${month}`,
    title: [
      `${COMPANY.name} · Payroll of ${p.label} · ${category ? CATEGORY[category] : "All employees"}`,
      `Total Days = Mon–Sat days with ${p.pfEsiMinMinutes / 60} h+ worked (after break) · Amount = Minimum Wages × Total Days ÷ ${dim} (month without Sundays) · ESI ${sw.esi ? "0.75%" : "off (Settings)"} · PF ${sw.pf ? "12%" : "off (Settings)"} · Net Payable = Hourly Pay + Contract Pay${PL ? " + PL Pay (one day of minimum wages per PL day; Mon–Sat PL days count in Total Days)" : ""} · Tea Expense = Tea Cups × Rate per Cup · In-hand = Net Payable − PF − ESI − Tea Expense − Advance Cut · Payroll ${STATUS_LABEL[p.run.status]}`,
      generated(),
    ],
    columns: pfEsiColumns(PL),
    rows: p.rows.map((r, i) => {
      const pf = r.basicPay > 0;
      return [i + 1, r.empCode, r.name, r.fatherName, pf ? r.basicPay : null, r.payDays, pf ? r.pfEsiAmount : null, pf ? r.esi : null, pf ? r.pf : null, pf ? r.pfEsiAmount - r.esi - r.pf : null, r.daysInMonth, r.hourlyPayable, r.contractPay || null, ...(PL ? [r.plDays || null, r.plPay || null] : []), r.payableAmount, ...teaCells(r), r.advance, r.inHand];
    }),
    footer: [
      {
        style: "total",
        cells: ["TOTAL", `${t.employees} staff`, "", "", null, t.payDays, t.pfEsiAmount, t.esi, t.pf, t.pfEsiAmount - t.esi - t.pf, null, t.hourlyPayable, t.contractPay, ...(PL ? [t.plDays, t.plPay] : []), t.payableAmount, t.teaCups, null, t.teaAmount, t.advance, t.inHand],
      },
    ],
  };
}

/** Summarized (net) payroll of a month: tea, payment, ESI + PF, advance and the final payment, in whole rupees. Prints on one A4 page. */
export async function netPayrollTab(month: string, category?: "permanent" | "temporary"): Promise<SheetTab> {
  const p = await monthlyPayroll(month, category);
  const { rows, totals: t } = netPayroll(p.rows);
  return {
    name: `Net ${month}`,
    title: [`${COMPANY.name} · Net payroll of ${p.label}${category ? ` · ${CATEGORY[category]}` : ""}`],
    columns: [
      { header: "No.", kind: "int", width: 5 },
      { header: "Worker Name", kind: "text", width: 27 },
      { header: "Tea", kind: "int", width: 7 },
      { header: "Rate", kind: "hours", width: 7 },
      { header: "Tea Total", kind: "int", width: 9 },
      { header: "Payment", kind: "int", width: 11 },
      { header: "ESI + PF", kind: "int", width: 10 },
      { header: "Advance Payment", kind: "rupees", width: 12 },
      { header: "Final Payment", kind: "int", width: 12 },
    ],
    rows: rows.map((r) => [r.no, r.name, r.tea, r.rate, r.teaTotal, r.payment, r.esiPf, r.advance, r.final]),
    footer: [{ style: "total", cells: ["", "TOTAL", null, null, t.teaTotal, t.payment, t.esiPf, t.advance, t.final] }],
    print: "a4",
  };
}

/** The summarized payroll of a month as its own workbook. */
export async function netPayrollWorkbook(month: string, category?: "permanent" | "temporary"): Promise<Workbook> {
  const tab = await netPayrollTab(month, category);
  return { title: `${COMPANY.name} – Net Payroll of ${monthLabel(month)}`, tabs: [tab] };
}

/** Payroll workbook: one statement tab per month (newest first). */
export async function pfEsiWorkbook(months?: string[], category?: "permanent" | "temporary"): Promise<Workbook> {
  const list = months?.length ? months : await monthsWithData();
  const tabs: SheetTab[] = [];
  for (const m of list) tabs.push(await pfEsiTab(m, category));
  return { title: `${COMPANY.name} · Payroll · ${category ? CATEGORY[category] : "All employees"}`, tabs };
}

/** The mega workbook: a tab per month (newest first; PF / ESI are columns of it) + Employees. */
export async function megaWorkbook(opts: { months?: string[]; category?: "permanent" | "temporary" } = {}): Promise<Workbook> {
  const months = opts.months?.length ? opts.months : await monthsWithData();
  const tabs: SheetTab[] = [];
  for (const m of months) tabs.push(await megaMonthTab(m, opts.category));
  tabs.push(await employeesTab(opts.category));
  return { title: `${COMPANY.name} · ${opts.category ? CATEGORY[opts.category] : "All employees"} · Master Attendance`, tabs };
}

// ---------- Individual ----------

export const DAY_COLUMNS: Column[] = [
  { header: "Date", kind: "text", width: 12 },
  { header: "Day", kind: "text", width: 7 },
  { header: "In Time", kind: "text", width: 9 },
  { header: "Out Time", kind: "text", width: 9 },
  { header: "Away (mins)", kind: "int", width: 11 },
  { header: "Hours Worked", kind: "hours", width: 13 },
  { header: "Present (P)", kind: "int", width: 11 },
  { header: "Total Working Hours (H)", kind: "hours", width: 20 },
  { header: "Theka Hours", kind: "hours", width: 12 },
  { header: "Normal Hrs (after Theka)", kind: "hours", width: 22 },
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
      { header: "Hours Worked", kind: "hours", width: 13 },
      { header: "Theka Work (H)", kind: "hours", width: 14 },
      { header: "Total Working Hours (H)", kind: "hours", width: 20 },
      { header: "Net Payable Hours", kind: "hours", width: 17 },
      { header: "Attendance Hourly Rate (₹)", kind: "rate", width: 16 },
      { header: "Gross (₹)", kind: "money", width: 14 },
      { header: "Theka Deduction (₹)", kind: "money", width: 18 },
      { header: "Contract Pay (₹)", kind: "money", width: 15 },
      { header: "Net Payable (₹)", kind: "money", width: 16 },
      { header: "Tea Cups", kind: "int", width: 9 },
      { header: "Tea Expense (₹)", kind: "money", width: 14 },
      ADVANCE_COLUMN,
    ],
    rows: [],
    footer: [],
  };
  const tabs: SheetTab[] = [];
  const otByRow: number[] = [];
  for (const month of months) {
    const s = await employeeSheet(employeeId, month);
    const m = s.summary;
    if (!m) continue;
    otByRow.push(m.otHours);
    summary.rows.push([
      m.label,
      m.entries,
      m.presentDays,
      m.workingHours,
      m.thekaHours,
      m.normalHours,
      m.payableHours,
      s.employee.hourlyRate,
      m.grossPayable,
      m.thekaDeductionAmount,
      m.contractPay,
      m.payableAmount,
      m.teaCups || null,
      m.teaAmount || null,
      m.advance,
    ]);
    // Tea is shown for information; payroll deducts it (with PF and ESI).
    const teaLine: SheetTab["footer"] = m.teaCups
      ? [{ style: "total", cells: [`Tea: ${m.teaCups} cups × ₹${m.teaRate.toFixed(2)} = ₹${m.teaAmount.toFixed(2)} (deducted in payroll)`, "", "", "", null, null, null, null, null, null, m.teaAmount, ""] }]
      : [];
    const advanceLine: SheetTab["footer"] = m.advance
      ? [{ style: "total", cells: ["Advance payment (deducted in payroll)", "", "", "", null, null, null, null, null, null, m.advance, ""] }]
      : [];
    const dayTab: SheetTab = {
      name: month,
      title: [
        employeeLine(e.empCode, e.name),
        `${cat} · ${e.department || "No department"} · ${m.label} · Attendance hourly rate ₹${s.employee.hourlyRate.toFixed(2)}/hr${m.teaCups ? ` · Tea ${m.teaCups} cups × ₹${m.teaRate.toFixed(2)}` : ""}`,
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
        d.normalHours,
        d.thekaHours || null,
        d.paidHours,
        d.payable,
        STATUS_WORD[d.status] ?? d.status,
      ]),
      footer: [
        { style: "total", cells: ["TOTAL (Before Theka)", "", "", "", null, m.workingHours, m.presentDays, m.grossNormalHours, null, null, m.grossPayable, ""] },
        { style: "less", cells: [`Less: Theka Work (H)${s.undatedThekaHours ? ` incl. ${s.undatedThekaHours}h for the whole month` : ""}`, "", "", "", null, -m.thekaHours, null, -m.thekaHours, -m.thekaHours, null, -m.thekaDeductionAmount, ""] },
        ...(m.contractPay > 0 ? [{ style: "total" as const, cells: ["Add: Contract Pay (Theka pieces × rate)", "", "", "", null, null, null, null, null, null, m.contractPay, ""] }] : []),
        { style: "net", cells: ["NET PAYABLE (After Theka)", "", "", "", null, m.payableHours, m.presentDays, m.normalHours, null, m.payableHours, m.payableAmount, ""] },
        ...teaLine,
        ...advanceLine,
      ],
    };
    // OT after Away (mins): on the TOTAL and NET PAYABLE lines too
    if (base.showOt) {
      insertColumn(dayTab, 5, OT_COLUMN, s.days.map((d) => d.otHours || null), [m.otHours, null, ...(m.contractPay > 0 ? [null] : []), m.otHours]);
      dayTab.title.splice(2, 0, OT_NOTE);
    }
    tabs.push(dayTab);
  }
  if (base.showOt) insertColumn(summary, 4, OT_COLUMN, summary.rows.map((_, i) => otByRow[i] || null), []);
  if (summary.rows.length) {
    const sum = (i: number) => r2(summary.rows.reduce((t, r) => t + Number(r[i] ?? 0), 0));
    // Every column adds up except the month name and the hourly rate.
    summary.footer.push({ style: "total", cells: summary.columns.map((c, i) => (i === 0 ? "ALL MONTHS" : c.kind === "rate" ? null : sum(i))) });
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
  const [p, dayTheka] = await Promise.all([monthlyPayroll(month, category), thekaByDay({ month })]);
  const emp = new Map(p.rows.map((r) => [r.employeeId, r]));
  const recs = (await db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ month, employeeId: { $in: [...emp.keys()] } }).toArray()).sort(
    (a, b) => (emp.get(a.employeeId)!.empCode.localeCompare(emp.get(b.employeeId)!.empCode) || a.date.localeCompare(b.date)),
  );
  const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const rows: Cell[][] = recs.map((r) => {
    const e = emp.get(r.employeeId)!;
    const c = r.calc;
    const th = dayTheka.get(`${r.employeeId}|${r.date}`) ?? 0;
    const paid = c ? dayPaidMinutes(c.netMinutes, c.hMinutes, th) : 0;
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
      c ? r2(c.hMinutes / 60) : null,
      th ? r2(th / 60) : null,
      c ? r2(paid / 60) : null,
      c ? dayPayable(paid, e.hourlyRate) : null,
      c ? (STATUS_WORD[c.status] ?? c.status) : "No Out",
    ];
  });
  const sum = (i: number) => r2(rows.reduce((t, r) => t + Number(r[i] ?? 0), 0));
  const tab: SheetTab = {
    name: `Days ${month}`,
    title: [
      `${COMPANY.name} · ${CATEGORY[category]} · Attendance · ${monthLabel(month)}`,
      "Edit In Time / Out Time / Away (mins) or add a row for a missing day (Employee ID + Date + In + Out), then use “Pull edits” in the panel. Leave a day out for absent.",
      generated(),
    ],
    columns: MONTH_DAY_COLUMNS,
    rows,
    footer: rows.length
      ? [{ style: "total", cells: ["TOTAL", `${new Set(recs.map((r) => r.employeeId)).size} staff`, `${rows.length} days`, "", "", "", null, sum(7), sum(8), sum(9), sum(10), sum(11), sum(12), ""] }]
      : [],
  };
  const ot = recs.map((r) => r2((r.otMinutes ?? 0) / 60));
  if (await showOtColumn(ot.some((v) => v > 0))) {
    // after Away (mins); a sheet import keeps each day's saved OT (this column is not read back)
    insertColumn(tab, 7, OT_COLUMN, ot.map((v) => v || null), [r2(ot.reduce((s, v) => s + v, 0))]);
    tab.title.splice(2, 0, `${OT_NOTE}. Change OT in Fill attendance: “Pull edits” keeps each day's saved OT`);
  }
  return tab;
}

/** Month attendance workbook for one company list: day-by-day + per-employee totals. */
export async function monthAttendanceWorkbook(month: string, category: "permanent" | "temporary"): Promise<Workbook> {
  const totals = await megaMonthTab(month, category);
  totals.name = `Totals ${month}`;
  return { title: `${COMPANY.name} – ${CAT_LABEL[category]} – Attendance – ${monthLabel(month)}`, tabs: [await monthDaysTab(month, category), totals] };
}

/** Payroll of a month as its own workbook: all staff, then each company list. */
export async function payrollMonthWorkbook(month: string): Promise<Workbook> {
  const all = await pfEsiTab(month);
  const perm = await pfEsiTab(month, "permanent");
  const temp = await pfEsiTab(month, "temporary");
  all.name = "All employees";
  perm.name = "Permanent";
  temp.name = "Temporary";
  return { title: `${COMPANY.name} – Payroll of ${monthLabel(month)}`, tabs: [all, perm, temp] };
}

// ---------- CSV ----------

/** One tab as CSV (opens in Excel; UTF-8 BOM so ₹ shows correctly). */
export function tabToCsv(tab: SheetTab): string {
  const esc = (v: Cell) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const note = (row: number, col: number) => tab.notes?.find((n) => n.row === row && n.col === col)?.text;
  const lines = [
    ...tab.title.map((t) => esc(t)),
    "",
    tab.columns.map((c) => esc(c.header)).join(","),
    ...tab.rows.map((r, ri) => r.map((v, ci) => esc(note(ri, ci) ? `${v} ${note(ri, ci)}` : v)).join(",")),
    ...tab.footer.map((f) => f.cells.map(esc).join(",")),
  ];
  return "﻿" + lines.join("\r\n");
}

export const monthTitle = monthLabel;
