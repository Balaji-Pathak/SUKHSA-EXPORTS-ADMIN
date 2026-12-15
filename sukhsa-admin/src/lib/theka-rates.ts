import { COMPANY } from "@/lib/company";

/**
 * Operations that can be paid at more than one rate per piece. The operation's own rate (set under
 * "Operations & rates") is always one of the choices and stays the default; these are offered next to it
 * when Theka work is added. Keyed by the operation's upper-case name (nameKey).
 */
const EXTRA_RATES_BY_COMPANY: Record<string, Record<string, number[]>> = {
  sukhsa: {
    "LOADING UNLOADING": [70],
  },
  // Sarvottam: the same work paid at two rates on the contract sheet (Oct 2025-26). The higher one is the default.
  sarvottam: {
    "30/27 BT": [8.5],
    "24/20 BT": [5.25],
    "GALA GISSAI": [1.75],
    "16/18 BT": [4.2],
    "08/14 VT PLATE": [4.2],
    "16/24 VT GUNIYA": [4.2],
    "20 VT EXPORT": [2.35],
    "16 VT 20 VT AND 18/16 RT JAAM PLATE": [6.8],
    "RUNNER PLATE": [5.65],
    "27,30 BT": [12],
    "14 JANTA PAT BOR": [6.65],
    "PAT BIG": [10.3],
    "EXPORT": [3.1],
  },
};
export const EXTRA_RATES: Record<string, number[]> = EXTRA_RATES_BY_COMPANY[COMPANY.id] ?? {};

const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toUpperCase();

/** The rates an operation can be saved with, highest first (its own rate is always included). */
export function rateChoices(name: string, rate: number): number[] {
  return [...new Set([rate, ...(EXTRA_RATES[keyOf(name)] ?? [])])].sort((a, b) => b - a);
}
