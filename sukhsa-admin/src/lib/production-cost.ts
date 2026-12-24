/**
 * Production cost (Sarvottam) rules shared by the page and the server. Safe to import anywhere.
 *
 *   Stones are picked by a short name without Jaam / Runner ("18 BT Red"), then the part: Jaam, Runner or Pair.
 *   An entry can hold several products. Each product's weight = quantity x weight of one (a pair = Jaam + Runner);
 *   the entry's total weight = all its products together.
 *   Each worker's cost = hours x their hourly rate; total cost = the sum.
 *   Cost per kg = total cost / total weight.
 */
import { COMPANY } from "@/lib/company";

export const PRODUCTION_COST = !!COMPANY.productionCost;

export const PARTS = ["fix", "runner", "pair", "piece"] as const;
export type Part = (typeof PARTS)[number];
export const PART_LABEL: Record<Part, string> = { fix: "Jaam", runner: "Runner", pair: "Pair", piece: "Piece" };

/** What an employee did on the Dhalae (casting) work of an entry. Optional, picked before the employee. */
export const OPERATIONS = ["Main Operator", "Tagadi pe", "Finishing pe", "Farma Khulae/Kasae Small", "Farma Khulae/Kasae Big", "Rest"] as const;
export type Operation = (typeof OPERATIONS)[number];

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** "18 BT Jaam, Red" (old: "18 BT Fix Stone, Red") → { label: "18 BT Red", part: "fix" }. Other products keep their name as a "piece". */
export function stoneLabel(name: string): { label: string; part: "fix" | "runner" | "piece" } {
  const m = name.match(/^(.*?)\s*\b(jaam|fix\s+stone|runner\s+stone)\s*,\s*(.+)$/i);
  if (!m) return { label: name.replace(/\s+/g, " ").trim(), part: "piece" };
  return { label: `${m[1]!.trim()} ${m[3]!.trim()}`.replace(/\s+/g, " "), part: /^runner/i.test(m[2]!) ? "runner" : "fix" };
}

/** Same key for "18 bt  red" and "18 BT Red". */
export const labelKey = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();

export interface CostProduct {
  id: string;
  name: string;
  /** kg, null = not saved on the product */
  weight: number | null;
}
/** One choice in the form: a stone without Jaam / Runner, with the products behind it. */
export interface CostGroup {
  key: string;
  category: string;
  label: string;
  fix: CostProduct | null;
  runner: CostProduct | null;
  piece: CostProduct | null;
}

/** The parts this stone can be made as (Pair needs both the Jaam and the Runner). */
export function partsFor(g: CostGroup): Part[] {
  if (g.piece) return ["piece"];
  return [...(g.fix ? (["fix"] as const) : []), ...(g.runner ? (["runner"] as const) : []), ...(g.fix && g.runner ? (["pair"] as const) : [])];
}

/** kg of one piece (or one pair), or null when a needed weight is missing. */
export function unitWeightFor(g: CostGroup, part: Part): number | null {
  if (part === "piece") return g.piece?.weight ?? null;
  if (part === "fix") return g.fix?.weight ?? null;
  if (part === "runner") return g.runner?.weight ?? null;
  if (g.fix?.weight == null || g.runner?.weight == null) return null;
  return r3(g.fix.weight + g.runner.weight);
}

/** The figures of one entry, as the form shows them and the server saves them: all products' weight, all workers' cost. */
export function costFigures(items: { quantity: number; unitWeight: number }[], workers: { hours: number; hourlyRate: number }[], theka: { amount: number }[] = []) {
  const weights = items.map((i) => r3(i.quantity * i.unitWeight));
  const totalWeight = r3(weights.reduce((s, w) => s + w, 0));
  const costs = workers.map((w) => r2(w.hours * w.hourlyRate));
  const thekaCost = r2(theka.reduce((s, t) => s + t.amount, 0));
  const totalCost = r2(costs.reduce((s, c) => s + c, 0) + thekaCost);
  const totalHours = r2(workers.reduce((s, w) => s + w.hours, 0));
  return { weights, totalWeight, costs, thekaCost, totalCost, totalHours, costPerKg: totalWeight > 0 ? r2(totalCost / totalWeight) : null };
}

export const fmtKg = (n: number) => `${n.toLocaleString("en-IN", { maximumFractionDigits: 3 })} kg`;
