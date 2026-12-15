import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { monthLabel } from "@/lib/dates";
import { PART_LABEL, PARTS, labelKey, r2, r3, type Part } from "@/lib/production-cost";
import { assertEnabled, costCatalog, costInput, createCost, listCosts, type CostInput } from "@/lib/services/production-cost";
import { parseDate, readGrids, text, type Grid } from "./import";
import type { Cell, Column, SheetTab, Workbook } from "./layout";

/**
 * Production cost sheet (Sarvottam). One row per worker; the first row of an entry carries the product, part and
 * quantity, the next rows of the same entry only the worker and hours. The same layout is read back by the import.
 *
 *   Entry | Date | Category | Product | Part | Quantity | Weight of one (kg) | Total weight (kg) |
 *   Employee Code | Employee Name | Hours | Rate / hour (₹) | Cost (₹) | Total cost (₹) | Cost per kg (₹) | Note
 *
 * Import needs only: Date, Product ("18 BT Red"), Part (Fix / Runner / Pair), Quantity, Employee Code (or Name), Hours.
 * Weights, rates and costs are always worked out by the app.
 */

export const COST_COLUMNS: Column[] = [
  { header: "Entry", kind: "int", width: 7 },
  { header: "Date", kind: "text", width: 12 },
  { header: "Category", kind: "text", width: 11 },
  { header: "Product", kind: "text", width: 26 },
  { header: "Part", kind: "text", width: 8 },
  { header: "Quantity", kind: "qty", width: 10 },
  { header: "Weight of one (kg)", kind: "qty", width: 12 },
  { header: "Total weight (kg)", kind: "qty", width: 13 },
  { header: "Employee Code", kind: "text", width: 13 },
  { header: "Employee Name", kind: "text", width: 22 },
  { header: "Hours", kind: "hours", width: 8 },
  { header: "Rate / hour (₹)", kind: "rate", width: 12 },
  { header: "Cost (₹)", kind: "money", width: 12 },
  { header: "Total cost (₹)", kind: "money", width: 13 },
  { header: "Cost per kg (₹)", kind: "rate", width: 12 },
  { header: "Note", kind: "text", width: 24 },
];

export async function productionCostWorkbook(month: string | null, template = false): Promise<Workbook> {
  assertEnabled();
  const entries = template || !month ? [] : (await listCosts({ month })).reverse(); // oldest first
  const rows: Cell[][] = [];
  let kg = 0;
  let cost = 0;
  let hours = 0;
  entries.forEach((e, i) => {
    e.workers.forEach((w, j) => {
      const first = j === 0;
      rows.push([
        i + 1,
        first ? e.date : "",
        first ? e.category : "",
        first ? e.label : "",
        first ? PART_LABEL[e.part] : "",
        first ? e.quantity : null,
        first ? e.unitWeight : null,
        first ? e.totalWeight : null,
        w.empCode,
        w.name,
        w.hours,
        w.hourlyRate,
        w.cost,
        first ? e.totalCost : null,
        first ? e.costPerKg : null,
        first ? (e.note ?? "") : "",
      ]);
    });
    kg = r3(kg + e.totalWeight);
    cost = r2(cost + e.totalCost);
    hours = r2(hours + e.totalHours);
  });
  const title = template
    ? [`${COMPANY.name} · PRODUCTION COST (template)`, "Fill one row per employee. The first row of an entry has Date, Product (e.g. 18 BT Red), Part (Fix / Runner / Pair) and Quantity; more employees on the same entry: next rows with the same Entry number and only Employee Code + Hours.", "Weights, rates and costs are worked out by the app, so those columns can stay empty."]
    : [`${COMPANY.name} · PRODUCTION COST ${monthLabel(month!).toUpperCase()}`, "Total weight = Quantity × Weight of one · Cost = Hours × Rate / hour · Cost per kg = Total cost ÷ Total weight", `${entries.length} entries`];
  const tab: SheetTab = {
    name: template ? "Production cost" : `Production ${month}`,
    title,
    columns: COST_COLUMNS,
    rows,
    footer: entries.length ? [{ cells: ["", "TOTAL", "", "", "", null, null, kg, "", "", hours, null, null, cost, kg > 0 ? r2(cost / kg) : null, ""], style: "total" }] : [],
  };
  return { title: tab.name, tabs: [tab] };
}

// ---------- import ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS = {
  entry: ["entry", "entryno", "sr", "srno"],
  date: ["date", "productiondate"],
  product: ["product", "productname", "stone", "item"],
  part: ["part", "type", "fixrunnerpair"],
  quantity: ["quantity", "qty", "pieces", "pcs"],
  code: ["employeecode", "empcode", "employeeid", "code"],
  name: ["employeename", "employee", "name", "worker"],
  hours: ["hours", "hoursworked", "hrs", "workinghours"],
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

const PART_BY_TEXT: Record<string, Part> = { fix: "fix", fixed: "fix", fixstone: "fix", runner: "runner", runnerstone: "runner", pair: "pair", fixrunner: "pair", piece: "piece", pcs: "piece" };
const toNum = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = text(v).replace(/[,₹\s]|kgs?$/gi, "");
  return s === "" ? null : Number(s);
};

export interface CostImportRow {
  /** Sheet row of the entry's first line */
  row: number;
  date: string;
  product: string;
  part: string;
  quantity: number;
  workers: { code: string; name: string; hours: number }[];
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
  if (!grid || !header) throw new ApiError(400, "No table found. The sheet needs the columns Product, Hours and Employee Code (or Employee Name). Download the template to see the layout.");
  const c = header.cols;
  const get = (r: unknown[], k: ColKey) => (c[k] >= 0 ? r[c[k]] : null);

  // Group sheet rows into entries: a row with a Product starts one (or a new Entry number); worker-only rows join it.
  type Draft = { row: number; entryNo: string; date: unknown; product: string; part: string; quantity: unknown; note: string; workers: { row: number; code: string; name: string; hours: unknown }[] };
  const drafts: Draft[] = [];
  for (let i = header.index + 1; i < grid.rows.length; i++) {
    const r = grid.rows[i] ?? [];
    const product = text(get(r, "product"));
    const code = text(get(r, "code"));
    const name = text(get(r, "name"));
    const entryNo = text(get(r, "entry"));
    if (/^total$/i.test(text(get(r, "date"))) || /^total$/i.test(entryNo)) continue;
    if (!product && !code && !name) continue;
    const last = drafts[drafts.length - 1];
    const startsNew = !!product || !last || (entryNo && entryNo !== last.entryNo);
    if (startsNew) drafts.push({ row: i + 1, entryNo, date: get(r, "date"), product, part: text(get(r, "part")), quantity: get(r, "quantity"), note: text(get(r, "note")), workers: [] });
    if (code || name) drafts[drafts.length - 1]!.workers.push({ row: i + 1, code, name, hours: get(r, "hours") });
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
  // What is already saved, to skip entries imported before (export → import changes nothing)
  const sig = (date: string, product: string, part: string, qty: number, ws: { employeeId: string; hours: number }[]) =>
    [date, product, part, qty, ...ws.map((w) => `${w.employeeId}:${w.hours}`).sort()].join("|");
  const saved = new Set(existing.map((e) => sig(e.date, `${labelKey(e.category)}|${labelKey(e.label)}`, e.part, e.quantity, e.workers)));
  const seen = new Set<string>();

  const rows: CostImportRow[] = [];
  const inputs: { row: number; input: CostInput }[] = [];
  for (const d of drafts) {
    const date = parseDate(d.date) ?? "";
    const quantity = toNum(d.quantity);
    const out: CostImportRow = { row: d.row, date, product: d.product, part: d.part, quantity: Number.isFinite(quantity) ? quantity ?? 0 : 0, workers: [], status: "problem" };
    rows.push(out);
    const fail = (message: string) => ((out.message = message), undefined);
    const ws: { employeeId: string; hours: number }[] = [];
    let bad = "";
    for (const w of d.workers) {
      const hours = toNum(w.hours);
      const found = w.code ? byCode.get(w.code.toUpperCase()) : undefined;
      const named = !found && w.name ? byName.get(labelKey(w.name)) : undefined;
      const p = found ?? (named?.length === 1 ? named[0] : undefined);
      out.workers.push({ code: p?.empCode ?? w.code, name: p?.name ?? w.name, hours: hours ?? 0 });
      if (!p) bad ||= `Row ${w.row}: employee "${w.code || w.name}" not found${named && named.length > 1 ? " (two employees have this name: use the Employee Code)" : ""}`;
      else if (hours === null || !Number.isFinite(hours) || hours <= 0) bad ||= `Row ${w.row}: enter the hours ${p.name} worked`;
      else ws.push({ employeeId: p._id, hours: Math.round(hours * 100) / 100 });
    }
    if (!d.product) {
      fail("Employee rows without a Product row above them");
      continue;
    }
    if (!date) {
      fail("Date is missing or not a date");
      continue;
    }
    const groups = byLabel.get(labelKey(d.product)) ?? [];
    if (!groups.length) {
      fail(`Product "${d.product}" not found. Write it like the list, e.g. 18 BT Red`);
      continue;
    }
    if (groups.length > 1) {
      fail(`"${d.product}" is in more than one category`);
      continue;
    }
    const g = groups[0]!;
    const part = g.piece ? "piece" : PART_BY_TEXT[norm(d.part)];
    if (!part || !PARTS.includes(part)) {
      fail(`Part "${d.part || "(empty)"}": write Fix, Runner or Pair`);
      continue;
    }
    out.part = PART_LABEL[part];
    if (!d.workers.length) {
      fail("No employee and hours for this entry");
      continue;
    }
    if (bad) {
      fail(bad);
      continue;
    }
    const parsed = costInput.safeParse({ date, product: g.key, part, quantity: quantity ?? undefined, workers: ws, note: d.note || null });
    if (!parsed.success) {
      fail(parsed.error.issues[0]?.message ?? "Check this entry");
      continue;
    }
    const key = sig(date, g.key, part, parsed.data.quantity, ws);
    if (saved.has(key)) {
      out.status = "saved";
      out.message = "Already saved";
      continue;
    }
    if (seen.has(key)) {
      fail("Same entry twice in this sheet");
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
  return { created, alreadySaved: rows.filter((r) => r.status === "saved").length, skipped: rows.filter((r) => r.status === "problem").length, failed };
}
