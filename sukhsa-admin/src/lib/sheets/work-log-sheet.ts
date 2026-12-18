import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee, type WorkLog } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { monthLabel } from "@/lib/dates";
import { DEPARTMENTS, DEPT_LABEL, OPERATIONS, WORK_TYPE_LABEL, chakkiPartsFor, hasChakki, hasOption, noSize, parseHours, r2, spareOptions, workProblem, type Department, type WorkType } from "@/lib/work-log";
import { assertEnabled, costOf, createWork, listWork, totalCostOf, workInput, type WorkInput } from "@/lib/services/work-log";
import { parseDate, readGrids, text, type Grid } from "./import";
import type { Cell, Column, SheetTab, Workbook } from "./layout";

/**
 * Work Management sheet (Sukhsa). Tab 1: one row per row of work, with its Date and Department on every row (so the
 * sheet can be filtered by any employee, date or department); rows of one entry share the Entry number, the Note is
 * on its first row. Tab 2 "Employees": one line per employee with their hours per department, Normal / Theka hours,
 * quantity and days worked. The import reads tab 1 back.
 *
 *   Entry | Date | Department | Employee name | Work type | Operation / Colour / Spare part | Option | Chakki part |
 *   Category | Size | Quantity | Hours | Cost (₹) | Note
 *
 * Cost = hours x the employee's hourly rate, rounded off to whole rupees. The import ignores it (always worked out again).
 *
 * Import: Date and Department may also be left empty on the next rows of an entry. Work type empty = Normal.
 * Entries already saved are skipped, so importing an export again adds nothing.
 */

export const WORK_COLUMNS: Column[] = [
  { header: "Entry", kind: "int", width: 7 },
  { header: "Date", kind: "text", width: 12 },
  { header: "Department", kind: "text", width: 12 },
  { header: "Employee name", kind: "text", width: 26 },
  { header: "Work type", kind: "text", width: 10 },
  { header: "Operation", kind: "text", width: 20 },
  { header: "Option", kind: "text", width: 18 },
  { header: "Chakki part", kind: "text", width: 12 },
  { header: "Category", kind: "text", width: 10 },
  { header: "Size", kind: "text", width: 8 },
  { header: "Quantity", kind: "qty", width: 10 },
  { header: "Hours", kind: "hours", width: 8 },
  { header: "Cost (₹)", kind: "rupees", width: 11 },
  { header: "Note", kind: "text", width: 24 },
];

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
  const entries = template || !month ? [] : (await listWork({ month })).reverse(); // oldest first
  const shared = entries.length ? await sharedNames() : new Set<string>();
  const who = (p: { name: string; empCode: string }) => (shared.has(nameKey(p.name)) ? `${p.name} (${p.empCode})` : p.name);
  const rows: Cell[][] = [];
  let qty = 0;
  let hours = 0;
  let cost = 0;
  entries.forEach((e, n) => {
    e.rows.forEach((r, j) => {
      const first = j === 0;
      rows.push([
        n + 1,
        e.date,
        DEPT_LABEL[e.department],
        who(r),
        WORK_TYPE_LABEL[r.workType ?? "normal"],
        r.operation,
        r.spareItem ?? "",
        r.chakkiPart ?? "",
        r.category ?? "",
        r.size ?? "",
        r.quantity,
        r.hours,
        costOf(r),
        first ? (e.note ?? "") : "",
      ]);
    });
    qty = r2(qty + e.totalQty);
    hours = r2(hours + e.totalHours);
    cost += totalCostOf(e);
  });
  const title = template
    ? [
        `${COMPANY.name} · WORK MANAGEMENT (template)`,
        "One row per work. Rows of one entry share the Entry number; Date and Department on its first row. Department: Welding, Colour, Fitting or Spares. Work type: Normal or Theka.",
        "Welding / Fitting: Operation · Colour: the colour in Operation · Spares: the spare part in Operation and its choice in Option. Colour and Fitting also need the Chakki part. Category JT or BT, Size e.g. 16.",
      ]
    : [`${COMPANY.name} · WORK MANAGEMENT ${monthLabel(month!).toUpperCase()}`, "One row per work · Cost = hours × hourly rate, rounded off to whole rupees · Spares Loading / Unloading have no category or size", `${entries.length} entries`];
  const tab: SheetTab = {
    name: template ? "Work Management" : `Work ${month}`,
    title,
    columns: WORK_COLUMNS,
    rows,
    footer: entries.length ? [{ cells: ["", "TOTAL", "", "", "", "", "", "", "", "", qty, hours, cost, ""], style: "total" }] : [],
  };
  return { title: tab.name, tabs: template ? [tab] : [tab, employeesTab(entries, month!)] };
}

/** One line per employee: their hours in each department, Normal / Theka hours, quantity and days worked. */
function employeesTab(entries: WorkLog[], month: string): SheetTab {
  type Sum = { name: string; empCode: string; days: Set<string>; dept: Record<Department, number>; normal: number; theka: number; qty: number; cost: number };
  const by = new Map<string, Sum>();
  for (const e of entries)
    for (const r of e.rows) {
      const s = by.get(r.employeeId) ?? { name: r.name, empCode: r.empCode, days: new Set<string>(), dept: { welding: 0, colour: 0, fitting: 0, spares: 0 }, normal: 0, theka: 0, qty: 0, cost: 0 };
      s.days.add(e.date);
      s.dept[e.department] = r2(s.dept[e.department] + r.hours);
      if (r.workType === "theka") s.theka = r2(s.theka + r.hours);
      else s.normal = r2(s.normal + r.hours);
      s.qty = r2(s.qty + r.quantity);
      s.cost += costOf(r);
      by.set(r.employeeId, s);
    }
  const list = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  const sum = (f: (s: Sum) => number) => r2(list.reduce((t, s) => t + f(s), 0));
  const hoursOf = (s: Sum) => r2(s.normal + s.theka);
  return {
    name: "Employees",
    title: [`${COMPANY.name} · WORK BY EMPLOYEE ${monthLabel(month).toUpperCase()}`, "Hours per department, Normal and Theka hours, quantity, cost and days worked · Cost = hours × hourly rate, rounded off to whole rupees", `${list.length} employees`],
    columns: [
      { header: "Employee code", kind: "text", width: 13 },
      { header: "Employee name", kind: "text", width: 26 },
      { header: "Days worked", kind: "int", width: 11 },
      ...DEPARTMENTS.map((d): Column => ({ header: `${DEPT_LABEL[d]} hours`, kind: "hours", width: 12 })),
      { header: "Normal hours", kind: "hours", width: 12 },
      { header: "Theka hours", kind: "hours", width: 12 },
      { header: "Total hours", kind: "hours", width: 12 },
      { header: "Quantity", kind: "qty", width: 10 },
      { header: "Total cost (₹)", kind: "rupees", width: 14 },
    ],
    rows: list.map((s) => [s.empCode, s.name, s.days.size, ...DEPARTMENTS.map((d) => s.dept[d] || null), s.normal || null, s.theka || null, hoursOf(s), s.qty, s.cost]),
    footer: list.length ? [{ cells: ["", "TOTAL", null, ...DEPARTMENTS.map((d) => sum((s) => s.dept[d])), sum((s) => s.normal), sum((s) => s.theka), sum(hoursOf), sum((s) => s.qty), sum((s) => s.cost)], style: "total" }] : [],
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
const DEPT_BY_TEXT = new Map<string, Department>(DEPARTMENTS.flatMap((d) => [[norm(d), d], [norm(DEPT_LABEL[d]), d]] as const).concat([["color", "colour"], ["wielding", "welding"], ["spare", "spares"]]));

/** Same entry = same date, department and rows of work. */
export function workSignature(date: string, department: string, rows: { employeeId: string; operation: string; spareItem?: string | null; chakkiPart?: string | null; category?: string | null; size?: string | null; workType?: string; quantity: number; hours: number }[]) {
  return [date, department, ...rows.map((r) => [r.employeeId, r.operation, r.spareItem ?? "", r.chakkiPart ?? "", r.category ?? "", r.size ?? "", r.workType ?? "normal", r.quantity, r.hours].join("#")).sort()].join(";");
}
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
  type Line = { row: number; name: string; code: string; workType: string; operation: string; option: string; chakki: string; category: string; size: string; quantity: unknown; hours: unknown };
  type Draft = { row: number; entryNo: string; date: unknown; department: string; note: string; lines: Line[] };
  const drafts: Draft[] = [];
  for (let i = header.index + 1; i < grid.rows.length; i++) {
    const r = grid.rows[i] ?? [];
    const entryNo = get(r, "entry");
    const dateText = get(r, "date");
    if (/^total$/i.test(dateText) || /^total$/i.test(entryNo)) continue;
    const line: Line = { row: i + 1, name: get(r, "name"), code: get(r, "code"), workType: get(r, "workType"), operation: get(r, "operation"), option: get(r, "option"), chakki: get(r, "chakki"), category: get(r, "category"), size: get(r, "size"), quantity: raw(r, "quantity"), hours: raw(r, "hours") };
    if (!line.name && !line.code && !line.operation) continue;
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
  const seen = new Set<string>();

  const rows: WorkImportRow[] = [];
  const inputs: { row: number; input: WorkInput }[] = [];
  for (const d of drafts) {
    const date = parseDate(d.date as never) ?? "";
    const dept = DEPT_BY_TEXT.get(norm(d.department));
    const out: WorkImportRow = { row: d.row, date, department: dept ? DEPT_LABEL[dept] : d.department, work: [], status: "problem" };
    rows.push(out);
    const problems: string[] = [];
    if (!date) problems.push("Date is missing or not a date");
    if (!dept) problems.push(d.department ? `Department "${d.department}" is not Welding, Colour, Fitting or Spares` : "Department is missing");

    const list: WorkInput["rows"] = [];
    for (const l of d.lines) {
      // "Ramesh (EMP-012)": the code is written when two employees share the name
      const code = l.code || (/\(([^()]+)\)\s*$/.exec(l.name)?.[1]?.trim() ?? "");
      const plain = l.name.replace(/\s*\([^()]*\)\s*$/, "");
      const found = code ? byCode.get(code.toUpperCase()) : undefined;
      const named = !found && plain ? (byName.get(nameKey(plain)) ?? byName.get(nameKey(l.name))) : undefined;
      const p = found ?? (named?.length === 1 ? named[0] : named ? undefined : people.find((x) => x._id === oldName.get(nameKey(plain))));
      const quantity = toNum(l.quantity);
      const hours = typeof l.hours === "number" ? l.hours : parseHours(text(l.hours as never)); // 4.25 or 4:15
      const workType: WorkType | null = !l.workType || norm(l.workType) === "normal" ? "normal" : norm(l.workType) === "theka" ? "theka" : null;
      // "16JT" in Size with no Category also works
      const joined = !l.category ? /^(\d+)\s*([a-z]+)$/i.exec(l.size) : null;
      const operation = dept ? pick(OPERATIONS[dept], l.operation) : l.operation;
      const r = {
        operation,
        spareItem: dept === "spares" && hasOption(operation) ? pick(spareOptions(operation), l.option) : null,
        chakkiPart: dept && hasChakki(dept) ? pick(chakkiPartsFor(dept), l.chakki) : null,
        category: dept && noSize(dept, operation) ? null : (joined ? joined[2]! : l.category).toUpperCase().trim(),
        size: dept && noSize(dept, operation) ? null : String(joined ? joined[1] : l.size).trim(),
      };
      out.work.push(`${p?.name ?? (l.name || l.code)}: ${[r.operation, r.spareItem, r.chakkiPart, r.size && `${r.size} ${r.category}`].filter(Boolean).join(" · ")} × ${quantity ?? 0}, ${hours ?? 0}h${workType === "theka" ? " (Theka)" : ""}`);
      const at = `Row ${l.row}: `;
      if (!p) problems.push(`${at}employee "${l.name || l.code}" not found${named && named.length > 1 ? ` (two employees have this name: write the code after it, e.g. ${plain} (${named[0]!.empCode}))` : ""}`);
      else if (!workType) problems.push(`${at}Work type must be Normal or Theka`);
      else if (quantity === null || !Number.isFinite(quantity) || quantity < 0) problems.push(`${at}enter the quantity`);
      else if (hours === null || !Number.isFinite(hours) || hours <= 0) problems.push(`${at}enter the hours ${p.name} worked`);
      else if (dept) {
        const wrong = workProblem(dept, r);
        if (wrong) problems.push(at + wrong);
        else list.push({ employeeId: p._id, ...r, workType, quantity: Math.round(quantity * 100) / 100, hours: Math.round(hours * 100) / 100 });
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
