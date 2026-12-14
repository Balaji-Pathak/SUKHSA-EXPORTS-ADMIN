/**
 * Products & Inventory: the fixed lists and rules shared by the server and the browser.
 *
 * Every product belongs to one CATEGORY (managed on the Categories page: Raw Material, Paint, Finished Goods …).
 * The category decides whether its products keep stock ("Keeps stock" on the category): goods do; services and
 * other non-inventory lines (delivery fee, deposit …) never do.
 */

/** Units of measurement. Whole-number units can't take fractions in stock quantities. */
export const UOMS = ["PCS", "KGS", "PRS", "UNITS", "NOS", "SET", "MTR", "LTR", "BOX", "ROLL"] as const;
export type Uom = (typeof UOMS)[number];
export const UOM_LABEL: Record<Uom, string> = {
  PCS: "PCS · pieces",
  KGS: "KGS · kilograms",
  PRS: "PRS · pairs",
  UNITS: "UNITS · units",
  NOS: "NOS · numbers",
  SET: "SET · sets",
  MTR: "MTR · metres",
  LTR: "LTR · litres",
  BOX: "BOX · boxes",
  ROLL: "ROLL · rolls",
};

/** "Units", "kg", "Pcs.", "pairs" -> a listed unit, or null. */
export function parseUom(raw: string): Uom | null {
  const s = raw.toUpperCase().replace(/[^A-Z]/g, "");
  const map: Record<string, Uom> = {
    PCS: "PCS", PC: "PCS", PIECE: "PCS", PIECES: "PCS",
    KGS: "KGS", KG: "KGS", KILO: "KGS", KILOGRAM: "KGS", KILOGRAMS: "KGS",
    PRS: "PRS", PR: "PRS", PAIR: "PRS", PAIRS: "PRS",
    UNITS: "UNITS", UNIT: "UNITS",
    NOS: "NOS", NO: "NOS",
    SET: "SET", SETS: "SET",
    MTR: "MTR", MTRS: "MTR", METER: "MTR", METRE: "MTR", METERS: "MTR", METRES: "MTR",
    LTR: "LTR", LTRS: "LTR", LITRE: "LTR", LITER: "LTR", LITRES: "LTR", LITERS: "LTR",
    BOX: "BOX", BOXES: "BOX",
    ROLL: "ROLL", ROLLS: "ROLL",
  };
  return map[s] ?? null;
}

/** Product / category name as saved: trimmed, single spaces. */
export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The duplicate check key. Ignores case and spaces, and treats "*" and "×" as "x":
 * "ANGLE 32*14G", "Angle 32x14G" and "angle 32 x 14g" are the same product.
 */
export const productKey = (name: string) => name.toUpperCase().replace(/[×*]/g, "X").replace(/\s+/g, "");
export const categoryKey = (name: string) => cleanName(name).toUpperCase();

/**
 * Whether a category from the product sheet ("Mapped Category") keeps stock.
 * "Services & Non-Inventory" (delivery fee, deposit, settle due …) doesn't; every goods category does.
 */
export function stockForCategoryName(name: string): boolean {
  return !/SERVICE|NON[- ]?INVENTORY|NON[- ]?STOCK/.test(categoryKey(name));
}

/**
 * Stock movements: IN adds to a product's stock (received, produced), OUT takes it away (dispatched, used),
 * REJECTED records bad goods (see stockEffect).
 * Plain quantities; the product's UOM is only shown as a label. (Purchase / production / BOM entries can be
 * added later as their own documents that post IN / OUT movements.)
 */
export const MOVEMENT_KINDS = ["in", "out", "rejected"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
/** Where the defect came from: "in" = from the supplier (bad on arrival), "out" = in the factory (bad pieces from our stock). Stored as in / out. */
export type StockDirection = "in" | "out";
export const MOVEMENT_LABEL: Record<MovementKind, string> = { in: "IN", out: "OUT", rejected: "Rejected" };
/** The two kinds of rejection, in plain words. */
export const REJECTED_WHEN: Record<StockDirection, string> = { in: "Defect from the Supplier", out: "In Factory" };
export const movementLabel = (m: { kind: MovementKind; direction?: StockDirection | null }) => (m.kind === "rejected" && m.direction ? `Rejected · ${REJECTED_WHEN[m.direction]}` : MOVEMENT_LABEL[m.kind]);

/**
 * What one entry does to the available (usable) stock. The whole system uses only this rule:
 *   IN            + qty
 *   OUT           − qty
 *   Rejected · Defect from the Supplier  0      bad on arrival: never became usable stock
 *   Rejected · In Factory                − qty  bad pieces found in our stock: taken off the usable stock
 * So a rejection can never increase the available stock.
 */
export function stockEffect(m: { kind: MovementKind; direction?: StockDirection | null; qty: number }): number {
  if (m.kind === "in") return m.qty;
  if (m.kind === "out") return -m.qty;
  return m.direction === "out" ? -m.qty : 0;
}


/** Rejection reasons to choose from; "Other" asks what was wrong. */
export const REJECT_REASONS = ["Damaged", "Defective / poor quality", "Wrong size or specification", "Wrong item", "Rusted / expired", "Other"] as const;

/** A product with no IN / OUT for this many days is "not moving". */
export const IDLE_DAYS = 60;

// ---------- stock levels (set per product; all optional) ----------

export interface StockLevels {
  /** Stock we want to have at least */
  minStock: number | null;
  /** Stock we want to have at most */
  maxStock: number | null;
  /** Below this the product needs attention now */
  criticalStock: number | null;
  /** Average days from placing a purchase order to receiving it */
  leadTimeDays: number | null;
}
export const LEVEL_KEYS = ["minStock", "maxStock", "criticalStock", "leadTimeDays"] as const;
export const NO_LEVELS: StockLevels = { minStock: null, maxStock: null, criticalStock: null, leadTimeDays: null };

/** Levels must make sense together: critical ≤ minimum ≤ maximum. null = fine. */
export function levelsProblem({ minStock, maxStock, criticalStock }: Pick<StockLevels, "minStock" | "maxStock" | "criticalStock">): string | null {
  if (criticalStock !== null && minStock !== null && criticalStock > minStock) return "Critical stock level can't be more than the minimum stock level";
  if (minStock !== null && maxStock !== null && minStock > maxStock) return "Minimum stock level can't be more than the maximum stock level";
  if (criticalStock !== null && maxStock !== null && criticalStock > maxStock) return "Critical stock level can't be more than the maximum stock level";
  return null;
}

export type StockStatus = "critical" | "out" | "low" | "over" | "ok" | "unset";
export const STOCK_STATUS_LABEL: Record<StockStatus, string> = { critical: "Critical", out: "Out of stock", low: "Below minimum", over: "Above maximum", ok: "Healthy", unset: "Levels not set" };

/** The one most important thing to say about a product's stock. (Database filters with the same rules: stock-filters.ts.) */
export function stockStatus(p: { stockQty: number } & Pick<StockLevels, "minStock" | "maxStock" | "criticalStock">): StockStatus {
  if (p.criticalStock !== null && p.stockQty < p.criticalStock) return "critical";
  if (p.stockQty <= 0) return "out";
  if (p.minStock !== null && p.stockQty < p.minStock) return "low";
  if (p.maxStock !== null && p.stockQty > p.maxStock) return "over";
  return p.minStock === null && p.maxStock === null && p.criticalStock === null ? "unset" : "ok";
}

/** Quantities: up to 3 decimals. */
export const roundQty = (n: number) => Math.round(n * 1000) / 1000;
export function qtyProblem(qty: number): string | null {
  if (!Number.isFinite(qty)) return "Enter a number";
  if (qty <= 0) return "Enter a quantity above 0";
  if (roundQty(qty) !== qty) return "Use at most 3 decimal places";
  return null;
}
export const fmtQty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
/** The message for an OUT bigger than the stock (the same words in the form and from the server). */
export const INSUFFICIENT = "Insufficient stock. Requested quantity exceeds available stock.";
