/**
 * Work Management (Sukhsa) rules shared by the page and the server. Safe to import anywhere.
 *
 *   One entry = one date + one department + rows of work. One row = one employee doing one operation
 *   on a category + size, with the quantity and hours. The same employee can have many rows (many kinds of work on one day).
 *     Welding: the operation (Tacking, Line, ...)
 *     Colour:  the colour (the order form's colours) + the Chakki part
 *     Fitting: the operation (Kachhi / Complete Fitting / Grinding) + the Chakki part
 *     Spares:  the spare part + its option, as on the order form ("Other" is typed in);
 *              Loading / Unloading (Salt, Chakki or Spares) have no category; their Size is the tons moved;
 *              Handi Kasae and Panni Lagana have no option
 *   Every row is Normal or Theka work.
 *   A row can have assistants (helpers): other employees who helped on the same work. They share the row's work
 *   (operation, size, quantity, work type); only their hours are their own.
 *   Cost of a row = hours x the employee's hourly rate, rounded off to whole rupees (4h 15m x ₹85.70 = 364.23 -> ₹364),
 *   plus each assistant's hours x their rate. Cost per piece = the row's whole cost / its quantity.
 *   The rates are saved on each row, so a later pay change never alters saved work.
 */
import { COMPANY } from "@/lib/company";
import { SPARE_PARTS, fieldOf } from "@/lib/orders/fields";

export const WORK_MANAGEMENT = !!COMPANY.workManagement;

export const DEPARTMENTS = ["welding", "colour", "fitting", "spares"] as const;
export type Department = (typeof DEPARTMENTS)[number];
export const DEPT_LABEL: Record<Department, string> = { welding: "Welding", colour: "Colour", fitting: "Fitting", spares: "Spares" };

/** What the "operation" column holds in each department, and its choices. */
export const OP_LABEL: Record<Department, string> = { welding: "Operation", colour: "Colour", fitting: "Operation", spares: "Spare part" };
export const OPERATIONS: Record<Department, string[]> = {
  welding: ["Tacking", "Line", "Center", "Faaba Lagana", "Bush", "Ring", "Mooh", "Thala-Ring Welding"],
  colour: fieldOf("color").options,
  fitting: ["Kachhi Fitting", "Complete Fitting", "Grinding"],
  spares: [...SPARE_PARTS.map((p) => p.label), "Handi Kasae", "Panni Lagana", "Loading", "Unloading", "Other"],
};

/** Spares Loading / Unloading (not the Chakki part Load / Unload): Salt, Chakki or Spares, with no category or size. */
export const LOADING_WORK = ["Loading", "Unloading"];
export const LOADING_OPTIONS = ["Salt", "Chakki", "Spares"];
/** Spares work with nothing to choose in the Option column. */
export const NO_OPTION_WORK = ["Handi Kasae", "Panni Lagana"];
export const hasOption = (part: string) => !NO_OPTION_WORK.includes(part);
/** Spares "Other": the part is typed in and only the hours are recorded (no category, size or quantity). */
export const HOURS_ONLY_WORK = ["Other"];
/** Most characters for a typed spare part ("Other"). */
export const SPARE_TEXT_MAX = 1000;
/** This row has no quantity (saved as 0): only hours. */
export const noQty = (d: Department, operation: string) => d === "spares" && HOURS_ONLY_WORK.includes(operation);
/** This row has no category or size list (Loading / Unloading type the tons in Size instead). */
export const noSize = (d: Department, operation: string) => d === "spares" && (LOADING_WORK.includes(operation) || HOURS_ONLY_WORK.includes(operation));
/** Spares Loading / Unloading: Size = the tons moved (all the row's vehicles together), Quantity = vehicles. */
export const tonsWork = (d: Department, operation: string) => d === "spares" && LOADING_WORK.includes(operation);
export const MAX_TONS = 1000;
/** Tons as typed ("6", "5.5"); null = empty or not a number. */
export const parseTons = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

export const WORK_TYPES = ["normal", "theka"] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export const WORK_TYPE_LABEL: Record<WorkType, string> = { normal: "Normal", theka: "Theka" };

/** Spares: the options of a spare part (as on the order form). Empty = typed in ("Other"). */
export const spareOptions = (part: string) => (part === "Other" ? [] : LOADING_WORK.includes(part) ? LOADING_OPTIONS : (SPARE_PARTS.find((p) => p.label === part)?.options ?? []));

/** Colour's Chakki parts. */
export const CHAKKI_PARTS = ["Chakki", "Hopper", "Handle", "Handi", "Garari", "Tappa", "Pulley", "Gata"];
/** Fitting's Chakki parts: the hopper is two jobs ("Hopper Kasae", "Hopper Ready"), plus Patti. */
const FITTING_PARTS = ["Chakki", "Hopper Kasae", "Hopper Ready", "Handle", "Garari", "Jaam", "Runner", "Pulley", "Patti", "Handi"];
/**
 * Chakki parts of a department. `keep`: a part saved on old work that has since been taken off the list
 * (Ready, Kasai, Load, Unload, …): it stays valid there, so old entries can still be edited.
 */
export const chakkiPartsFor = (d: Department, keep?: string | null) => {
  const list = d === "fitting" ? FITTING_PARTS : CHAKKI_PARTS;
  return keep && !list.includes(keep) ? [...list, keep] : list;
};
/** Colour and Fitting rows also name the Chakki part. */
export const hasChakki = (d: Department) => d === "colour" || d === "fitting";

/** Category and size from the order form's sizes: "14JT" → JT 14, "30BT" → BT 30. */
const SIZE_LIST = fieldOf("size").options
  .map((o) => o.match(/^(\d+)\s*([A-Z]+)$/i))
  .filter((m): m is RegExpMatchArray => !!m)
  .map((m) => ({ category: m[2]!.toUpperCase(), size: m[1]! }));
export const WORK_CATEGORIES = [...new Set(SIZE_LIST.map((s) => s.category))];
/** Colour also has "Export" as a size (export chakkis are coloured to order). */
export const EXPORT_SIZE = "Export";
export const sizesFor = (category: string, d?: Department) => [
  ...SIZE_LIST.filter((s) => s.category === category)
    .map((s) => s.size)
    .sort((a, b) => Number(a) - Number(b)),
  ...(d === "colour" ? [EXPORT_SIZE] : []),
];

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Cost of one row: hours (4h 15m = 4.25) x hourly rate, rounded off to whole rupees (555.50 -> 556, 555.45 -> 555). */
export const rowCost = (hours: number, hourlyRate: number) => Math.round(r2(Math.max(0, hours) * Math.max(0, hourlyRate)));

/** At most this many assistants on one row of work. */
export const MAX_HELPERS = 5;

/** ₹ per piece: the whole cost / quantity, to the paisa (null when nothing was made). */
export const perPiece = (cost: number, quantity: number) => (quantity > 0 ? r2(cost / quantity) : null);

type FigRow = { quantity: number; hours: number; hourlyRate: number; helpers?: { hours: number; hourlyRate: number }[] };
/** Totals of one entry, as the form shows them and the server saves them. Assistants add their hours and cost, not quantity. */
export function workFigures(rows: FigRow[]) {
  const costs = rows.map((r) => rowCost(r.hours, r.hourlyRate));
  const helperCosts = rows.map((r) => (r.helpers ?? []).map((h) => rowCost(h.hours, h.hourlyRate)));
  const rowTotals = costs.map((c, i) => c + helperCosts[i]!.reduce((s, x) => s + x, 0));
  return {
    costs,
    helperCosts,
    rowTotals,
    totalQty: r2(rows.reduce((s, r) => s + r.quantity, 0)),
    totalHours: r2(rows.reduce((s, r) => s + r.hours + (r.helpers ?? []).reduce((t, h) => t + h.hours, 0), 0)),
    totalCost: rowTotals.reduce((s, c) => s + c, 0),
  };
}

/** Hours as typed: "4.25", "4:15" (4 h 15 min) or "4h 15m". null = not a time. */
export function parseHours(v: string): number | null {
  const t = v.trim().toLowerCase();
  if (!t) return null;
  // ":30" (minutes only, from the hours + minutes boxes) = 0 h 30 m
  const hm = /^(\d*)\s*(?::|h|hr|hrs)\s*(\d{1,2})?\s*(?:m|min|mins)?$/.exec(t);
  if (hm && (hm[1] || hm[2])) {
    const m = Number(hm[2] ?? 0);
    return m < 60 ? r2(Number(hm[1]) + m / 60) : null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
/** 4.25 -> "4h 15m", 3 -> "3h" */
export const hoursLabel = (h: number) => {
  const mins = Math.round(h * 60);
  return `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ""}`;
};

export const MAX_HOURS_A_DAY = 24;

/** What is wrong with the work part of a row (null = fine). Used by the server and the sheet import. */
export function workProblem(d: Department, r: { operation: string; spareItem?: string | null; chakkiPart?: string | null; category?: string | null; size?: string | null }, keepParts?: Set<string>): string | null {
  if (!OPERATIONS[d].includes(r.operation)) return `choose the ${OP_LABEL[d].toLowerCase()} from the ${DEPT_LABEL[d]} list`;
  if (d === "spares" && hasOption(r.operation)) {
    const opts = spareOptions(r.operation);
    const item = r.spareItem?.trim() ?? "";
    if (!item) return opts.length ? `choose the ${r.operation} option` : "type which spare part";
    if (opts.length && !opts.includes(item)) return `choose a ${r.operation} option from the list (${opts.slice(0, 4).join(", ")}${opts.length > 4 ? ", …" : ""})`;
  }
  if (hasChakki(d) && !chakkiPartsFor(d, keepParts?.has(r.chakkiPart ?? "") ? r.chakkiPart : null).includes(r.chakkiPart ?? "")) return "choose the Chakki part";
  if (tonsWork(d, r.operation)) {
    const t = parseTons(r.size);
    if (t !== null && (Number.isNaN(t) || t <= 0 || t > MAX_TONS)) return `tons must be a number from 0 to ${MAX_TONS}`;
  }
  if (!noSize(d, r.operation)) {
    if (!WORK_CATEGORIES.includes(r.category ?? "")) return `choose the category (${WORK_CATEGORIES.join(", ")})`;
    if (!sizesFor(r.category!, d).includes(r.size ?? "")) return r.size ? `${r.category} has no size ${r.size}` : "choose the size";
  }
  return null;
}
