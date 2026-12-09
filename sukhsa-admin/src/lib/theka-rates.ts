/**
 * Operations that can be paid at more than one rate per piece. The operation's own rate (set under
 * "Operations & rates") is always one of the choices and stays the default; these are offered next to it
 * when Theka work is added. Keyed by the operation's upper-case name (nameKey).
 */
export const EXTRA_RATES: Record<string, number[]> = {
  "LOADING UNLOADING": [70],
};

const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toUpperCase();

/** The rates an operation can be saved with, highest first (its own rate is always included). */
export function rateChoices(name: string, rate: number): number[] {
  return [...new Set([rate, ...(EXTRA_RATES[keyOf(name)] ?? [])])].sort((a, b) => b - a);
}
