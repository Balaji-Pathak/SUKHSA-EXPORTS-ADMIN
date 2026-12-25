/**
 * Leaves: the rules both the server and the forms use. Safe to import anywhere.
 *
 *   PL (Paid leave) 12 days and SL (Sick leave) 12 days per employee per calendar year (January to December).
 *   UL (Unpaid leave) has no limit. Unused days don't carry over to the next year.
 *   Sundays are never counted. A half day counts 0.5.
 *   When a request asks for more PL / SL than is left, the extra days become Unpaid (absent, not paid).
 */

export type LeaveType = "PL" | "SL" | "UL";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export const LEAVE_TYPES: Record<LeaveType, { label: string; short: string; perYear: number | null; tone: "green" | "blue" | "gray" }> = {
  PL: { label: "Paid leave", short: "PL", perYear: 12, tone: "green" },
  SL: { label: "Sick leave", short: "SL", perYear: 12, tone: "blue" },
  UL: { label: "Unpaid leave", short: "Unpaid", perYear: null, tone: "gray" },
};
export const LEAVE_TYPE_KEYS = Object.keys(LEAVE_TYPES) as LeaveType[];
/** The leave types with a yearly balance. */
export const BALANCE_TYPES = ["PL", "SL"] as const;
export type BalanceType = (typeof BALANCE_TYPES)[number];

export const LEAVE_STATUS: Record<LeaveStatus, { label: string; tone: "amber" | "green" | "red" | "gray" }> = {
  pending: { label: "Pending", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "red" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

/** The longest leave one request may cover (calendar days, from → to). */
export const MAX_LEAVE_SPAN = 62;

const isSunday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** Calendar days from → to, both included. */
export const spanDays = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** The working days (Sundays left out) from → to, and how many days that is (a half day = 0.5). */
export function leaveDays(from: string, to: string, halfDay = false): { dates: string[]; sundays: number; total: number } {
  const dates: string[] = [];
  let sundays = 0;
  if (!from || !to || to < from || spanDays(from, to) > MAX_LEAVE_SPAN) return { dates, sundays, total: 0 };
  for (let d = from; d <= to; d = nextDay(d)) {
    if (isSunday(d)) sundays++;
    else dates.push(d);
  }
  const total = halfDay && dates.length === 1 ? 0.5 : dates.length;
  return { dates, sundays, total };
}

/** Split a request into the days its balance covers and the extra days that become Unpaid. */
export function splitLeave(type: LeaveType, total: number, left: number): { paid: number; unpaid: number } {
  if (type === "UL") return { paid: 0, unpaid: total };
  const paid = Math.max(0, Math.min(total, left));
  return { paid, unpaid: round(total - paid) };
}

/** One type's balance for a year. used = approved, pending = waiting for approval; left counts both. */
export interface TypeBalance {
  allowed: number;
  used: number;
  pending: number;
  left: number;
}
export type LeaveBalance = Record<BalanceType, TypeBalance> & { unpaid: number; year: number };

export const round = (n: number) => Math.round(n * 2) / 2;
export const daysText = (n: number) => `${n % 1 ? n.toFixed(1) : n} day${n === 1 ? "" : "s"}`;

export function emptyBalance(year: number): LeaveBalance {
  const b = (t: BalanceType): TypeBalance => ({ allowed: LEAVE_TYPES[t].perYear ?? 0, used: 0, pending: 0, left: LEAVE_TYPES[t].perYear ?? 0 });
  return { PL: b("PL"), SL: b("SL"), unpaid: 0, year };
}

/** "22 Dec" or "22 – 24 Dec 2026" style range text. */
export function rangeText(from: string, to: string, withYear = true) {
  const f = new Date(`${from}T00:00:00Z`);
  const t = new Date(`${to}T00:00:00Z`);
  const o = (d: Date, y: boolean, m = true) => d.toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", ...(m ? { month: "short" } : {}), ...(y ? { year: "numeric" } : {}) });
  if (from === to) return o(f, withYear);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${o(f, !sameYear && withYear, !sameMonth)} – ${o(t, withYear)}`;
}
