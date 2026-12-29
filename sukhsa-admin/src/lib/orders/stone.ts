import { COMPANY } from "@/lib/company";

/**
 * Stone orders (Sarvottam). Each order line is one stone product from the inventory, picked as
 * Type (its category: Janta, BT, VT, Rajkot…) → Size (the number in its name) → Variant (Jaam / Runner, Red / Black…),
 * plus Quantity, Brand, Color, Packing, a special note and the delivery date. No models, no machine specs, no spares.
 * Sukhsa keeps its machine order form (orders/fields.ts); COMPANY.stoneOrders picks which one a deployment uses.
 */
export const STONE_ORDERS = !!COMPANY.stoneOrders;

/** Brand, Color and Packing choices: Settings page (lib/settings.ts AppLists), passed to the forms. */
export type StoneLists = { brands: string[]; colors: string[]; packing: string[] };
/** A list with a saved value added at the end when it has since been taken off the list (editing keeps it). */
export const withSaved = (list: string[], ...saved: (string | null | undefined)[]) => [...list, ...[...new Set(saved)].filter((v): v is string => !!v && !list.includes(v))];

/** Inventory categories that are not stones (never offered in orders). Compared without case. */
export const NOT_STONE_CATEGORIES = ["semi-finished", "raw material"];

/** One stone product as the order form offers it. */
export interface StoneOption {
  id: string;
  /** The product's name, e.g. "30 BT Jaam, Red" */
  name: string;
  /** Its category, e.g. "BT" */
  type: string;
  /** The number at the start of its name, e.g. "30" ("" when it has none) */
  size: string;
  /** The rest, e.g. "Jaam, Red"; the whole name when it doesn't follow that pattern (e.g. "18 inch Desi Pat") */
  variant: string;
  /** A pair (Jaam + Runner of one color): the two products' ids, Jaam first. Its own id is "<fix id>+<runner id>". */
  pair?: [string, string];
  /** Weight of one piece in kg, from the product (a pair: Jaam + Runner added up). Missing / null = no weight saved. */
  weight?: number | null;
}

/** The colors that are also offered as a pair (one Jaam + one Runner stone for each piece ordered), with any size or kind after them. */
export const PAIR_COLORS = ["Red", "Black"];
export const pairId = (fixId: string, runnerId: string) => `${fixId}+${runnerId}`;

/**
 * Pair options for every type + size that has both the Jaam and the Runner stone of the same color, e.g. "30 BT Jaam + Runner Stone, Red"
 * or "18 Marshal Jaam + Runner Stone, Red 5x4" (the Runner must have exactly the same text after "Stone, ").
 * Ordering 20 of a pair means 20 Jaam + 20 Runner stones (when stock is taken out on delivery, both go down by 20).
 * (Jaam was called "Fix Stone" before; old names are still understood.)
 */
export function pairOptions(singles: StoneOption[]): StoneOption[] {
  const out: StoneOption[] = [];
  for (const fix of singles) {
    // Red / Black, also with a size or kind after it: "Red 5x4", "Red Dhaal", "Black Tigri".
    const color = fix.variant.match(/^Jaam, (.+)$/)?.[1];
    if (!color || !PAIR_COLORS.some((c) => color === c || color.startsWith(`${c} `))) continue;
    const runner = singles.find((s) => s.type === fix.type && s.size === fix.size && s.variant === `Runner Stone, ${color}`);
    if (!runner) continue;
    out.push({ id: pairId(fix.id, runner.id), name: pairName(fix.name), type: fix.type, size: fix.size, variant: `Jaam + Runner Stone, ${color}`, pair: [fix.id, runner.id], weight: pairWeight(fix.weight, runner.weight) });
  }
  return out;
}

/** A pair's weight: Jaam + Runner, only when both have a weight (kg, to 3 decimals). */
export const pairWeight = (a?: number | null, b?: number | null) => (a && b && a > 0 && b > 0 ? kg(a + b) : null);
/** Kilograms to 3 decimals */
export const kg = (n: number) => Math.round(n * 1000) / 1000;
/** A line's total weight: weight of one piece × quantity (null when there is no weight). */
export const lineWeight = (each: number | null | undefined, qty: number) => (each && each > 0 ? kg(each * qty) : null);
/** "28.4 kg" / "1,250.5 kg" */
export const fmtKg = (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })} kg`;

/** The Jaam (fixed) stone in a product name: "Jaam", or the old "Fix Stone". */
const JAAM = /\b(?:jaam|fix\s+stone)\b/i;
/** "30 BT Jaam, Red" → "30 BT Jaam + Runner Stone, Red" (the pair's name). */
export const pairName = (jaamName: string) => jaamName.replace(JAAM, "Jaam + Runner Stone");

/** "30 BT Jaam, Red" → size "30", variant "Jaam, Red". "30 BT Runner Stone, Red" → variant "Runner Stone, Red". */
export function stoneParts(name: string): { size: string; variant: string } {
  const size = name.match(/^\s*(\d+)/)?.[1] ?? "";
  const v = name.match(/\b(jaam|fix\s+stone|runner\s+stone)\s*,\s*(.+)$/i);
  const variant = v ? `${/^runner/i.test(v[1]!) ? "Runner Stone" : "Jaam"}, ${v[2]!.trim()}` : name.trim();
  return { size, variant };
}

/** The size as stored on an order line and shown in lists: "30 BT" (or just the type when there is no number). */
export const stoneSizeLabel = (o: Pick<StoneOption, "size" | "type">) => [o.size, o.type].filter(Boolean).join(" ");
