import { shiftDate } from "@/lib/dates";
import { roundQty } from "./catalog";

/**
 * Procurement planning: can we fill an order now, and if not, when at the earliest?
 * Pure calculations with no database, so the product page uses them today, and orders, purchase orders and
 * dispatch planning can use the same rules later:
 *   purchase orders  -> pass their open quantities as `incoming`
 *   reserved stock   -> pass it as `reserved`
 *   an order with several products -> planDispatch()
 */
export interface SupplyInput {
  /** Pieces the customer wants */
  required: number;
  /** Usable stock now (never includes rejected goods) */
  stock: number;
  /** Stock already promised to other orders */
  reserved?: number;
  /** Average days to receive this product after ordering it (null = not set) */
  leadTimeDays: number | null;
  /** Already ordered and on its way */
  incoming?: { qty: number; date: string }[];
  /** YYYY-MM-DD */
  today: string;
}
export interface SupplyPlan {
  /** ready = in stock now · waiting = date known · unknown = short, and no lead time is set */
  status: "ready" | "waiting" | "unknown";
  available: number;
  shortage: number;
  /** Part of the shortage not covered by incoming stock: order this now */
  toOrder: number;
  /** When all the missing stock should be here (null when nothing is missing, or it can't be estimated) */
  arrival: string | null;
  /** Earliest realistic dispatch date (null = can't be estimated) */
  earliestDispatch: string | null;
}

export function planSupply({ required, stock, reserved = 0, leadTimeDays, incoming = [], today }: SupplyInput): SupplyPlan {
  const available = Math.max(0, roundQty(stock - reserved));
  const shortage = Math.max(0, roundQty(required - available));
  if (shortage === 0) return { status: "ready", available, shortage, toOrder: 0, arrival: null, earliestDispatch: today };
  let missing = shortage;
  let last = today;
  for (const i of [...incoming].sort((a, b) => a.date.localeCompare(b.date))) {
    if (missing <= 0) break;
    missing = roundQty(missing - i.qty);
    if (i.date > last) last = i.date; // a late delivery (date already past) can't arrive before today
  }
  const toOrder = Math.max(0, missing);
  if (toOrder > 0) {
    if (leadTimeDays === null) return { status: "unknown", available, shortage, toOrder, arrival: null, earliestDispatch: null };
    const arrives = shiftDate(today, leadTimeDays);
    if (arrives > last) last = arrives;
  }
  return { status: "waiting", available, shortage, toOrder, arrival: last, earliestDispatch: last };
}

/** A whole order goes out when its slowest product is ready (null = at least one can't be estimated). */
export function planDispatch(plans: SupplyPlan[]): string | null {
  if (plans.some((p) => p.earliestDispatch === null)) return null;
  return plans.map((p) => p.earliestDispatch!).sort().at(-1) ?? null;
}

/** Is a promised date safe, i.e. not before the stock is expected? */
export const canPromise = (plan: SupplyPlan, date: string) => plan.earliestDispatch !== null && date >= plan.earliestDispatch;

/** How much to order for a product below its minimum: fill up to the maximum (or to the minimum when no maximum is set). */
export const suggestedOrder = (p: { stockQty: number; minStock: number | null; maxStock: number | null }) =>
  Math.max(0, roundQty((p.maxStock ?? p.minStock ?? 0) - p.stockQty));
