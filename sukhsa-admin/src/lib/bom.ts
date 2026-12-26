/**
 * Bill of Materials (BOM) of the chakki: each BOM is a main part (Frame, Faba, Tapa, Hopper, Pulley…)
 * and its sub-BOM is the list of parts it is made of (Channel Leg, Angle, Rivet…), with size, qty and weight.
 *
 * Client-safe: the BOM sheet reader and small helpers (no database here).
 */

export type BomPartStatus = "active" | "old";
export const BOM_PART_STATUS: Record<BomPartStatus, { label: string; tone: "green" | "gray" }> = {
  active: { label: "Active", tone: "green" },
  old: { label: "Old", tone: "gray" },
};

export const BOM_LIMITS = { name: 120, size: 60, note: 300, parts: 200 } as const;

/** Spaces tidied: "TAPA  ANGLE " -> "TAPA ANGLE" */
export const tidyText = (s: string) => s.replace(/\s+/g, " ").trim();
/** Duplicate check for BOM names: case, spaces and punctuation don't count. */
export const bomKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
/** A part name that says it is the old version: "GARD OLD", "HOPPER SHEET OLD", "(old" */
export const looksOld = (name: string) => /\bold\b/i.test(name);

/** Weight for the table: "4.546" kg, at most 3 decimals */
export const kg = (n: number | null | undefined) => (n == null ? "—" : `${Number(n.toFixed(3))}`);

// ---------- reading the BOM sheet ----------

type Raw = unknown;

/** What one cell says, as text (Excel numbers, dates, rich text and formulas included). */
export function cellText(c: Raw): string {
  if (c == null) return "";
  if (c instanceof Date) {
    // Excel turns "1/4" into a date (1 April). Write it back the way it was typed: day/month.
    return `${c.getUTCDate()}/${c.getUTCMonth() + 1}`;
  }
  if (typeof c === "number") return String(c);
  if (typeof c === "string") return c;
  if (typeof c === "object") {
    const o = c as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((t) => t.text).join("");
    if (o.result !== undefined) return cellText(o.result);
    if (o.text !== undefined) return cellText(o.text);
  }
  return String(c);
}

/** A number from a cell: 3, "3", "2pc" -> 2, "O.970" (letter O) -> 0.97. null when empty or not a number. */
export function cellNumber(c: Raw): { value: number | null; bad: boolean } {
  if (typeof c === "number") return { value: Number.isFinite(c) ? c : null, bad: !Number.isFinite(c) };
  const s = cellText(c).trim();
  if (!s) return { value: null, bad: false };
  const m = s.replace(/^[oO](?=[.,]\d)/, "0").replace(",", ".").match(/^\d+(\.\d+)?|^\.\d+/);
  if (!m) return { value: null, bad: true };
  return { value: Number(m[0]), bad: false };
}

export interface ParsedPart {
  row: number;
  name: string;
  size: string | null;
  qty: number | null;
  weight: number | null;
  status: BomPartStatus;
  note: string | null;
  /** Inventory product code written in the sheet (our own Excel download has it) */
  productCode: string | null;
}
export interface ParsedBom {
  row: number;
  no: number | null;
  name: string;
  note: string | null;
  parts: ParsedPart[];
}
export interface BomSheet {
  sheet: string;
  boms: ParsedBom[];
  warnings: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const HEAD: Record<string, string[]> = {
  no: ["srno", "sno", "no", "sr", "srnumber", "bomno"],
  name: ["partsname", "partname", "part", "name", "parts", "bom", "bomname"],
  size: ["size"],
  qty: ["qtyperpiece", "qty", "quantity", "qtypermachine", "qtyperpc"],
  weight: ["weight", "weightkg", "wt", "weightinkg"],
  status: ["status"],
  note: ["comments", "comment", "note", "notes", "remarks"],
  product: ["inventorycode", "productcode", "inventoryproduct"],
};

function findHeader(rows: Raw[][]) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = (rows[i] ?? []).map((c) => norm(cellText(c)));
    const at = (k: keyof typeof HEAD) => cells.findIndex((c) => HEAD[k].includes(c));
    const name = at("name");
    const size = at("size");
    if (name >= 0 && size >= 0) return { index: i, cols: { no: at("no"), name, size, qty: at("qty"), weight: at("weight"), status: at("status"), note: at("note"), product: at("product") } };
  }
  return null;
}

/**
 * Read a BOM sheet: Sr.No. · Part's Name · Size · Qty per piece · Weight (· Status · Comments).
 *
 *  - A new Sr.No. starts a new BOM; rows with no Sr.No. belong to the BOM above them.
 *  - The BOM's first row is its heading (FRAME, TAPA (side cover), PULLY…) when it has no weight and no qty or no size;
 *    its size goes into the BOM's note ("1.25 m.m."). Otherwise the first row is itself a part, and names the BOM
 *    (FABA NEW, GLASS (Bottom cylinder), BIG DAB HANDLE…).
 *  - A part named "… OLD" is saved as Old (kept on record, not counted).
 */
export function parseBomRows(rows: Raw[][], sheet = "Sheet1"): BomSheet {
  const warnings: string[] = [];
  const head = findHeader(rows);
  if (!head) return { sheet, boms: [], warnings: [`"${sheet}": no header row with "Part's Name" and "Size"`] };
  const { cols } = head;
  const get = (r: Raw[], i: number) => (i >= 0 ? r[i] : null);

  type Line = ParsedPart & { no: number | null; hasSize: boolean; hasQty: boolean; hasWeight: boolean; sizeText: string | null };
  const groups: { no: number | null; lines: Line[] }[] = [];
  for (let i = head.index + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const rowNo = i + 1;
    const name = tidyText(cellText(get(r, cols.name)));
    const noCell = cellNumber(get(r, cols.no));
    const size = tidyText(cellText(get(r, cols.size)));
    const qty = cellNumber(get(r, cols.qty));
    const weight = cellNumber(get(r, cols.weight));
    const note = tidyText(cellText(get(r, cols.note)));
    const statusText = norm(cellText(get(r, cols.status)));
    const productCode = tidyText(cellText(get(r, cols.product))).toUpperCase() || null;
    if (!name) {
      if (size || qty.value != null || weight.value != null) warnings.push(`Row ${rowNo}: has values but no part name, skipped`);
      continue;
    }
    if (name.length > BOM_LIMITS.name) warnings.push(`Row ${rowNo}: "${name.slice(0, 30)}…" name cut to ${BOM_LIMITS.name} characters`);
    if (qty.bad) warnings.push(`Row ${rowNo} ${name}: qty "${cellText(get(r, cols.qty))}" is not a number, left empty`);
    if (weight.bad) warnings.push(`Row ${rowNo} ${name}: weight "${cellText(get(r, cols.weight))}" is not a number, left empty`);
    const status: BomPartStatus = statusText === "old" ? "old" : statusText === "active" ? "active" : looksOld(name) ? "old" : "active";
    const line: Line = {
      row: rowNo,
      no: noCell.value,
      name: name.slice(0, BOM_LIMITS.name),
      size: size ? size.slice(0, BOM_LIMITS.size) : null,
      sizeText: size || null,
      qty: qty.value,
      weight: weight.value,
      status,
      note: note ? note.slice(0, BOM_LIMITS.note) : null,
      productCode,
      hasSize: !!size,
      hasQty: qty.value != null,
      hasWeight: weight.value != null,
    };
    const last = groups[groups.length - 1];
    if (line.no != null && (!last || last.no !== line.no)) groups.push({ no: line.no, lines: [line] });
    else if (last) last.lines.push(line);
    else {
      warnings.push(`Row ${rowNo} ${name}: no Sr.No. above it, started a BOM`);
      groups.push({ no: null, lines: [line] });
    }
  }

  const boms: ParsedBom[] = groups.map((g) => {
    const [first, ...rest] = g.lines;
    const strip = ({ no: _n, hasSize: _s, hasQty: _q, hasWeight: _w, sizeText: _t, ...p }: Line): ParsedPart => p;
    const isHeading = g.lines.length > 1 && !first.hasWeight && (!first.hasQty || !first.hasSize);
    if (isHeading) {
      const note = [first.sizeText, first.note].filter(Boolean).join(" · ") || null;
      return { row: first.row, no: g.no, name: first.name, note, parts: rest.map(strip) };
    }
    return { row: first.row, no: g.no, name: first.name, note: null, parts: g.lines.map(strip) };
  });
  // Same BOM name twice in one sheet: the later one is renamed so both stay
  const seen = new Map<string, number>();
  for (const b of boms) {
    const k = bomKey(b.name);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) {
      warnings.push(`Row ${b.row}: BOM "${b.name}" appears again, saved as "${b.name} (${n})"`);
      b.name = `${b.name} (${n})`;
    }
    if (b.parts.length > BOM_LIMITS.parts) {
      warnings.push(`Row ${b.row} ${b.name}: more than ${BOM_LIMITS.parts} parts, the rest skipped`);
      b.parts = b.parts.slice(0, BOM_LIMITS.parts);
    }
  }
  return { sheet, boms, warnings };
}

/** Total weight of the parts that count (Active): sum of each row's weight as written. */
export const bomWeight = (parts: { weight: number | null; status: BomPartStatus }[]) =>
  Math.round(parts.reduce((s, p) => s + (p.status === "active" && p.weight != null ? p.weight : 0), 0) * 1000) / 1000;
