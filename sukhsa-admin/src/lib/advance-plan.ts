/**
 * Advance repayment, worked out month by month (no database here, so it can run in tests and in the browser).
 *
 *   An employee takes an advance (e.g. ₹5,000) and asks for a fixed amount to be cut from each salary (e.g. ₹1,000).
 *   Each month: due += advance given that month; cut = the monthly cut (never more than what is due); due -= cut.
 *   Admin / Super Admin may choose a different cut for one month (0 skips it, more pays it off faster).
 *   A month whose payroll was sent for approval keeps the cut it was frozen with.
 *
 * Advances saved before monthly cuts existed have no monthlyCut: their whole amount is cut in their own month, as before.
 */

export interface AdvanceGiven {
  month: string;
  amount: number;
  monthlyCut?: number | null;
}

export interface AdvanceMonth {
  month: string;
  /** Advance given in this month */
  given: number;
  /** The usual cut per month in force this month (from the latest advance given) */
  planCut: number;
  /** Due this month before the cut (earlier due + advance given this month) */
  dueBefore: number;
  /** The cut the plan gives: the usual cut, never more than what is due */
  auto: number;
  /** Cut chosen by an admin for this month (null = the usual cut) */
  override: number | null;
  /** Cut frozen when the month's payroll was sent for approval (null = not frozen) */
  frozen: number | null;
  /** What payroll deducts this month */
  cut: number;
  /** Still due after this month's cut */
  dueAfter: number;
}

const next = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
};

/** Cut per month of one advance record (old records: the whole amount). */
export const cutOf = (g: AdvanceGiven) => (g.monthlyCut && g.monthlyCut > 0 ? g.monthlyCut : g.amount);

/**
 * One employee's advance months, from the first advance given up to `upTo` (inclusive).
 * Months with nothing given, nothing cut and nothing due are left out.
 */
export function advanceSchedule(given: AdvanceGiven[], overrides: Map<string, number>, frozen: Map<string, number>, upTo: string): AdvanceMonth[] {
  const byMonth = new Map<string, AdvanceGiven>();
  for (const g of given) if (g.amount > 0) byMonth.set(g.month, g);
  if (!byMonth.size) return [];
  const first = [...byMonth.keys()].sort()[0];
  const out: AdvanceMonth[] = [];
  let due = 0;
  let planCut = 0;
  for (let m = first; m <= upTo; m = next(m)) {
    const g = byMonth.get(m);
    if (g) {
      due += g.amount;
      planCut = cutOf(g);
    }
    const dueBefore = due;
    const auto = Math.min(planCut, dueBefore);
    const ov = overrides.has(m) ? Math.min(Math.max(0, overrides.get(m)!), dueBefore) : null;
    const fr = frozen.has(m) ? frozen.get(m)! : null;
    const cut = fr ?? ov ?? auto;
    due = Math.max(0, dueBefore - cut);
    if (g || cut > 0 || dueBefore > 0) out.push({ month: m, given: g?.amount ?? 0, planCut, dueBefore, auto, override: ov, frozen: fr, cut, dueAfter: due });
  }
  return out;
}
