import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, productionItems, type Employee } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { monthLabel } from "@/lib/dates";
import { OPERATIONS, PART_LABEL, PARTS, labelKey, r2, r3, type Part } from "@/lib/production-cost";
import { assertEnabled, costCatalog, costInput, costSignature, costView, createCost, listCosts, type CostInput } from "@/lib/services/production-cost";
import { parseDate, readGrids, text, type Grid } from "./import";
import type { Cell, Column, SheetTab, Workbook } from "./layout";

/**
 * Production cost sheet (Sarvottam). An entry takes as many rows as it has products or employees (whichever is more):
 * row 1 holds the first product and the first employee, row 2 the second of each, and so on. Every row of an entry
 * has the same Entry number. The entry's totals are on its first row. The import reads the same layout back.
 *
 *   Entry | Entry date | Product name ("20 BT Red Pair") | Quantity | Weight (kg) | No. of products | Total weight (kg) |
 *   Operation (Main Operator, Tagadi pe, …) | Employee name | Hours | Cost (₹) | Total cost (₹) | Cost per kg (₹) | Note
 *
 * Theka work comes under the products and employees, one row each: "Grinding (Theka operation)" as the product name,
 * "Ramesh (from Theka)", and the cost "₹500.00 (from Theka)". No quantity, weight or hours: its pieces are not products.
 *
 * Import needs only: Entry, Entry date, Product name with its part, Quantity, Employee name, Hours (Operation is optional). Weights and costs
 * are always worked out by the app. Older files (separate Part and Employee Code columns) still work.
 */

export const COST_COLUMNS: Column[] = [
  { header: "Entry", kind: "int", width: 7 },
  { header: "Entry date", kind: "text", width: 12 },
  { header: "Product name", kind: "text", width: 28 },
  { header: "Quantity", kind: "qty", width: 10 },
  { header: "Weight (kg)", kind: "qty", width: 12 },
  { header: "No. of products", kind: "qty", width: 12 },
  { header: "Total weight (kg)", kind: "qty", width: 13 },
  { header: "Operation", kind: "text", width: 24 },
  { header: "Employee name", kind: "text", width: 30 },
  { header: "Hours", kind: "hours", width: 8 },
  { header: "Cost (₹)", kind: "money", width: 24 },
  { header: "Total cost (₹)", kind: "money", width: 14 },
  { header: "Cost per kg (₹)", kind: "rate", width: 12 },
  { header: "Note", kind: "text", width: 24 },
];
const COST_COL = COST_COLUMNS.findIndex((c) => c.header === "Cost (₹)");
const FROM_THEKA = "(from Theka)";
const THEKA_OPERATION = "(Theka operation)";

/** The part as written after the product name: "20 BT Red Jaam" / "… Runner" / "… Pair". Other products have none. */
const PART_WORD: Record<Part, string> = { fix: " Jaam", runner: " Runner", pair: " Pair", piece: "" };

/** Employees who share a name with someone else are written with their code, so the import knows who is meant. */
async function sharedNames(): Promise<Set<string>> {
  const people = await (await getDb()).collection<Employee>(COLLECTIONS.employees).find({}, { projection: { name: 1 } }).toArray();
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const p of people) {
    const k = labelKey(p.name);
    if (seen.has(k)) shared.add(k);
    seen.add(k);
  }
  return shared;
}

export async function productionCostWorkbook(month: string | null, template = false): Promise<Workbook> {
  assertEnabled();
  const entries = template || !month ? [] : (await listCosts({ month })).reverse(); // oldest first
  const shared = entries.length ? await sharedNames() : new Set<string>();
  const who = (p: { name: string; empCode: string }) => (shared.has(labelKey(p.name)) ? `${p.name} (${p.empCode})` : p.name);
  const rows: Cell[][] = [];
  const notes: NonNullable<SheetTab["notes"]> = [];
  let kg = 0;
  let qty = 0;
  let cost = 0;
  let hours = 0;
  entries.forEach((e, n) => {
    const items = productionItems(e);
    const count = r2(items.reduce((s, i) => s + i.quantity, 0));
    const made = Math.max(items.length, e.workers.length);
    const theka = e.theka ?? [];
    for (let j = 0; j < made + theka.length; j++) {
      const i = items[j];
      const w = e.workers[j];
      const t = theka[j - made];
      const first = j === 0;
      if (t) notes.push({ row: rows.length, col: COST_COL, text: FROM_THEKA });
      rows.push([
        n + 1,
        first ? e.date : "",
        t ? `${t.operationName} ${THEKA_OPERATION}` : i ? `${i.label}${PART_WORD[i.part]}` : "",
        i?.quantity ?? null,
        i?.totalWeight ?? null,
        first ? count : null,
        first ? e.totalWeight : null,
        t ? "Theka" : (w?.operation ?? ""),
        t ? `${who(t)} ${FROM_THEKA}` : w ? who(w) : "",
        w?.hours ?? null,
        t ? t.amount : (w?.cost ?? null),
        first ? e.totalCost : null,
        first ? e.costPerKg : null,
        first ? (e.note ?? "") : "",
      ]);
    }
    kg = r3(kg + e.totalWeight);
    qty = r2(qty + count);
    cost = r2(cost + e.totalCost);
    hours = r2(hours + e.totalHours);
  });
  const title = template
    ? [
        `${COMPANY.name} · DAILY PRODUCTION (template)`,
        "Every row of one entry has the same Entry number. Row 1: Entry date, the first Product name with its part (e.g. 20 BT Red Pair, Runner or Jaam), Quantity, and the first Employee name + Hours. Operation is optional: Main Operator, Tagadi pe, Finishing pe, Farma Khulae/Kasae Small, Farma Khulae/Kasae Big or Rest. More products or employees: next rows, same Entry number.",
        "Weights and costs are worked out by the app, so those columns can stay empty.",
      ]
    : [`${COMPANY.name} · DAILY PRODUCTION ${monthLabel(month!).toUpperCase()}`, "Total weight = all products of the entry · Total cost = cost of all its employees and Theka work · Cost per kg = Total cost ÷ Total weight", `${entries.length} entries`];
  const tab: SheetTab = {
    name: template ? "Production cost" : `Production ${month}`,
    title,
    columns: COST_COLUMNS,
    rows,
    notes,
    footer: entries.length ? [{ cells: ["", "TOTAL", "", null, null, qty, kg, "", "", hours, null, cost, kg > 0 ? r2(cost / kg) : null, ""], style: "total" }] : [],
  };
  return { title: tab.name, tabs: [tab] };
}

// ---------- import ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS = {
  entry: ["entry", "entryno", "sr", "srno"],
  date: ["entrydate", "date", "productiondate"],
  product: ["product", "productname", "stone", "item"],
  part: ["part", "type", "fixrunnerpair"],
  quantity: ["quantity", "qty", "pieces", "pcs"],
  code: ["employeecode", "empcode", "employeeid", "code"],
  name: ["employeename", "employee", "name", "worker"],
  operation: ["operation", "dhalaeoperation", "dhalae", "work"],
  hours: ["hours", "hoursworked", "hrs", "workinghours"],
  theka: ["thekawork"],
  note: ["note", "remarks", "remark"],
} as const;
type ColKey = keyof typeof COLS;

function findHeader(g: Grid) {
  for (let i = 0; i < Math.min(g.rows.length, 30); i++) {
    const cells = (g.rows[i] ?? []).map((c) => norm(text(c)));
    const at = (keys: readonly string[]) => cells.findIndex((c) => keys.includes(c));
    const cols = Object.fromEntries((Object.keys(COLS) as ColKey[]).map((k) => [k, at(COLS[k])])) as Record<ColKey, number>;
    if (cols.product >= 0 && cols.hours >= 0 && (cols.code >= 0 || cols.name >= 0)) return { index: i, cols };
  }
  return null;
}

const PART_BY_TEXT: Record<string, Part> = { jaam: "fix", fix: "fix", fixed: "fix", fixstone: "fix", jaamrunner: "pair", runner: "runner", runnerstone: "runner", pair: "pair", fixrunner: "pair", piece: "piece", pcs: "piece" };
const toNum = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = text(v).replace(/[,₹\s]|kgs?$/gi, "");
  return s === "" ? null : Number(s);
};

export interface CostImportRow {
  /** Sheet row of the entry's first line */
  row: number;
  date: string;
  products: { product: string; part: string; quantity: number }[];
  workers: { code: string; name: string; operation: string; hours: number }[];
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
  if (!grid || !header) throw new ApiError(400, "No table found. The sheet needs the columns Product name, Employee name and Hours. Download the template to see the layout.");
  const c = header.cols;
  const get = (r: unknown[], k: ColKey) => (c[k] >= 0 ? r[c[k]] : null);

  // Group sheet rows into entries: a new Entry number starts one (without an Entry column: a filled-in Date does).
  type Draft = { row: number; entryNo: string; date: unknown; note: string; theka: boolean; items: { row: number; product: string; part: string; quantity: unknown }[]; workers: { row: number; code: string; name: string; operation: string; hours: unknown }[] };
  const drafts: Draft[] = [];
  for (let i = header.index + 1; i < grid.rows.length; i++) {
    const r = grid.rows[i] ?? [];
    const product = text(get(r, "product"));
    const code = text(get(r, "code"));
    const name = text(get(r, "name"));
    const entryNo = text(get(r, "entry"));
    const dateCell = get(r, "date");
    if (/^total$/i.test(text(dateCell)) || /^total$/i.test(entryNo)) continue;
    if (!product && !code && !name) continue;
    const last = drafts[drafts.length - 1];
    const startsNew = !last || (entryNo ? entryNo !== last.entryNo : !!text(dateCell));
    if (startsNew) drafts.push({ row: i + 1, entryNo, date: dateCell, note: text(get(r, "note")), theka: false, items: [], workers: [] });
    const d = drafts[drafts.length - 1]!;
    if (!text(d.date) && text(dateCell)) d.date = dateCell;
    if (!d.note && text(get(r, "note"))) d.note = text(get(r, "note"));
    // Theka work is added on the page from the Theka list, never typed in a sheet
    const operation = /\(theka operation\)/i.test(product);
    const fromTheka = operation || /\(from theka\)/i.test(name);
    if (fromTheka || text(get(r, "theka"))) d.theka = true;
    if (product && !operation) d.items.push({ row: i + 1, product, part: text(get(r, "part")), quantity: get(r, "quantity") });
    if ((code || name) && !fromTheka) d.workers.push({ row: i + 1, code, name, operation: text(get(r, "operation")), hours: get(r, "hours") });
  }

  const [catalog, people, existing] = await Promise.all([
    costCatalog(),
    (await getDb()).collection<Employee>(COLLECTIONS.employees).find({}, { projection: { empCode: 1, name: 1, active: 1 } }).toArray(),
    listCosts(),
  ]);
  const byLabel = new Map<string, typeof catalog>();
  for (const g of catalog) byLabel.set(labelKey(g.label), [...(byLabel.get(labelKey(g.label)) ?? []), g]);
  const byCode = new Map(people.map((p) => [p.empCode.toUpperCase(), p]));
  const byName = new Map<string, typeof people>();
  for (const p of people) byName.set(labelKey(p.name), [...(byName.get(labelKey(p.name)) ?? []), p]);
  // Names as they were when an entry was saved (the employee can be renamed later)
  const oldName = new Map(existing.flatMap((e) => e.workers.map((w) => [labelKey(w.name), w.employeeId] as const)));
  // What is already saved, to skip entries imported before (export → import changes nothing)
  const saved = new Set(existing.map((e) => costView(e)).map((v) => costSignature(v.date, v.items, v.workers)));
  const seen = new Set<string>();

  const rows: CostImportRow[] = [];
  const inputs: { row: number; input: CostInput }[] = [];
  for (const d of drafts) {
    const date = parseDate(d.date) ?? "";
    const out: CostImportRow = { row: d.row, date, products: [], workers: [], status: "problem" };
    rows.push(out);
    const problems: string[] = [];

    const items: CostInput["items"] = [];
    for (const it of d.items) {
      const quantity = toNum(it.quantity);
      // "20 BT Red Pair" = the stone and its part; with a Part column the name is only the stone
      const named = byLabel.has(labelKey(it.product)) ? null : /^(.*\S)\s+(jaam|fixed|fix|runner|pair)$/i.exec(it.product);
      const groups = byLabel.get(labelKey(named ? named[1]! : it.product)) ?? [];
      const g = groups.length === 1 ? groups[0]! : null;
      const part = g?.piece ? "piece" : PART_BY_TEXT[norm(named ? named[2]! : it.part)];
      out.products.push({ product: g?.label ?? it.product, part: part ? PART_LABEL[part] : it.part, quantity: quantity !== null && Number.isFinite(quantity) ? quantity : 0 });
      if (!groups.length) problems.push(`Row ${it.row}: product "${it.product}" not found. Write it like the list, e.g. 18 BT Red Pair`);
      else if (!g) problems.push(`Row ${it.row}: "${it.product}" is in more than one category`);
      else if (!part || !PARTS.includes(part)) problems.push(`Row ${it.row}: write Jaam, Runner or Pair after "${it.product}"`);
      else if (quantity === null || !Number.isFinite(quantity) || quantity <= 0) problems.push(`Row ${it.row}: enter the quantity of ${g.label}`);
      else items.push({ product: g.key, part, quantity: Math.round(quantity * 100) / 100 });
    }

    const ws: { employeeId: string; operation: (typeof OPERATIONS)[number] | null; hours: number }[] = [];
    for (const w of d.workers) {
      const hours = toNum(w.hours);
      // "Ramesh (EMP-012)": the code is written when two employees share the name
      const code = w.code || (/\(([^()]+)\)\s*$/.exec(w.name)?.[1]?.trim() ?? "");
      const found = code ? byCode.get(code.toUpperCase()) : undefined;
      const named = !found && w.name ? byName.get(labelKey(w.name)) : undefined;
      const p = found ?? (named?.length === 1 ? named[0] : named ? undefined : people.find((x) => x._id === oldName.get(labelKey(w.name))));
      const operation = OPERATIONS.find((o) => norm(o) === norm(w.operation));
      out.workers.push({ code: p?.empCode ?? w.code, name: p?.name ?? w.name, operation: operation ?? w.operation, hours: hours ?? 0 });
      if (!p) problems.push(`Row ${w.row}: employee "${w.code || w.name}" not found${named && named.length > 1 ? ` (two employees have this name: write the code after it, e.g. ${w.name} (${named[0]!.empCode}))` : ""}`);
      else if (w.operation && !operation) problems.push(`Row ${w.row}: operation "${w.operation}" not known. Use ${OPERATIONS.join(", ")}`);
      else if (hours === null || !Number.isFinite(hours) || hours <= 0) problems.push(`Row ${w.row}: enter the hours ${p.name} worked`);
      else ws.push({ employeeId: p._id, operation: operation ?? null, hours: Math.round(hours * 100) / 100 });
    }

    if (!date) problems.unshift("Date is missing or not a date");
    if (!d.items.length) problems.push("No product for this entry");
    if (!d.workers.length && !d.theka) problems.push("No employee and hours for this entry");
    if (problems.length) {
      out.message = problems[0];
      continue;
    }
    const key = costSignature(date, items, ws);
    if (saved.has(key)) {
      out.status = "saved";
      out.message = "Already saved";
      continue;
    }
    if (d.theka) {
      out.message = "Has Theka work, which can't come from a sheet. Add this entry on the page with “Add from Theka work”";
      continue;
    }
    const parsed = costInput.safeParse({ date, items, workers: ws, note: d.note || null });
    if (!parsed.success) {
      out.message = parsed.error.issues[0]?.message ?? "Check this entry";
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

export async function previewCostImport(buf: Buffer, file: string) {
  const { inputs: _i, ...p } = await plan(buf, file);
  return { ...p, counts: { new: p.rows.filter((r) => r.status === "new").length, saved: p.rows.filter((r) => r.status === "saved").length, problem: p.rows.filter((r) => r.status === "problem").length } };
}

/** Saves the new entries (each checked again, like the form). Entries with problems or already saved are skipped. */
export async function applyCostImport(buf: Buffer, file: string, actor: Actor) {
  const { rows, inputs } = await plan(buf, file);
  let created = 0;
  const failed: { row: number; message: string }[] = [];
  for (const { row, input } of inputs) {
    try {
      await createCost(input, actor);
      created++;
    } catch (e) {
      failed.push({ row, message: (e as Error).message });
    }
  }
  return { created, months: [...new Set(inputs.map((i) => i.input.date.slice(0, 7)))], alreadySaved: rows.filter((r) => r.status === "saved").length, skipped: rows.filter((r) => r.status === "problem").length, failed };
}
