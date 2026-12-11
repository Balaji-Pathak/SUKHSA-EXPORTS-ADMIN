import { TEA_RATE_PER_CUP } from "./payroll";
import type { PayrollRow } from "./services/payroll";

/** One line of the summarized (net) payroll, in whole rupees like the company's "Net" sheet. */
export interface NetPayRow {
  no: number;
  name: string;
  /** Tea cups and the rate per cup */
  tea: number;
  rate: number;
  /** Cups x rate, rounded off: 142.5 -> 143 */
  teaTotal: number;
  /** Payroll's Net payable (hourly + contract pay), rounded off */
  payment: number;
  esiPf: number;
  /** Advance payment, whole rupees (0 when none) */
  advance: number;
  /** Payment - Tea Total - (ESI + PF) - Advance, from the rounded amounts so every line adds up */
  final: number;
}

/** Payroll rows -> the summarized payroll and its totals. The payroll itself is not changed. */
export function netPayroll(rows: Pick<PayrollRow, "name" | "teaCups" | "teaRate" | "teaAmount" | "payableAmount" | "esi" | "pf" | "advance">[]) {
  const list: NetPayRow[] = rows.map((r, i) => {
    const teaTotal = Math.round(r.teaAmount);
    const payment = Math.round(r.payableAmount);
    const esiPf = r.esi + r.pf;
    return { no: i + 1, name: r.name, tea: r.teaCups, rate: r.teaRate || TEA_RATE_PER_CUP, teaTotal, payment, esiPf, advance: r.advance, final: payment - teaTotal - esiPf - r.advance };
  });
  const sum = (k: "teaTotal" | "payment" | "esiPf" | "advance" | "final") => list.reduce((s, r) => s + r[k], 0);
  return { rows: list, totals: { teaTotal: sum("teaTotal"), payment: sum("payment"), esiPf: sum("esiPf"), advance: sum("advance"), final: sum("final") } };
}
