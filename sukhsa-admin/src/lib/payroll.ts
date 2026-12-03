/**
 * Sukhsa Exports payroll rules (Business Logic Specification §1–3). Pure functions, no
 * database access, so the same code runs in API routes, the Gate Desk, scripts and tests.
 *
 * Daily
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
 *   Payable minutes    = max(0, Working - Theka)
 *   Hourly Pay         = Payable hours x hourly rate
 *   Contract Pay       = sum of the month's Theka entries (pieces x per-piece rate)
 *   Net Payable        = Hourly Pay + Contract Pay
 */

export const BREAK_THRESHOLD_MINUTES = 270; // 4.5 hours
export const DEFAULT_BREAK_MINUTES = 30;
export const FULL_DAY_MINUTES = 480; // 8 hours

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
  /** (Working - Theka) hours x rate: the hourly-paid part */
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
  const inMin = parseTime(input.inTime);
  let outMin = parseTime(input.outTime);
  const isOvernight = outMin < inMin;
  if (isOvernight) outMin += 1440;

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
  return { date: input.date, isSunday, isOvernight, pausedMinutes, grossMinutes, breakMinutes, netMinutes, presentDays, overtimeMinutes, hMinutes, status };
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
  const normalHMinutes = Math.max(0, totalHMinutes - thekaMinutes);
  const netPayableMinutes = Math.max(0, workingMinutes - thekaMinutes);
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
    thekaDeductionAmount: round2((Math.min(workingMinutes, thekaMinutes) / 60) * hourlyRate),
    hourlyPayable,
    contractPay: round2(contractPay),
    payableAmount: round2(hourlyPayable + contractPay),
  };
}

/** One day's hourly pay: the minutes paid by the hour (worked minus that day's Theka) x rate. */
export const dayPayable = (netMinutes: number, hourlyRate: number) => round2(round2(netMinutes / 60) * hourlyRate);

export const minutesToHours = (m: number) => round2(m / 60);

// ---------- PF & ESI (permanent employees) ----------

export const ESI_RATE = 0.0075; // 0.75 %
export const PF_RATE = 0.12; // 12 %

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
  /** Days worked: every Mon-Sat day with a completed shift, full or short (Sundays are not counted). */
  payDays: number;
  daysInMonth: number;
  /** Basic x P / days in month: the wage PF and ESI are calculated on. */
  amount: number;
  esi: number;
  pf: number;
  /** amount - PF - ESI (as on the statutory statement). */
  netAmount: number;
}

/** Days that count for PF / ESI: completed Mon-Sat shifts of any length (full days and short days). */
export const countPayDays = (days: { isSunday?: boolean }[]) => days.filter((d) => !d.isSunday).length;

/**
 * Statutory statement for one employee and month. Each value is rounded to the nearest rupee, like the
 * company statement: Amount = round(basic x days worked / days), ESI = round(Amount x 0.75%), PF = round(Amount x 12%).
 * Basic pay 0 -> everything 0.
 */
export function calculateStatutory(month: string, payDays: number, basicPay: number): Statutory {
  const daysInMonth = daysExcludingSundays(month);
  const amount = basicPay > 0 ? Math.round((basicPay * payDays) / daysInMonth) : 0;
  const esi = Math.round(amount * ESI_RATE);
  const pf = Math.round(amount * PF_RATE);
  return { basicPay, payDays, daysInMonth, amount, esi, pf, netAmount: amount - esi - pf };
}

// ---------- Tea expenses ----------

/** Tea is charged per cup; the rate is saved on each month's record, so changing this never alters a past month. */
export const TEA_RATE_PER_CUP = 2.5;

/** Tea expense of a month: cups x rate, in rupees and paise (e.g. 62 cups x ₹2.50 = ₹155). */
export function teaExpense(cups: number, rate: number = TEA_RATE_PER_CUP): number {
  return round2(Math.max(0, cups) * rate);
}

/** What the employee is paid: Net Payable - PF - ESI - tea expense. */
export function inHandSalary(payable: number, pf: number, esi: number, tea: number): number {
  return round2(payable - pf - esi - tea);
}
