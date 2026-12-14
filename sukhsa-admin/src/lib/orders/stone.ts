import { COMPANY } from "@/lib/company";

/**
 * Stone orders (Sarvottam). Each order line is one stone product from the inventory, picked as
 * Type (its category: Janta, BT, VT, Rajkot…) → Size (the number in its name) → Variant (Fix / Runner, Red / Black…),
 * plus Quantity, Brand, Color, Packing, a special note and the delivery date. No models, no machine specs, no spares.
 * Sukhsa keeps its machine order form (orders/fields.ts); COMPANY.stoneOrders picks which one a deployment uses.
 */
export const STONE_ORDERS = !!COMPANY.stoneOrders;

export const STONE_BRANDS = ["Grind Max", "Sarvottam", "Rupak", "Sukhsa", "Rasika", "Suhani"];
export const STONE_COLORS = ["Blue", "White", "Grey", "Dark Blue", "Half"];
export const STONE_PACKING = ["Loose", "Carton", "Top Cover"];

/** Inventory categories that are not stones (never offered in orders). Compared without case. */
export const NOT_STONE_CATEGORIES = ["semi-finished", "raw material"];

/** One stone product as the order form offers it. */
export interface StoneOption {
  id: string;
  /** The product's name, e.g. "30 BT Fix Stone, Red" */
  name: string;
  /** Its category, e.g. "BT" */
  type: string;
  /** The number at the start of its name, e.g. "30" ("" when it has none) */
  size: string;
  /** The rest, e.g. "Fix Stone, Red"; the whole name when it doesn't follow that pattern (e.g. "18 inch Desi Pat") */
  variant: string;
}

/** "30 BT Fix Stone, Red" → size "30", variant "Fix Stone, Red". */
export function stoneParts(name: string): { size: string; variant: string } {
  const size = name.match(/^\s*(\d+)/)?.[1] ?? "";
  const v = name.match(/\b(fix|runner)\s+stone\s*,\s*(.+)$/i);
  const variant = v ? `${v[1][0]!.toUpperCase()}${v[1].slice(1).toLowerCase()} Stone, ${v[2]!.trim()}` : name.trim();
  return { size, variant };
}

/** The size as stored on an order line and shown in lists: "30 BT" (or just the type when there is no number). */
export const stoneSizeLabel = (o: Pick<StoneOption, "size" | "type">) => [o.size, o.type].filter(Boolean).join(" ");
