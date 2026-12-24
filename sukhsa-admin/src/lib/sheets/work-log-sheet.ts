import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee, type WorkLog } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { daysInMonth, monthLabel } from "@/lib/dates";
import { DEPARTMENTS, DEPT_LABEL, OPERATIONS, WORK_TYPE_LABEL, chakkiPartsFor, hasChakki, hasOption, noQty, noSize, parseHours, perPiece, r2, spareOptions, tonsWork, workProblem, type Department, type WorkType } from "@/lib/work-log";
import { efficiency, employeeEfficiency, rowEfficiency, type CycleRule } from "@/lib/cycle-times";
import { listCycleTimes } from "@/lib/services/cycle-times";
import { loadWorkOptions } from "@/lib/services/work-options";
import { assertEnabled, costOf, createWork, listWork, rowTotalCost, totalCostOf, workInput, type WorkInput } from "@/lib/services/work-log";
import { parseDate, readGrids, text, type Grid } from "./import";
import type { Cell, Column, SheetTab, Workbook } from "./layout";

/**
 * Work Management sheet (Sukhsa). Tab 1: one row per row of work, with its Date and Department on every row (so the
 * sheet can be filtered by any employee, date or department); rows of one entry share the Entry number, the Note is
 * on its first row. Tab 2 "Employees": one line per employee with their hours per department, Normal / Theka hours,
 * quantity and days worked. The import reads tab 1 back.
 *
 *   Entry | Date | Department | Employee name | Role | Work type | Operation / Colour / Spare part | Option | Chakki part |
 *   Category | Size | Quantity | Hours | Cost (₹) | Total cost (₹) | Cost per piece (₹) | Standard time | Efficiency % | Note
 *
 * Standard time = cycle time x quantity (Loading / Unloading: x the tons in Size); Efficiency = standard time ÷ the
 * hours of the worker and assistants. Both are on the worker's row; empty when the job has no cycle time.
 *
 * Role: Worker, or Assistant for someone who helped on the worker's row above (same work; only their hours and cost;
 * no quantity). Cost = hours x the employee's hourly rate, rounded off to whole rupees. Total cost (on the worker's row)
 * = worker + assistants; Cost per piece = Total cost / Quantity. The import ignores the costs (always worked out again).
 *
 * Import: Date and Department may also be left empty on the next rows of an entry. Work type empty = Normal.
 * Entries already saved are skipped, so importing an export again adds nothing.
 */

export const WORK_COLUMNS: Column[] = [
  { header: "Entry", kind: "int", width: 7 },
  { header: "Date", kind: "text", width: 12 },
  { header: "Department", kind: "text", width: 12 },
  { header: "Employee name", kind: "text", width: 26 },
  { header: "Role", kind: "text", width: 10 },
  { header: "Work type", kind: "text", width: 10 },
  { header: "Operation", kind: "text", width: 20 },
  { header: "Option", kind: "text", width: 18 },
  { header: "Chakki part", kind: "text", width: 12 },
  { header: "Category", kind: "text", width: 10 },
  { header: "Size", kind: "text", width: 8 },
  { header: "Quantity", kind: "qty", width: 10 },
  { header: "Hours", kind: "hm", width: 8 },
  { header: "Cost (₹)", kind: "rupees", width: 11 },
  { header: "Total cost (₹)", kind: "rupees", width: 13 },
  { header: "Cost per piece (₹)", kind: "money", width: 15 },
  { header: "Standard time", kind: "hm", width: 13 },
  { header: "Efficiency %", kind: "int", width: 12 },
  { header: "Note", kind: "text", width: 24 },
];

/**
 * Hours from a sheet cell: a number (4.25), text ("4:15", "4h 15m") or a time cell. Excel gives a time cell as a Date
 * counted from 30 Dec 1899 (4:15 = 4.25 hours); a downloaded sheet's Hours are time cells.
 */
export function sheetHours(v: unknown): number | null {
  if (v instanceof Date) return Math.round(((v.getTime() - Date.UTC(1899, 11, 30)) / 3_600_000) * 100) / 100;
  if (typeof v === "number") return v;
  return parseHours(text(v as never));
}

const nameKey = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();

/** Employees who share a name with someone else are written with their code, so the import knows who is meant. */
async function sharedNames(): Promise<Set<string>> {
  const people = await (await getDb()).collection<Employee>(COLLECTIONS.employees).find({}, { projection: { name: 1 } }).toArray();
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const p of people) {
    const k = nameKey(p.name);
    if (seen.has(k)) shared.add(k);
    seen.add(k);
  }
  return shared;
}

export async function workLogWorkbook(month: string | null, template = false): Promise<Workbook> {
  assertEnabled();
  await loadWorkOptions();
  const entries = template || !month ? [] : (await listWork({ month })).reverse(); // oldest first
  const cycles = entries.length ? await listCycleTimes() : [];
  let std = 0;
  let stdHours = 0;
  const shared = entries.length ? await sharedNames() : new Set<string>();
  const who = (p: { name: string; empCode: string }) => (shared.has(nameKey(p.name)) ? `${p.name} (${p.empCode})` : p.name);
  const rows: Cell[][] = [];
  let qty = 0;
  let hours = 0;
  let cost = 0;
  entries.forEach((e, n) => {
    e.rows.forEach((r, j) => {
      const first = j === 0;
      const work = [WORK_TYPE_LABEL[r.workType ?? "normal"], r.operation, r.spareItem ?? "", r.chakkiPart ?? "", r.category ?? "", r.size ?? ""];
      const total = rowTotalCost(r);
      const f = rowEfficiency(cycles, e.department, r);
      if (f.std) {
        std += f.std;
        stdHours += f.hours;
      }
      rows.push([n + 1, e.date, DEPT_LABEL[e.department], who(r), "Worker", ...work, r.quantity, r.hours, costOf(r), total, perPiece(total, r.quantity), f.std ? r2(f.std / 3600) : null, f.pct, first ? (e.note ?? "") : ""]);
      // Assistants: the same work on their own rows, with only their hours and cost
      for (const h of r.helpers ?? []) rows.push([n + 1, e.date, DEPT_LABEL[e.department], who(h), "Assistant", ...work, null, h.hours, h.cost, null, null, null, null, ""]);
    });
    qty = r2(qty + e.totalQty);
    hours = r2(hours + e.totalHours);
    cost += totalCostOf(e);
  });
  const title = template
    ? [
        `${COMPANY.name} · WORK MANAGEMENT (template)`,
        "One row per work. Rows of one entry share the Entry number; Date and Department on its first row. Department: Welding, Colour, Fitting or Spares. Work type: Normal or Theka.",
        "Welding / Fitting: Operation · Colour: the colour in Operation · Spares: the spare part in Operation and its choice in Option. Colour and Fitting also need the Chakki part. Category JT, BT, VT or RT, Size e.g. 16 (Colour also Export). Spares Loading / Unloading: no Category, Size = tons (all vehicles), Quantity = vehicles. Hours: 4:15 or 4.25 (4 hours 15 minutes). Role: Worker (or empty), or Assistant on the row under the worker they helped: only Employee name and Hours are needed.",
      ]
    : [`${COMPANY.name} · WORK MANAGEMENT ${monthLabel(month!).toUpperCase()}`, "One row per work; assistants on the rows under it (Role: Assistant) · Hours as hours:minutes (4:15 = 4 h 15 m) · Cost = hours × hourly rate, rounded off · Total cost = worker + assistants · Cost per piece = Total cost ÷ Quantity · Efficiency = Standard time (cycle time × quantity) ÷ hours of worker + assistants", `${entries.length} entries`];
  const tab: SheetTab = {
    name: template ? "Daily Production" : `Work ${month}`,
    title,
    // The template keeps plain hours (4.25 or 4:15 both import); filled sheets show hours:minutes
    columns: template ? WORK_COLUMNS.map((c) => (c.kind === "hm" ? { ...c, kind: "hours" as const } : c)) : WORK_COLUMNS,
    rows,
    footer: entries.length ? [{ cells: ["", "TOTAL", "", "", "", "", "", "", "", "", "", qty, hours, cost, cost, perPiece(cost, qty), std ? r2(std / 3600) : null, efficiency(std || null, stdHours), ""], style: "total" }] : [],
  };
  return { title: tab.name, tabs: template ? [tab] : [tab, employeesTab(entries, month!, cycles)] };
}

/**
 * One employee's Daily Production for a month (like their own attendance sheet). Tab 1 "Daily": every day of the
 * month on its own line: department(s), the work done (as worker, or "Assisted <worker>"), quantity, Normal / Theka
 * hours, cost and cost per piece; days without work are left empty. Tab 2 "Work details": one row per work.
 * Quantity counts only work done as the worker; an assistant's cost is their own hours x their rate.
 */
export async function employeeWorkLogWorkbook(month: string, employeeId: string): Promise<Workbook> {
  assertEnabled();
  const entries = (await listWork({ month })).reverse(); // oldest first
  const emp = await (await getDb()).collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId }, { projection: { name: 1, empCode: 1 } });
  type Job = { date: string; dept: Department; role: "Worker" | "Assistant"; of: string | null; theka: boolean; work: string[]; qty: number | null; hours: number; cost: number };
  const jobs: Job[] = [];
  let name = emp?.name ?? "";
  let code = emp?.empCode ?? "";
  for (const e of entries)
    for (const r of e.rows) {
      const work = [r.operation, r.spareItem ?? "", r.chakkiPart ?? "", r.size ? `${r.size} ${r.category}` : ""];
      const theka = r.workType === "theka";
      if (r.employeeId === employeeId) {
        ({ name, empCode: code } = r);
        jobs.push({ date: e.date, dept: e.department, role: "Worker", of: null, theka, work, qty: noQty(e.department, r.operation) ? null : r.quantity, hours: r.hours, cost: costOf(r) });
      }
      for (const h of r.helpers ?? [])
        if (h.employeeId === employeeId) {
          ({ name, empCode: code } = h);
          jobs.push({ date: e.date, dept: e.department, role: "Assistant", of: r.name, theka, work, qty: null, hours: h.hours, cost: h.cost });
        }
    }
  if (!name) throw new ApiError(404, "Employee not found");
  const label = (j: Job) => `${j.role === "Assistant" ? `Assisted ${j.of}: ` : ""}${j.work.filter(Boolean).join(" · ")}${j.qty != null ? ` × ${j.qty}` : ""}${j.theka ? " (Theka)" : ""}`;
  const days = daysInMonth(month);
  const daily: Cell[][] = [];
  const t = { qty: 0, normal: 0, theka: 0, cost: 0, days: 0 };
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
    const js = jobs.filter((j) => j.date === date);
    if (!js.length) {
      daily.push([date, weekday, "", "", null, null, null, null, null, null]);
      continue;
    }
    const qty = r2(js.reduce((s, j) => s + (j.qty ?? 0), 0));
    const normal = r2(js.filter((j) => !j.theka).reduce((s, j) => s + j.hours, 0));
    const theka = r2(js.filter((j) => j.theka).reduce((s, j) => s + j.hours, 0));
    const cost = js.reduce((s, j) => s + j.cost, 0);
    t.qty = r2(t.qty + qty);
    t.normal = r2(t.normal + normal);
    t.theka = r2(t.theka + theka);
    t.cost += cost;
    t.days++;
    daily.push([date, weekday, [...new Set(js.map((j) => DEPT_LABEL[j.dept]))].join(", "), js.map(label).join("; "), qty || null, normal || null, theka || null, r2(normal + theka), cost, perPiece(cost, qty)]);
  }
  const who = `${name} (${code})`;
  const dailyTab: SheetTab = {
    name: "Daily",
    title: [`${COMPANY.name} · DAILY PRODUCTION · ${who.toUpperCase()} · ${monthLabel(month).toUpperCase()}`, "Every day of the month · Work done as the worker, or as an assistant (Assisted …) · Cost = hours × hourly rate, rounded off · Cost per piece = Cost ÷ Quantity", `${t.days} days worked`],
    columns: [
      { header: "Date", kind: "text", width: 12 },
      { header: "Day", kind: "text", width: 6 },
      { header: "Department", kind: "text", width: 14 },
      { header: "Work done", kind: "text", width: 60 },
      { header: "Quantity", kind: "qty", width: 10 },
      { header: "Normal hours", kind: "hm", width: 12 },
      { header: "Theka hours", kind: "hm", width: 12 },
      { header: "Total hours", kind: "hm", width: 12 },
      { header: "Cost (₹)", kind: "rupees", width: 11 },
      { header: "Cost per piece (₹)", kind: "money", width: 15 },
    ],
    rows: daily,
    footer: [{ cells: ["TOTAL", "", `${t.days} days`, "", t.qty, t.normal, t.theka, r2(t.normal + t.theka), t.cost, perPiece(t.cost, t.qty)], style: "total" }],
  };
  const detailTab: SheetTab = {
    name: "Work details",
    title: [`${COMPANY.name} · WORK DETAILS · ${who.toUpperCase()} · ${monthLabel(month).toUpperCase()}`, "One row per work", `${jobs.length} rows`],
    columns: [
      { header: "Date", kind: "text", width: 12 },
      { header: "Department", kind: "text", width: 12 },
      { header: "Role", kind: "text", width: 10 },
      { header: "Assisted", kind: "text", width: 22 },
      { header: "Work type", kind: "text", width: 10 },
      { header: "Operation", kind: "text", width: 20 },
      { header: "Option", kind: "text", width: 18 },
      { header: "Chakki part", kind: "text", width: 12 },
      { header: "Size", kind: "text", width: 10 },
      { header: "Quantity", kind: "qty", width: 10 },
      { header: "Hours", kind: "hm", width: 8 },
      { header: "Cost (₹)", kind: "rupees", width: 11 },
      { header: "Cost per piece (₹)", kind: "money", width: 15 },
    ],
    rows: jobs.map((j) => [j.date, DEPT_LABEL[j.dept], j.role, j.of ?? "", j.theka ? "Theka" : "Normal", j.work[0]!, j.work[1]!, j.work[2]!, j.work[3]!, j.qty, j.hours, j.cost, j.qty ? perPiece(j.cost, j.qty) : null]),
    footer: jobs.length ? [{ cells: ["TOTAL", "", "", "", "", "", "", "", "", t.qty, r2(t.normal + t.theka), t.cost, perPiece(t.cost, t.qty)], style: "total" }] : [],
  };
  return { title: `Daily Production ${name}`, tabs: [dailyTab, detailTab] };
}

/** One line per employee: their hours in each department, Normal / Theka hours, quantity and days worked. */
function employeesTab(entries: WorkLog[], month: string, cycles: CycleRule[]): SheetTab {
  type Sum = { name: string; empCode: string; days: Set<string>; dept: Record<Department, number>; normal: number; theka: number; assist: number; qty: number; cost: number };
  const by = new Map<string, Sum>();
  const add = (e: WorkLog, w: { employeeId: string; name: string; empCode: string; hours: number }, theka: boolean, qty: number, cost: number, assistant: boolean) => {
    const s = by.get(w.employeeId) ?? { name: w.name, empCode: w.empCode, days: new Set<string>(), dept: {} as Record<Department, number>, normal: 0, theka: 0, assist: 0, qty: 0, cost: 0 };
    s.days.add(e.date);
    s.dept[e.department] = r2((s.dept[e.department] ?? 0) + w.hours);
    if (theka) s.theka = r2(s.theka + w.hours);
    else s.normal = r2(s.normal + w.hours);
    if (assistant) s.assist = r2(s.assist + w.hours);
    s.qty = r2(s.qty + qty);
    s.cost += cost;
    by.set(w.employeeId, s);
  };
  for (const e of entries)
    for (const r of e.rows) {
      add(e, r, r.workType === "theka", r.quantity, costOf(r), false);
      for (const h of r.helpers ?? []) add(e, h, r.workType === "theka", 0, h.cost, true);
    }
  const list = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  const sum = (f: (s: Sum) => number) => r2(list.reduce((t, s) => t + f(s), 0));
  // Efficiency per employee (only work that has a cycle time)
  const eff = new Map(employeeEfficiency(cycles, entries).map((p) => [p.employeeId, p]));
  const effIds = [...by.keys()];
  const effOf = (i: number) => eff.get(effIds[i]!) ?? null;
  const allStd = [...eff.values()].reduce((t, p) => t + p.std, 0);
  const allStdHours = [...eff.values()].reduce((t, p) => t + p.hours, 0);
  const hoursOf = (s: Sum) => r2(s.normal + s.theka);
  return {
    name: "Employees",
    title: [`${COMPANY.name} · WORK BY EMPLOYEE ${monthLabel(month).toUpperCase()}`, "Hours per department, Normal and Theka hours, hours as an assistant, quantity, cost and days worked · Cost = hours × hourly rate, rounded off to whole rupees · Quantity counts only work done as the worker", `${list.length} employees`],
    columns: [
      { header: "Employee code", kind: "text", width: 13 },
      { header: "Employee name", kind: "text", width: 26 },
      { header: "Days worked", kind: "int", width: 11 },
      ...DEPARTMENTS.map((d): Column => ({ header: `${DEPT_LABEL[d]} hours`, kind: "hm", width: 12 })),
      { header: "Normal hours", kind: "hm", width: 12 },
      { header: "Theka hours", kind: "hm", width: 12 },
      { header: "Total hours", kind: "hm", width: 12 },
      { header: "As assistant (hours)", kind: "hm", width: 17 },
      { header: "Quantity", kind: "qty", width: 10 },
      { header: "Total cost (₹)", kind: "rupees", width: 14 },
      { header: "Standard time", kind: "hm", width: 13 },
      { header: "Efficiency %", kind: "int", width: 12 },
    ],
    rows: list.map((s) => {
      const p = effOf([...by.values()].indexOf(s));
      return [s.empCode, s.name, s.days.size, ...DEPARTMENTS.map((d) => s.dept[d] || null), s.normal || null, s.theka || null, hoursOf(s), s.assist || null, s.qty, s.cost, p ? r2(p.std / 3600) : null, p?.pct ?? null];
    }),
    footer: list.length ? [{ cells: ["", "TOTAL", null, ...DEPARTMENTS.map((d) => sum((s) => s.dept[d])), sum((s) => s.normal), sum((s) => s.theka), sum(hoursOf), sum((s) => s.assist), sum((s) => s.qty), sum((s) => s.cost), allStd ? r2(allStd / 3600) : null, efficiency(allStd || null, allStdHours)], style: "total" }] : [],
  };
}

// ---------- import ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS = {
  entry: ["entry", "entryno", "sr", "srno"],
  date: ["date", "entrydate", "workdate"],
  department: ["department", "workdepartment", "dept"],
  name: ["employeename", "employee", "name", "worker"],
  code: ["employeecode", "empcode", "employeeid", "code"],
  role: ["role", "workerassistant", "workerhelper", "as"],
  workType: ["worktype", "type"],
  operation: ["operation", "work", "colour", "color", "sparepart", "operationcoloursparepart"],
  option: ["option", "spareoption", "item"],
  chakki: ["chakkipart", "chakki", "part"],
  category: ["category", "cat"],
  size: ["size"],
  quantity: ["quantity", "qty", "pieces", "pcs"],
  hours: ["hours", "hrs", "hoursworked"],
  note: ["note", "remarks", "remark"],
} as const;
type ColKey = keyof typeof COLS;

function findHeader(g: Grid) {
  for (let i = 0; i < Math.min(g.rows.length, 30); i++) {
    const cells = (g.rows[i] ?? []).map((c) => norm(text(c)));
    const at = (keys: readonly string[]) => cells.findIndex((c) => keys.includes(c));
    const cols = Object.fromEntries((Object.keys(COLS) as ColKey[]).map((k) => [k, at(COLS[k])])) as Record<ColKey, number>;
    if (cols.operation >= 0 && cols.hours >= 0 && (cols.name >= 0 || cols.code >= 0)) return { index: i, cols };
  }
  return null;
}

const toNum = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = text(v).replace(/[,\s]|h(ou)?rs?$|pcs$/gi, "");
  return s === "" ? null : Number(s);
};
/** The list's own spelling of what was typed ("dark blue" → "DARK BLUE"), or the text as typed. */
const loose = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const pick = (list: string[], v: string) => list.find((x) => loose(x) === loose(v)) ?? v.trim();
/** Department from a sheet's text: its id or name (and common misspellings); added departments included. */
const deptByText = () => new Map<string, Department>(DEPARTMENTS.flatMap((d) => [[norm(d), d], [norm(DEPT_LABEL[d]!), d]] as [string, Department][]).concat([["color", "colour"], ["wielding", "welding"], ["spare", "spares"]]));

/** Same entry = same date, department and rows of work. */
export function workSignature(date: string, department: string, rows: { employeeId: string; operation: string; spareItem?: string | null; chakkiPart?: string | null; category?: string | null; size?: string | null; workType?: string; quantity: number; hours: number; helpers?: { employeeId: string; hours: number }[] }[]) {
  const helpers = (r: { helpers?: { employeeId: string; hours: number }[] }) => (r.helpers ?? []).map((h) => `${h.employeeId}@${h.hours}`).sort().join("+");
  return [date, department, ...rows.map((r) => [r.employeeId, r.operation, r.spareItem ?? "", r.chakkiPart ?? "", r.category ?? "", r.size ?? "", r.workType ?? "normal", r.quantity, r.hours, helpers(r)].join("#")).sort()].join(";");
}
/** "Assistant" / "Helper" in the Role column; anything else (or empty) is the worker. */
const isAssistant = (role: string) => ["assistant", "helper", "assist", "help", "sahayak"].includes(norm(role));
const savedSignature = (w: WorkLog) => workSignature(w.date, w.department, w.rows);

export interface WorkImportRow {
  /** Sheet row of the entry's first line */
  row: number;
  date: string;
  department: string;
  work: string[];
  status: "new" | "saved" | "problem";
  message?: string;
}

async function plan(buf: Buffer, file: string) {
  assertEnabled();
  const grids = await readGrids(buf, file);
  let grid: Grid | null = null;
  let header: ReturnType<typeof findHeader> = null;
  for (const g of grids) {
    header = findHeader(g);
    if (header) {
      grid = g;
      break;
    }
  }
  if (!grid || !header) throw new ApiError(400, "No table found. The sheet needs the columns Employee name, Operation and Hours. Download the template to see the layout.");
  const c = header.cols;
  const get = (r: unknown[], k: ColKey) => (c[k] >= 0 ? text(r[c[k]]) : "");
  const raw = (r: unknown[], k: ColKey) => (c[k] >= 0 ? r[c[k]] : null);

  // Group sheet rows into entries: a new Entry number starts one (without an Entry column: a different Date or Department does).
  type Line = { row: number; name: string; code: string; role: string; workType: string; operation: string; option: string; chakki: string; category: string; size: string; quantity: unknown; hours: unknown };
  type Draft = { row: number; entryNo: string; date: unknown; department: string; note: string; lines: Line[] };
  const drafts: Draft[] = [];
  for (let i = header.index + 1; i < grid.rows.length; i++) {
    const r = grid.rows[i] ?? [];
    const entryNo = get(r, "entry");
    const dateText = get(r, "date");
    if (/^total$/i.test(dateText) || /^total$/i.test(entryNo)) continue;
    const line: Line = { row: i + 1, name: get(r, "name"), code: get(r, "code"), role: get(r, "role"), workType: get(r, "workType"), operation: get(r, "operation"), option: get(r, "option"), chakki: get(r, "chakki"), category: get(r, "category"), size: get(r, "size"), quantity: raw(r, "quantity"), hours: raw(r, "hours") };
    if (!line.name && !line.code && !line.operation) continue;
    // An assistant's row belongs to the worker's entry above it, whatever its other cells say
    if (isAssistant(line.role) && drafts.length) {
      drafts[drafts.length - 1]!.lines.push(line);
      continue;
    }
    const dept = get(r, "department");
    const last = drafts[drafts.length - 1];
    const startsNew = !last || (entryNo ? entryNo !== last.entryNo : (!!dateText && dateText !== text(last.date)) || (!!dept && norm(dept) !== norm(last.department)));
    if (startsNew) drafts.push({ row: i + 1, entryNo, date: raw(r, "date"), department: dept, note: get(r, "note"), lines: [] });
    const d = drafts[drafts.length - 1]!;
    if (!text(d.date) && dateText) d.date = raw(r, "date");
    if (!d.department && dept) d.department = dept;
    if (!d.note && get(r, "note")) d.note = get(r, "note");
    d.lines.push(line);
  }

  const db = await getDb();
  const [people, existing] = await Promise.all([db.collection<Employee>(COLLECTIONS.employees).find({}, { projection: { empCode: 1, name: 1, active: 1 } }).toArray(), listWork()]);
  const byCode = new Map(people.map((p) => [p.empCode.toUpperCase(), p]));
  const byName = new Map<string, typeof people>();
  for (const p of people) byName.set(nameKey(p.name), [...(byName.get(nameKey(p.name)) ?? []), p]);
  // Names as they were when an entry was saved (the employee can be renamed later)
  const oldName = new Map(existing.flatMap((e) => e.rows.map((r) => [nameKey(r.name), r.employeeId] as const)));
  const saved = new Set(existing.map(savedSignature));
  // Chakki parts since taken off the lists (on saved work) still read, so re-importing an old sheet adds nothing
  const keepParts = new Set(existing.flatMap((e) => e.rows.map((r) => r.chakkiPart)).filter((x): x is string => !!x));
  const seen = new Set<string>();

  const rows: WorkImportRow[] = [];
  const inputs: { row: number; input: WorkInput }[] = [];
  for (const d of drafts) {
    const date = parseDate(d.date as never) ?? "";
    const dept = deptByText().get(norm(d.department));
    const out: WorkImportRow = { row: d.row, date, department: dept ? DEPT_LABEL[dept] : d.department, work: [], status: "problem" };
    rows.push(out);
    const problems: string[] = [];
    if (!date) problems.push("Date is missing or not a date");
    if (!dept) problems.push(d.department ? `Department "${d.department}" is not Welding, Colour, Fitting or Spares` : "Department is missing");

    const list: WorkInput["rows"] = [];
    // The worker's row the next assistant rows belong to (null when it had a problem)
    let owner: WorkInput["rows"][number] | null = null;
    let ownerOk = false;
    for (const l of d.lines) {
      // "Ramesh (EMP-012)": the code is written when two employees share the name
      const code = l.code || (/\(([^()]+)\)\s*$/.exec(l.name)?.[1]?.trim() ?? "");
      const plain = l.name.replace(/\s*\([^()]*\)\s*$/, "");
      const found = code ? byCode.get(code.toUpperCase()) : undefined;
      const named = !found && plain ? (byName.get(nameKey(plain)) ?? byName.get(nameKey(l.name))) : undefined;
      const p = found ?? (named?.length === 1 ? named[0] : named ? undefined : people.find((x) => x._id === oldName.get(nameKey(plain))));
      const quantity = toNum(l.quantity);
      const hours = sheetHours(l.hours); // 4.25, 4:15 or an Excel time cell
      const at = `Row ${l.row}: `;
      const notFound = `${at}employee "${l.name || l.code}" not found${named && named.length > 1 ? ` (two employees have this name: write the code after it, e.g. ${plain} (${named[0]!.empCode}))` : ""}`;
      if (isAssistant(l.role)) {
        out.work.push(`  + assistant ${p?.name ?? (l.name || l.code)}: ${hours ?? 0}h`);
        if (!p) problems.push(notFound);
        else if (hours === null || !Number.isFinite(hours) || hours <= 0) problems.push(`${at}enter the hours ${p.name} helped`);
        else if (!owner) problems.push(`${at}an Assistant row must come right under the worker they helped`);
        else if (ownerOk) owner.helpers.push({ employeeId: p._id, hours: Math.round(hours * 100) / 100 });
        continue;
      }
      owner = null;
      ownerOk = false;
      const workType: WorkType | null = !l.workType || norm(l.workType) === "normal" ? "normal" : norm(l.workType) === "theka" ? "theka" : null;
      // "16JT" in Size with no Category also works
      const joined = !l.category ? /^(\d+)\s*([a-z]+)$/i.exec(l.size) : null;
      const operation = dept ? pick(OPERATIONS[dept], l.operation) : l.operation;
      // Spares "Other": hours only, the quantity is 0 whatever the sheet says
      const qty = dept && noQty(dept, operation) ? 0 : quantity;
      const r = {
        operation,
        spareItem: dept === "spares" && hasOption(operation) ? pick(spareOptions(operation), l.option) : null,
        chakkiPart: dept && hasChakki(dept) ? pick([...chakkiPartsFor(dept), ...keepParts], l.chakki) : null,
        category: dept && noSize(dept, operation) ? null : (joined ? joined[2]! : l.category).toUpperCase().trim(),
        // Loading / Unloading: Size = tons
        size: dept && tonsWork(dept, operation) ? (String(l.size).trim().replace(/\s*tons?$/i, "") || null) : dept && noSize(dept, operation) ? null : String(joined ? joined[1] : l.size).trim(),
      };
      out.work.push(`${p?.name ?? (l.name || l.code)}: ${[r.operation, r.spareItem, r.chakkiPart, r.size && `${r.size} ${r.category}`].filter(Boolean).join(" · ")} × ${qty ?? 0}, ${hours ?? 0}h${workType === "theka" ? " (Theka)" : ""}`);
      if (!p) problems.push(notFound);
      else if (!workType) problems.push(`${at}Work type must be Normal or Theka`);
      else if (qty === null || !Number.isFinite(qty) || qty < 0) problems.push(`${at}enter the quantity`);
      else if (hours === null || !Number.isFinite(hours) || hours <= 0) problems.push(`${at}enter the hours ${p.name} worked`);
      else if (dept) {
        const wrong = workProblem(dept, r, keepParts);
        if (wrong) problems.push(at + wrong);
        else {
          owner = { employeeId: p._id, ...r, workType, quantity: Math.round(qty * 100) / 100, hours: Math.round(hours * 100) / 100, helpers: [] };
          ownerOk = true;
          list.push(owner);
        }
      }
    }
    if (problems.length) {
      out.message = problems[0];
      continue;
    }
    const parsed = workInput.safeParse({ date, department: dept, rows: list, note: d.note || null });
    if (!parsed.success) {
      out.message = parsed.error.issues[0]?.message ?? "Check this entry";
      continue;
    }
    const key = workSignature(date, dept!, parsed.data.rows);
    if (saved.has(key)) {
      out.status = "saved";
      out.message = "Already saved";
      continue;
    }
    if (seen.has(key)) {
      out.message = "Same entry twice in this sheet";
      continue;
    }
    seen.add(key);
    out.status = "new";
    inputs.push({ row: d.row, input: parsed.data });
  }
  return { file, sheet: grid.name, rows, inputs };
}

export async function previewWorkImport(buf: Buffer, file: string) {
  const { inputs: _i, ...p } = await plan(buf, file);
  return { ...p, counts: { new: p.rows.filter((r) => r.status === "new").length, saved: p.rows.filter((r) => r.status === "saved").length, problem: p.rows.filter((r) => r.status === "problem").length } };
}

/** Saves the new entries (each checked again, like the form). Entries with problems or already saved are skipped. */
export async function applyWorkImport(buf: Buffer, file: string, actor: Actor) {
  const { rows, inputs } = await plan(buf, file);
  let created = 0;
  const failed: { row: number; message: string }[] = [];
  for (const { row, input } of inputs) {
    try {
      await createWork(input, actor);
      created++;
    } catch (e) {
      failed.push({ row, message: (e as Error).message });
    }
  }
  return { created, months: [...new Set(inputs.map((i) => i.input.date.slice(0, 7)))], alreadySaved: rows.filter((r) => r.status === "saved").length, skipped: rows.filter((r) => r.status === "problem").length, failed };
}
