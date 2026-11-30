/** Date helpers. The business runs on India time, so "today" and "this month" are IST. */
const IST = "Asia/Kolkata";

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** "YYYY-MM-DD" for today in IST. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export const currentMonthIST = (now = new Date()) => todayIST(now).slice(0, 7);

/** "2026-10" -> "October 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "2026-10", +1 -> "2026-11" */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-10-05" -> "Mon, 5 Oct" */
export function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** A date + "HH:MM" in India time -> the exact moment. */
export function istMoment(date: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  return new Date(`${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`);
}

/** "HH:MM" (24h) of a moment in India time, for time inputs. */
export function timeIST(d: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
}

/** "2:30 pm" in India time. */
export function clockIST(d: Date | string): string {
  return new Date(d).toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" });
}

/** "2026-10-05" + 1 -> "2026-10-06" */
export function shiftDate(date: string, by: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
}

export const isValidDate = (s: unknown): s is string => typeof s === "string" && DATE_RE.test(s);

export const isValidMonth = (s: unknown): s is string => typeof s === "string" && MONTH_RE.test(s);

/** Minutes -> "7h 30m" */
export function fmtMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const fmtHours = (min: number) => (Math.round((min / 60) * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });

export const fmtRupees = (n: number) =>
  n.toLocaleString("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Hourly rate, always 2 decimal places, e.g. 84.38 */
export const fmtRate = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
