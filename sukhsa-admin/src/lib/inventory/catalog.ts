/**
 * Products & Inventory: the fixed lists and rules shared by the server and the browser.
 *
 * Every product has a TYPE (fixed list below) and a CATEGORY (managed on the Categories page, e.g. "Paint").
 *   The type decides how stock works: raw materials, semi-finished and finished goods keep a stock quantity;
 *   services and non-inventory items never do.
 *   The category is for grouping and reports. Each category has a default type for new products in it.
 */

export const PRODUCT_TYPES = ["raw_material", "semi_finished", "finished_good", "service", "non_inventory"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const TYPE_LABEL: Record<ProductType, string> = {
  raw_material: "Raw Material",
  semi_finished: "Semi-Finished",
  finished_good: "Finished Goods",
  service: "Service",
  non_inventory: "Non-Inventory",
};
/** Tab names on the product list (plural where it reads better). */
export const TYPE_TAB: Record<ProductType, string> = {
  raw_material: "Raw Material",
  semi_finished: "Semi-Finished Goods",
  finished_good: "Finished Goods",
  service: "Services",
  non_inventory: "Non-Inventory Items",
};
export const TYPE_TONE: Record<ProductType, "blue" | "amber" | "green" | "gray"> = {
  raw_material: "blue",
  semi_finished: "amber",
  finished_good: "green",
  service: "gray",
  non_inventory: "gray",
};

/** Types that keep a stock quantity. Services and non-inventory items never affect stock. */
export const STOCKED_TYPES: ProductType[] = ["raw_material", "semi_finished", "finished_good"];
export const isStocked = (t: ProductType) => STOCKED_TYPES.includes(t);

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
export const WHOLE_UOMS: Uom[] = ["PCS", "PRS", "UNITS", "NOS", "SET", "BOX", "ROLL"];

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
 * The default type for a category name from the product sheet ("Mapped Category").
 * Paint (powder coating) is a raw material used in production.
 */
export function typeForCategoryName(name: string): ProductType {
  const k = categoryKey(name);
  if (/SEMI/.test(k)) return "semi_finished";
  if (/FINISHED/.test(k)) return "finished_good";
  if (/SERVICE|NON[- ]?INVENTORY/.test(k)) return "non_inventory";
  return "raw_material";
}

/**
 * Within a "Services & Non-Inventory" category: names that are a service we provide (delivery, labour, repair,
 * installation) are services; payment lines (deposit, settle due, tips, others) are non-inventory items.
 */
export function typeForProduct(categoryType: ProductType, productName: string): ProductType {
  if (categoryType !== "non_inventory" && categoryType !== "service") return categoryType;
  return /DELIVERY|SERVICE|LABOU?R|REPAIR|INSTALL|FITTING|TRANSPORT|FREIGHT/i.test(productName) ? "service" : "non_inventory";
}

/** Stock movement kinds. Today: opening stock and manual adjustments; the rest are for Purchase / Production / Sales. */
export const MOVEMENT_KINDS = ["opening", "adjust_in", "adjust_out", "count", "purchase", "production_in", "production_out", "sale", "sale_return"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];
export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  opening: "Opening stock",
  adjust_in: "Added (adjustment)",
  adjust_out: "Removed (adjustment)",
  count: "Stock count",
  purchase: "Purchase",
  production_in: "Produced",
  production_out: "Used in production",
  sale: "Sale",
  sale_return: "Sales return",
};

/** Quantities: up to 3 decimals (kilograms), whole numbers for piece-like units. */
export const roundQty = (n: number) => Math.round(n * 1000) / 1000;
export function qtyProblem(qty: number, uom: Uom): string | null {
  if (!Number.isFinite(qty)) return "Enter a number";
  if (WHOLE_UOMS.includes(uom) && !Number.isInteger(qty)) return `${uom} is counted in whole numbers`;
  if (roundQty(qty) !== qty) return "Use at most 3 decimal places";
  return null;
}
export const fmtQty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
