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
 * Stock movements: IN adds to a product's stock (received, produced), OUT takes it away (dispatched, used).
 * Plain quantities; the product's UOM is only shown as a label. (Purchase / production / BOM entries can be
 * added later as their own documents that post IN / OUT movements.)
 */
export const MOVEMENT_KINDS = ["in", "out"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
export const MOVEMENT_LABEL: Record<MovementKind, string> = { in: "IN", out: "OUT" };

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
