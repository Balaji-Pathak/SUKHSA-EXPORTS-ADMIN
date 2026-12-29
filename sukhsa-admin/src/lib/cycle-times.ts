/**
 * Cycle times and efficiency (Sukhsa Daily Production). Safe to import anywhere.
 *
 *   A cycle time is the standard time for one piece of a job (or one ton, for Spares Loading / Unloading).
 *   Standard time of a row = cycle time x quantity (or x tons). Efficiency = standard time ÷ the hours actually
 *   worked on the row (the worker's plus every assistant's) x 100.
 *     e.g. Kachhi Fitting · Hopper Kasae: 2 min/pc x 30 pcs = 60 min; worked 1h 10m -> 60 ÷ 70 = 86%
 *
 *   Which cycle time a row uses (the most exact match wins):
 *     Welding / Fitting: the operation + the Chakki part · Colour: the Chakki part (any colour)
 *     Spares: the spare part, and for Loading / Unloading the option (Salt, Chakki or Spares)
 *   A cycle time can also be set for one employee only (e.g. Rubby: Chakki 6 min/pc); it wins over everyone's.
 *   Rows without a matching cycle time show no efficiency.
 */
import { hasChakki, parseTons, tonsWork, type Department } from "@/lib/work-log";

export type CyclePer = "piece" | "ton";
export interface CycleRule {
  id: string;
  department: Department;
  /** "" = any (Colour: any colour) */
  operation: string;
  /** Chakki part, or the Spares option; "" = any */
  part: string;
  /** Only for this employee; null = everyone */
  employeeId: string | null;
  employeeName: string | null;
  /** Seconds for one piece (or one ton) */
  seconds: number;
  per: CyclePer;
}

/** The part a row is matched on: the Chakki part, or for Loading / Unloading the option. */
export const rowPart = (d: Department, r: { operation: string; chakkiPart?: string | null; spareItem?: string | null }) =>
  hasChakki(d) ? (r.chakkiPart ?? "") : tonsWork(d, r.operation) ? (r.spareItem ?? "") : "";

/** The cycle time a row uses, or null. */
export function findCycle(rules: CycleRule[], d: Department, r: { employeeId: string; operation: string; chakkiPart?: string | null; spareItem?: string | null }): CycleRule | null {
  const part = rowPart(d, r);
  let best: CycleRule | null = null;
  let bestScore = -1;
  for (const c of rules) {
    if (c.department !== d) continue;
    if (c.operation && c.operation !== r.operation) continue;
    if (c.part && c.part !== part) continue;
    if (c.employeeId && c.employeeId !== r.employeeId) continue;
    const score = (c.employeeId ? 4 : 0) + (c.operation ? 2 : 0) + (c.part ? 1 : 0);
    if (score > bestScore) [best, bestScore] = [c, score];
  }
  return best;
}

/** Standard seconds of a row: cycle x quantity, or cycle x tons. null when there is nothing to measure. */
export function standardSeconds(c: CycleRule | null, d: Department, r: { operation: string; quantity: number; size?: string | null }): number | null {
  if (!c) return null;
  if (c.per === "ton" || tonsWork(d, r.operation)) {
    const t = parseTons(r.size);
    return t && t > 0 ? c.seconds * t : null;
  }
  return r.quantity > 0 ? c.seconds * r.quantity : null;
}

/**
 * Efficiency % (standard time ÷ hours worked), whole number; null when either is missing. Hours are counted in whole
 * minutes (1h 10m is saved as 1.17 h but is 70 minutes), so 60 min of standard time in 1h 10m = 86%.
 */
export const efficiency = (stdSeconds: number | null, hours: number) => {
  const mins = Math.round(hours * 60);
  return stdSeconds && mins > 0 ? Math.round((stdSeconds / (mins * 60)) * 100) : null;
};

export interface EffBand {
  label: string;
  tone: "green" | "blue" | "amber" | "red";
  advice: string;
}
/** What an efficiency means, in words. */
export function effBand(pct: number): EffBand {
  if (pct >= 100) return { label: "Excellent", tone: "green", advice: "Faster than the standard time. Great work." };
  if (pct >= 90) return { label: "Good", tone: "blue", advice: "Close to the standard time. Keep it up." };
  if (pct >= 75) return { label: "Average", tone: "amber", advice: "A little slower than the standard. Needs a bit more speed." };
  return { label: "Needs more work", tone: "red", advice: "Well below the standard time. Check training, tools, material or waiting time." };
}
/** Text colour classes per band. */
export const EFF_TEXT: Record<EffBand["tone"], string> = { green: "text-emerald-600", blue: "text-sky-600", amber: "text-amber-600", red: "text-red-600" };
export const EFF_BAR: Record<EffBand["tone"], string> = { green: "bg-emerald-500", blue: "bg-sky-500", amber: "bg-amber-500", red: "bg-red-500" };
export const EFF_STROKE: Record<EffBand["tone"], string> = { green: "stroke-emerald-500", blue: "stroke-sky-500", amber: "stroke-amber-500", red: "stroke-red-500" };

/** 165 -> "2m 45s", 36 -> "36s", 3600 -> "1h", 5400 -> "1h 30m" */
export function fmtSeconds(s: number): string {
  const t = Math.round(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return [h && `${h}h`, m && `${m}m`, sec && `${sec}s`].filter(Boolean).join(" ") || "0s";
}
/** "2m 45s / pc", "1h / ton" */
export const cycleText = (c: Pick<CycleRule, "seconds" | "per">) => `${fmtSeconds(c.seconds)} / ${c.per === "ton" ? "ton" : "pc"}`;

/** Built-in cycle times, saved to the database the first time the Cycle Times are opened. */
export const DEFAULT_CYCLE_TIMES: { department: Department; operation: string; part: string; empCode?: string; seconds: number; per: CyclePer }[] = [
  // Welding
  ...(
    [
      ["Tacking", 180],
      ["Line", 40],
      ["Center", 180],
      ["Faaba Lagana", 120],
      ["Bush", 60],
      ["Ring", 60],
      ["Mooh", 30],
      ["Thala-Ring Welding", 90],
    ] as const
  ).map(([operation, seconds]) => ({ department: "welding" as const, operation, part: "", seconds, per: "piece" as const })),
  // Fitting · Kachhi Fitting
  ...(
    [
      ["Hopper Kasae", 120],
      ["Hopper Ready", 120],
      ["Chakki", 165],
      ["Handle", 36],
      ["Patti", 36],
      ["Garari", 36],
      ["Jaam", 210],
      ["Runner", 60],
      ["Pulley", 15],
      ["Handi", 120],
    ] as const
  ).map(([part, seconds]) => ({ department: "fitting" as const, operation: "Kachhi Fitting", part, seconds, per: "piece" as const })),
  // Rubby: Chakki 6 min/pc
  { department: "fitting", operation: "Kachhi Fitting", part: "Chakki", empCode: "EMP-028", seconds: 360, per: "piece" },
  // Colour (any colour): changed ones, then the rest as in Fitting
  ...(
    [
      ["Chakki+Bhatti+Cooling", 360],
      ["Hopper", 90],
      ["Gata", 2],
      ["Tappa", 90],
      ["Handle", 36],
      ["Garari", 36],
      ["Pulley", 15],
      ["Handi", 120],
    ] as const
  ).map(([part, seconds]) => ({ department: "colour" as const, operation: "", part, seconds, per: "piece" as const })),
  // Spares
  ...(
    [
      ["Panni Lagana", 120],
      ["Handi Kasae", 120],
      ["Khuta", 9],
      ["Pulley", 15],
      ["Handi", 120],
      ["Hoper", 120],
    ] as const
  ).map(([operation, seconds]) => ({ department: "spares" as const, operation, part: "", seconds, per: "piece" as const })),
  // Spares Loading / Unloading: per ton
  ...(["Loading", "Unloading"] as const).flatMap((operation) =>
    (
      [
        ["Salt", 3600],
        ["Chakki", 7200],
        ["Spares", 1800],
      ] as const
    ).map(([part, seconds]) => ({ department: "spares" as const, operation, part, seconds, per: "ton" as const })),
  ),
];

type EffRow = { employeeId: string; operation: string; chakkiPart?: string | null; spareItem?: string | null; quantity: number; size?: string | null; hours: number; helpers?: { employeeId: string; name?: string; empCode?: string; hours: number }[] };

/** Efficiency of one row of work: standard time ÷ everyone's hours on it (worker + assistants). */
export function rowEfficiency(rules: CycleRule[], d: Department, r: EffRow) {
  const rule = findCycle(rules, d, r);
  const std = standardSeconds(rule, d, r);
  const hours = r.hours + (r.helpers ?? []).reduce((s, h) => s + h.hours, 0);
  const pct = efficiency(std, hours);
  return { rule, std, hours, pct, why: pct === null ? noEffReason(rule, r, hours) : null };
}

/** Why a row has no efficiency: a short label for the table and a hint for hovering. */
export interface EffReason {
  label: string;
  hint: string;
}
export function noEffReason(rule: CycleRule | null, r: { operation: string; quantity: number; size?: string | null }, hours: number): EffReason {
  if (!rule) {
    if (r.operation === "Other") return { label: "Other work", hint: "Free-text work has no cycle time, so it is not measured." };
    return { label: "No cycle time", hint: "This job has no cycle time yet. Add one in Production Setup." };
  }
  if (rule.per === "ton" && !(Number(r.size) > 0)) return { label: "Add tons", hint: "Saved without tons. Edit the entry and type the tons loaded / unloaded." };
  if (rule.per === "piece" && !(r.quantity > 0)) return { label: "No quantity", hint: "Quantity is 0, so there is no standard time." };
  if (!(hours > 0)) return { label: "No hours", hint: "No hours were entered." };
  return { label: "—", hint: "" };
}

export interface PersonEff {
  employeeId: string;
  name: string;
  empCode: string;
  /** Their share of the standard time (seconds) and their hours, on rows that have a cycle time */
  std: number;
  hours: number;
  rows: number;
  pct: number;
}
/**
 * Each employee's efficiency over many entries. On a row, everyone (worker and assistants) gets a share of the
 * standard time in line with their hours, so the row's efficiency is the same for all of them.
 * Rows without a cycle time are left out.
 */
export function employeeEfficiency(rules: CycleRule[], entries: { department: Department; rows: (EffRow & { name: string; empCode: string })[] }[]): PersonEff[] {
  const by = new Map<string, Omit<PersonEff, "pct">>();
  for (const e of entries)
    for (const r of e.rows) {
      const f = rowEfficiency(rules, e.department, r);
      if (!f.std || f.hours <= 0) continue;
      for (const w of [r, ...(r.helpers ?? [])]) {
        const p = by.get(w.employeeId) ?? { employeeId: w.employeeId, name: w.name ?? "", empCode: w.empCode ?? "", std: 0, hours: 0, rows: 0 };
        p.std += f.std * (w.hours / f.hours);
        p.hours += w.hours;
        p.rows++;
        by.set(w.employeeId, p);
      }
    }
  return [...by.values()].map((p) => ({ ...p, pct: efficiency(p.std, p.hours) ?? 0 })).sort((a, b) => b.pct - a.pct);
}

export interface WorkShare {
  date: string;
  department: Department;
  employeeId: string;
  name: string;
  empCode: string;
  role: "Worker" | "Assistant";
  /** Who they helped (assistants) */
  of: string | null;
  operation: string;
  spareItem: string | null;
  chakkiPart: string | null;
  category: string | null;
  size: string | null;
  workType: string;
  /** Quantity of the row (counted for the worker only) */
  quantity: number;
  /** Their own hours on the row */
  hours: number;
  /** Their share of the row's standard time (seconds), null when the job has no cycle time */
  std: number | null;
  /** The row's efficiency (the same for worker and assistants) */
  pct: number | null;
  /** Why there is no efficiency */
  why: EffReason | null;
}
/** Every person's part of every row (worker and assistants), with their share of the standard time. */
export function workShares(
  rules: CycleRule[],
  entries: { date: string; department: Department; rows: (EffRow & { name: string; empCode: string; spareItem?: string | null; chakkiPart?: string | null; category?: string | null; size?: string | null; workType?: string })[] }[],
): WorkShare[] {
  const out: WorkShare[] = [];
  for (const e of entries)
    for (const r of e.rows) {
      const f = rowEfficiency(rules, e.department, r);
      const base = { date: e.date, department: e.department, operation: r.operation, spareItem: r.spareItem ?? null, chakkiPart: r.chakkiPart ?? null, category: r.category ?? null, size: r.size ?? null, workType: r.workType ?? "normal", pct: f.pct, why: f.why };
      const share = (h: number) => (f.std && f.hours > 0 ? f.std * (h / f.hours) : null);
      out.push({ ...base, employeeId: r.employeeId, name: r.name, empCode: r.empCode, role: "Worker", of: null, quantity: r.quantity, hours: r.hours, std: share(r.hours) });
      for (const h of r.helpers ?? []) out.push({ ...base, employeeId: h.employeeId, name: h.name ?? "", empCode: h.empCode ?? "", role: "Assistant", of: r.name, quantity: 0, hours: h.hours, std: share(h.hours) });
    }
  return out;
}

/** Totals of some shares: all hours, the hours that have a cycle time, their standard time and the efficiency. */
export function sumShares(list: WorkShare[]) {
  const measured = list.filter((s) => s.std);
  const std = measured.reduce((t, s) => t + s.std!, 0);
  const measuredHours = measured.reduce((t, s) => t + s.hours, 0);
  return { hours: list.reduce((t, s) => t + s.hours, 0), measuredHours, std, quantity: list.reduce((t, s) => t + s.quantity, 0), pct: efficiency(std || null, measuredHours) };
}
