import type { PayslipDetails } from "./schema";

/** Everything one salary slip prints. */
export interface SalarySlip {
  /** "YYYY-MM" */
  month: string;
  /** "November 2026" */
  monthLabel: string;
  empCode: string;
  name: string;
  designation: string;
  /** "Total days" on the Payroll page */
  workingDays: number;
  details: PayslipDetails | null;
  basic: number;
  otherHourly: number;
  contractPay: number;
  /** Net payable: basic + otherHourly + contractPay */
  gross: number;
  pf: number;
  esi: number;
  tea: number;
  /** In-hand: gross - pf - esi - tea, rounded off (the slip shows the paise as "Round Off") */
  net: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Hourly pay as two slip rows that always add back up to it: Basic = the wage PF and ESI are calculated on
 * (Payroll's "Amount"), and the rest. Without PF / ESI (or if it is above the hourly pay) it is all Basic.
 */
export function slipEarnings(hourlyPayable: number, pfEsiAmount: number) {
  const basic = pfEsiAmount > 0 && pfEsiAmount <= hourlyPayable ? pfEsiAmount : hourlyPayable;
  return { basic, otherHourly: round2(hourlyPayable - basic) };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

/** Whole number in Indian words: 115806 -> "One Lakh Fifteen Thousand Eight Hundred Six". */
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
  for (const [size, name] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"], [100, "Hundred"]] as const) {
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(" ");
  }
  return "";
}

/** 15806 -> "Fifteen Thousand Eight Hundred Six Only"; 14527.7 -> "... Twenty Seven and Seventy Paise Only". */
export function rupeesInWords(amount: number): string {
  const paise = Math.round(Math.abs(amount) * 100);
  const whole = words(Math.floor(paise / 100)) || "Zero";
  const part = paise % 100 ? ` and ${words(paise % 100)} Paise` : "";
  return `${amount < 0 ? "Minus " : ""}${whole}${part} Only`;
}

/** "BalajiJan2026.pdf" (characters Windows doesn't allow in names are removed). */
export function salarySlipName(s: Pick<SalarySlip, "name" | "month">) {
  const [y, m] = s.month.split("-").map(Number);
  const mon = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "short", timeZone: "UTC" }).slice(0, 3);
  return `${s.name.replace(/[\\/:*?"<>|\s]+/g, "") || "Employee"}${mon}${y}.pdf`;
}
