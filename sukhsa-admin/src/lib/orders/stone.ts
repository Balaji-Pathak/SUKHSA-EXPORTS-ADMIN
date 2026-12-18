import { COMPANY } from "@/lib/company";

/**
 * Stone orders (Sarvottam). Each order line is one stone product from the inventory, picked as
 * Type (its category: Janta, BT, VT, Rajkot…) → Size (the number in its name) → Variant (Fix / Runner, Red / Black…),
 * plus Quantity, Brand, Color, Packing, a special note and the delivery date. No models, no machine specs, no spares.
 * Sukhsa keeps its machine order form (orders/fields.ts); COMPANY.stoneOrders picks which one a deployment uses.
 */
export const STONE_ORDERS = !!COMPANY.stoneOrders;

export const STONE_BRANDS = ["Grind Max", "Sarvottam", "Rupak", "Sukhsa", "Rasika", "Suhani"];
export const STONE_COLORS = ["Blue", "White", "Grey", "Dark Blue", "Half", "Satin Blue", "Olive Blue", "Oxford Blue", "Mint Green", "Phirozi", "Yellow"];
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
  /** A pair (Fix + Runner of one color): the two products' ids, Fix first. Its own id is "<fix id>+<runner id>". */
  pair?: [string, string];
}

/** The colors that are also offered as a pair (one Fix + one Runner stone for each piece ordered), with any size or kind after them. */
export const PAIR_COLORS = ["Red", "Black"];
export const pairId = (fixId: string, runnerId: string) => `${fixId}+${runnerId}`;

/**
 * Pair options for every type + size that has both the Fix and the Runner stone of the same color, e.g. "30 BT Fix + Runner Stone, Red"
 * or "18 Marshal Fix + Runner Stone, Red 5x4" (the Runner must have exactly the same text after "Stone, ").
 * Ordering 20 of a pair means 20 Fix + 20 Runner stones (when stock is taken out on delivery, both go down by 20).
 */
export function pairOptions(singles: StoneOption[]): StoneOption[] {
  const out: StoneOption[] = [];
  for (const fix of singles) {
    // Red / Black, also with a size or kind after it: "Red 5x4", "Red Dhaal", "Black Tigri".
    const color = fix.variant.match(/^Fix Stone, (.+)$/)?.[1];
    if (!color || !PAIR_COLORS.some((c) => color === c || color.startsWith(`${c} `))) continue;
    const runner = singles.find((s) => s.type === fix.type && s.size === fix.size && s.variant === `Runner Stone, ${color}`);
    if (!runner) continue;
    out.push({ id: pairId(fix.id, runner.id), name: fix.name.replace(/fix\s+stone/i, "Fix + Runner Stone"), type: fix.type, size: fix.size, variant: `Fix + Runner Stone, ${color}`, pair: [fix.id, runner.id] });
  }
  return out;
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
