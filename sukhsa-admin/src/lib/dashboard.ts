/**
 * The overview dashboard (CEO and Admin): its blocks, their sizes, and each person's saved layout.
 * Shared by the server (to check a saved layout) and the browser (Customize mode).
 */
export type BlockSize = "s" | "m" | "l";
export type BlockId =
  | "day"
  | "attention"
  | "kpi-gate"
  | "kpi-production"
  | "kpi-orders"
  | "kpi-payroll"
  | "hr-today"
  | "production-today"
  | "orders-next"
  | "orders-top"
  | "payroll-month"
  | "payroll-6m"
  | "payroll-trend";

export interface BlockInfo {
  id: BlockId;
  title: string;
  size: BlockSize;
  sizes: BlockSize[];
  /** Shows pay figures: never on the Supervisor's dashboard */
  pay?: true;
}

/** In the default order. */
export const BLOCKS: BlockInfo[] = [
  { id: "day", title: "Today in one line", size: "l", sizes: ["m", "l"] },
  { id: "attention", title: "Needs attention", size: "l", sizes: ["m", "l"] },
  { id: "kpi-gate", title: "Card · Inside now", size: "s", sizes: ["s", "m"] },
  { id: "kpi-production", title: "Card · Pieces done today", size: "s", sizes: ["s", "m"] },
  { id: "kpi-orders", title: "Card · Open orders", size: "s", sizes: ["s", "m"] },
  { id: "kpi-payroll", title: "Card · Payroll so far", size: "s", sizes: ["s", "m"], pay: true },
  { id: "hr-today", title: "HR Management · today", size: "m", sizes: ["m", "l"] },
  { id: "production-today", title: "Production · today", size: "m", sizes: ["m", "l"] },
  { id: "orders-next", title: "Orders · next deliveries", size: "m", sizes: ["m", "l"] },
  { id: "orders-top", title: "Orders · most ordered", size: "m", sizes: ["m", "l"] },
  { id: "payroll-month", title: "Payroll · this month", size: "m", sizes: ["m", "l"], pay: true },
  { id: "payroll-6m", title: "Payroll, last 6 months", size: "m", sizes: ["m", "l"], pay: true },
  { id: "payroll-trend", title: "Payroll trend", size: "l", sizes: ["m", "l"], pay: true },
];
export const BLOCK_IDS = BLOCKS.map((b) => b.id) as [BlockId, ...BlockId[]];
export const blockInfo = (id: BlockId) => BLOCKS.find((b) => b.id === id)!;

export const SIZE_LABEL: Record<BlockSize, string> = { s: "Small", m: "Half", l: "Full" };
/** On the 4-column grid (2 columns on tablets, 1 on phones). */
export const SIZE_CLASS: Record<BlockSize, string> = { s: "", m: "sm:col-span-2", l: "sm:col-span-2 xl:col-span-4" };

export interface LayoutItem {
  id: BlockId;
  size: BlockSize;
  hidden: boolean;
}

/** The blocks a person may have: everything for CEO and Admin; no pay blocks for the Supervisor. */
export const blocksFor = (pay: boolean) => BLOCKS.filter((b) => pay || !b.pay);
export const defaultLayout = (pay = true): LayoutItem[] => blocksFor(pay).map((b) => ({ id: b.id, size: b.size, hidden: false }));
export const DEFAULT_LAYOUT = defaultLayout(true);

/**
 * A saved layout made safe to show: unknown blocks dropped, a size the block can't take reset,
 * and blocks added to the app after it was saved put in at their default place.
 */
export function mergeLayout(saved: LayoutItem[] | null | undefined, pay = true): LayoutItem[] {
  const allowed = blocksFor(pay);
  if (!saved?.length) return defaultLayout(pay);
  const seen = new Set<BlockId>();
  const out: LayoutItem[] = [];
  for (const it of saved) {
    const info = allowed.find((b) => b.id === it.id);
    if (!info || seen.has(it.id)) continue;
    seen.add(it.id);
    out.push({ id: it.id, size: info.sizes.includes(it.size) ? it.size : info.size, hidden: !!it.hidden });
  }
  allowed.forEach((b, i) => {
    if (seen.has(b.id)) return;
    // After the block that comes before it by default, if that one is there
    const before = allowed.slice(0, i).reverse().find((x) => seen.has(x.id));
    const at = before ? out.findIndex((x) => x.id === before.id) + 1 : 0;
    out.splice(at, 0, { id: b.id, size: b.size, hidden: false });
    seen.add(b.id);
  });
  return out;
}

export const sameLayout = (a: LayoutItem[], b: LayoutItem[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i].id && x.size === b[i].size && x.hidden === b[i].hidden);
