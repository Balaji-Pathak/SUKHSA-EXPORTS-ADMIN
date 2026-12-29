/**
 * Sukhsa Exports payroll rules (Business Logic Specification §1–3). Pure functions, no
 * database access, so the same code runs in API routes, the Gate Desk, scripts and tests.
 *
 * Daily (on every date, In and Out are first moved to the half-hour slots, see adjustInMinutes / adjustOutMinutes)
 *   span    = out - in   (if out < in the shift crossed midnight: out += 24 h)
 *   gross   = span - round(pausedSeconds / 60)
 *   break   = min(breakMinutes, gross) only if gross >= 4.5 h (270 min), else 0
 *   net     = gross - break
 *   Mon–Sat : net >= 8 h -> P = 1, OT = net - 8 h, H = OT,  status "completed"
 *             net <  8 h -> P = 0, OT = 0,          H = net, status "short_shift"
 *   Sunday  : P = 0, OT = net, H = net, status "completed" (or "short_shift" if net = 0)
 *
 * Monthly
 *   Working Hours      = sum of net
 *   Normal Hours (H)   = max(0, sum of H - Theka)
 *   Theka deducted     = min(Theka, sum of H)   (only from H; the 8 h of a Present day is never cut)
 *   Payable minutes    = Working - Theka deducted   (= 8 h x P + Normal Hours)
 *   Hourly Pay         = Payable hours x hourly rate
 *   Contract Pay       = sum of the month's Theka entries (pieces x per-piece rate)
 *   Net Payable        = Hourly Pay + Contract Pay
 */

export const BREAK_THRESHOLD_MINUTES = 270; // 4.5 hours
export const DEFAULT_BREAK_MINUTES = 30;
export const FULL_DAY_MINUTES = 480; // 8 hours
/** Most overtime (OT field) one day can have. */
export const MAX_OT_MINUTES = 16 * 60;

// ---------- In / Out timing adjustment ----------
// General timings are every exact hour and half hour (7:00, 7:30, 8:00 ...).
export const SLOT_MINUTES = 30;
/** In up to 10 min after a slot counts as that slot; later moves to the next slot:
 *  9:05 / 9:10 -> 9:00, 9:11 / 9:15 -> 9:30, 8:45 -> 9:00, 9:40 -> 9:30. */
export const IN_GRACE_MINUTES = 10;

/** In time in minutes since midnight after the grace (can be 1440 when 23:41+ rounds up to midnight). */
export const adjustInMinutes = (min: number) => {
  const past = min % SLOT_MINUTES;
  return past <= IN_GRACE_MINUTES ? min - past : min - past + SLOT_MINUTES;
};
/** Out time always counts back to the slot it is in: 5:30 to 5:59 -> 5:30, 6:00 -> 6:00. */
export const adjustOutMinutes = (min: number) => min - (min % SLOT_MINUTES);

/** Minutes since midnight -> "HH:MM". */
export const minutesToTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** The In time payroll uses ("HH:MM"). */
export const adjustInTime = (t: string) => minutesToTime(adjustInMinutes(parseTime(t)));
/** The Out time payroll uses ("HH:MM"). */
export const adjustOutTime = (t: string) => minutesToTime(adjustOutMinutes(parseTime(t)));

export interface DayInput {
  /** "YYYY-MM-DD" (the day the shift started) */
  date: string;
  /** "HH:MM" 24-hour */
  inTime: string;
  /** "HH:MM" 24-hour; earlier than inTime means the shift ended after midnight */
  outTime: string;
  /** Total paused (Away) time in seconds. */
  pausedSeconds?: number;
  /** Break length for this employee. Defaults to 30. */
  breakMinutes?: number;
  /**
   * Overtime (OT) typed as hours + minutes, apart from In / Out (Settings: Overtime field). Paid at the hourly rate and
   * counted in H, but never toward a Present day (8 h) or a PF / ESI day: e.g. 7 h + 1 h OT = not Present, 8 h paid.
   */
  otMinutes?: number;
}

export interface DayResult {
  date: string;
  isSunday: boolean;
  isOvernight: boolean;
  pausedMinutes: number;
  grossMinutes: number;
  breakMinutes: number;
  netMinutes: number;
  presentDays: 0 | 1;
  overtimeMinutes: number;
  /** Minutes counted as Normal Hours (H). */
  hMinutes: number;
  status: "completed" | "short_shift";
  /** In / Out times the hours were worked out from (after the grace adjustment). Missing on days saved before it. */
  inUsed?: string;
  outUsed?: string;
  /** OT typed apart from In / Out (already inside netMinutes, overtimeMinutes and hMinutes). Missing = none. */
  otMinutes?: number;
}

export interface MonthResult {
  month: string;
  days: number;
  presentDays: number;
  /** "Working Hours": all net minutes in the month. */
  workingMinutes: number;
  overtimeMinutes: number;
  totalHMinutes: number;
  thekaMinutes: number;
  /** "Normal Hours (H)": H minutes left after Theka. */
  normalHMinutes: number;
  netPayableMinutes: number;
  netPayableHours: number;
  hourlyRate: number;
  grossPayable: number;
  thekaDeductionAmount: number;
  /** (Working - Theka taken from H) hours x rate: the hourly-paid part */
  hourlyPayable: number;
  /** Theka (contract) pay: pieces x per-piece rate */
  contractPay: number;
  /** Net Payable = hourlyPayable + contractPay */
  payableAmount: number;
}

export class PayrollInputError extends Error {}

/** "HH:MM" -> minutes since midnight. */
export function parseTime(t: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) throw new PayrollInputError(`Invalid time "${t}", expected HH:MM`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new PayrollInputError(`Invalid time "${t}"`);
  return h * 60 + min;
}

/** Sunday check from the calendar date itself, independent of server timezone. */
export function isSundayDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new PayrollInputError(`Invalid date "${date}", expected YYYY-MM-DD`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay() === 0;
}

export function calculateDay(input: DayInput): DayResult {
  const rawIn = parseTime(input.inTime);
  const rawOut = parseTime(input.outTime);
  // Overnight is decided on the clocked times, so rounding can never turn a same-day shift into a 24 h one.
  const isOvernight = rawOut < rawIn;
  const inMin = adjustInMinutes(rawIn);
  const outMin = adjustOutMinutes(rawOut) + (isOvernight ? 1440 : 0);
  const inUsed = minutesToTime(inMin);
  const outUsed = minutesToTime(outMin);

  const spanMinutes = Math.max(0, outMin - inMin);
  const pausedMinutes = Math.round((input.pausedSeconds ?? 0) / 60);
  const grossMinutes = Math.max(0, spanMinutes - pausedMinutes);
  const breakMinutes = grossMinutes >= BREAK_THRESHOLD_MINUTES ? Math.min(input.breakMinutes ?? DEFAULT_BREAK_MINUTES, grossMinutes) : 0;
  const netMinutes = Math.max(0, grossMinutes - breakMinutes);
  const isSunday = isSundayDate(input.date);

  let presentDays: 0 | 1 = 0;
  let overtimeMinutes = 0;
  let hMinutes = netMinutes;
  let status: DayResult["status"];
  if (isSunday) {
    overtimeMinutes = netMinutes;
    status = netMinutes > 0 ? "completed" : "short_shift";
  } else if (netMinutes >= FULL_DAY_MINUTES) {
    presentDays = 1;
    overtimeMinutes = netMinutes - FULL_DAY_MINUTES;
    hMinutes = overtimeMinutes;
    status = "completed";
  } else {
    status = "short_shift";
  }
  // OT typed apart from In / Out: paid and in H, but it never makes the day Present (decided above on In / Out only).
  const ot = Math.max(0, Math.round(input.otMinutes ?? 0));
  if (ot > MAX_OT_MINUTES) throw new PayrollInputError(`${input.date}: overtime can be at most ${MAX_OT_MINUTES / 60} hours`);
  const extra = ot ? { otMinutes: ot } : {};
  return { date: input.date, isSunday, isOvernight, pausedMinutes, grossMinutes, breakMinutes, netMinutes: netMinutes + ot, presentDays, overtimeMinutes: overtimeMinutes + ot, hMinutes: hMinutes + ot, status, inUsed, outUsed, ...extra };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function calculateMonth(
  month: string,
  days: (Pick<DayResult, "presentDays" | "hMinutes" | "netMinutes"> & { overtimeMinutes?: number })[],
  thekaMinutes: number,
  hourlyRate: number,
  /** Contract pay for the month (Theka entries: pieces x rate). 0 when there is none. */
  contractPay = 0,
): MonthResult {
  const workingMinutes = days.reduce((s, d) => s + d.netMinutes, 0);
  const totalHMinutes = days.reduce((s, d) => s + d.hMinutes, 0);
  const overtimeMinutes = days.reduce((s, d) => s + (d.overtimeMinutes ?? 0), 0);
  const presentDays = days.reduce((s, d) => s + d.presentDays, 0);
  // Theka comes off H (overtime + short-day + Sunday hours) only, never off a Present day's 8 hours.
  const thekaDeductedMinutes = Math.min(thekaMinutes, totalHMinutes);
  const normalHMinutes = totalHMinutes - thekaDeductedMinutes;
  const netPayableMinutes = Math.max(0, workingMinutes - thekaDeductedMinutes);
  // From exact minutes, so rounding the hours never shifts the rupee value.
  const hourlyPayable = round2((netPayableMinutes / 60) * hourlyRate);
  return {
    month,
    days: days.length,
    presentDays,
    workingMinutes,
    overtimeMinutes,
    totalHMinutes,
    thekaMinutes,
    normalHMinutes,
    netPayableMinutes,
    netPayableHours: round2(netPayableMinutes / 60),
    hourlyRate,
    grossPayable: round2((workingMinutes / 60) * hourlyRate),
    thekaDeductionAmount: round2((thekaDeductedMinutes / 60) * hourlyRate),
    hourlyPayable,
    contractPay: round2(contractPay),
    payableAmount: round2(hourlyPayable + contractPay),
  };
}

/** A day's minutes paid by the hour: worked minus that day's Theka, taken from the day's H only. */
export const dayPaidMinutes = (netMinutes: number, hMinutes: number, thekaMinutes: number) => Math.max(0, netMinutes - Math.min(thekaMinutes, hMinutes));

/** One day's hourly pay: the minutes paid by the hour (see dayPaidMinutes) x rate. */
export const dayPayable = (netMinutes: number, hourlyRate: number) => round2(round2(netMinutes / 60) * hourlyRate);

export const minutesToHours = (m: number) => round2(m / 60);

// ---------- PF & ESI (permanent employees) ----------

export const ESI_RATE = 0.0075; // 0.75 %
export const PF_RATE = 0.12; // 12 %
/**
 * A Mon-Sat day counts for PF / ESI only when the employee actually worked at least 4 hours: net minutes, i.e.
 * after paused (Away) time and the break are taken off. Clock times don't matter, only the hours worked:
 *   9:00-12:30 = 3.5 h                       -> not counted
 *   9:00-13:00 = 4 h (no break under 4.5 h)  -> counted
 *   9:00-13:30 = 4.5 h - 30 min break = 4 h  -> counted
 */
export const PF_ESI_MIN_NET_MINUTES = 240; // 4 hours

/** The 4-hour rule starts with this month. Every month before it keeps the older 5.5-hour rule. */
export const PF_ESI_4H_FROM = "2026-12";
export const PF_ESI_OLD_MIN_NET_MINUTES = 330; // 5.5 hours

/** Minimum net minutes a day needs to count for PF / ESI in a month ("YYYY-MM"). */
export const pfEsiMinFor = (month: string) => (month >= PF_ESI_4H_FROM ? PF_ESI_MIN_NET_MINUTES : PF_ESI_OLD_MIN_NET_MINUTES);

/** Days in the month without Sundays (Nov 2026: 30 - 5 = 25). Holidays are not removed. */
export function daysExcludingSundays(month: string): number {
  const [y, m] = month.split("-").map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= total; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 0) n++;
  return n;
}

export interface Statutory {
  basicPay: number;
  /** Days worked: Mon-Sat days with at least pfEsiMinFor(month) of net work (Sundays are not counted). */
  payDays: number;
  daysInMonth: number;
  /** Basic x P / days in month: the wage PF and ESI are calculated on. */
  amount: number;
  esi: number;
  pf: number;
  /** amount - PF - ESI (as on the statutory statement). */
  netAmount: number;
}

/**
 * Days that count for PF / ESI: completed Mon-Sat shifts with at least `minNetMinutes` of net work (see pfEsiMinFor).
 * minNetMinutes = 0 is the older rule (every completed Mon-Sat shift, any length), still used for months that were
 * submitted before the 5.5-hour rule, so their PF / ESI never change by themselves.
 */
export const countPayDays = (days: { isSunday?: boolean; netMinutes: number; otMinutes?: number }[], minNetMinutes: number) =>
  // OT typed apart from In / Out never counts toward the minimum
  days.filter((d) => !d.isSunday && d.netMinutes - (d.otMinutes ?? 0) >= minNetMinutes).length;

/**
 * Statutory statement for one employee and month. Each value is rounded to the nearest rupee, like the
 * company statement: Amount = round(basic x days worked / days), ESI = round(Amount x 0.75%), PF = round(Amount x 12%).
 * Basic pay 0 -> everything 0. A switch turned off (Settings page) makes that deduction 0; the Amount stays.
 */
export function calculateStatutory(month: string, payDays: number, basicPay: number, on: { pf: boolean; esi: boolean } = { pf: true, esi: true }): Statutory {
  const daysInMonth = daysExcludingSundays(month);
  const amount = basicPay > 0 ? Math.round((basicPay * payDays) / daysInMonth) : 0;
  const esi = on.esi ? Math.round(amount * ESI_RATE) : 0;
  const pf = on.pf ? Math.round(amount * PF_RATE) : 0;
  return { basicPay, payDays, daysInMonth, amount, esi, pf, netAmount: amount - esi - pf };
}

/**
 * Pay for one PL / holiday day of a permanent employee (Sarvottam): one day of minimum wages, rounded off to
 * whole rupees. Day = basic pay ÷ days in the month without Sundays (Dec 2026: ₹12,000 ÷ 27 = ₹444).
 */
export function plDayRate(month: string, basicPay: number): number {
  return basicPay > 0 ? Math.round(basicPay / daysExcludingSundays(month)) : 0;
}

// ---------- Tea expenses ----------

/** Tea is charged per cup; the rate is saved on each month's record, so changing this never alters a past month. */
export const TEA_RATE_PER_CUP = 2.5;

/** Tea expense of a month: cups x rate, rounded off to whole rupees (57 cups x ₹2.50 = 142.50 -> ₹143). */
export function teaExpense(cups: number, rate: number = TEA_RATE_PER_CUP): number {
  return Math.round(round2(Math.max(0, cups) * rate));
}

/** Largest advance payment accepted for one employee and month (₹). */
export const MAX_ADVANCE = 1000000;

/** What the employee is paid: Net Payable - PF - ESI - tea expense - advance payment, rounded off to whole rupees. */
export function inHandSalary(payable: number, pf: number, esi: number, tea: number, advance = 0): number {
  return Math.round(round2(payable - pf - esi - tea - advance));
}
