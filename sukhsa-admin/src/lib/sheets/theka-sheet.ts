import "server-only";
import { listEntries } from "@/lib/services/theka";
import { monthLabel } from "@/lib/dates";
import { COMPANY } from "@/lib/company";
import type { Cell, Column, SheetTab, Workbook } from "./layout";

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Contract (Theka) work of a month, in the company's contract sheet layout:
 *   Tab 1 "Contract YYYY-MM": per employee, one row per operation (pieces, per-piece rate, contract pay, Theka hours),
 *          then the employee's total; grand total at the bottom.
 *   Tab 2 "Entries YYYY-MM":  every entry as recorded (date or whole month, who entered it).
 */
export async function thekaWorkbook(month: string): Promise<Workbook> {
  const entries = await listEntries({ month });
  const label = monthLabel(month);

  // Employee -> operation (+ rate) -> totals
  const byEmp = new Map<string, { code: string; name: string; ops: Map<string, { op: string; rate: number; pieces: number; amount: number; minutes: number }> }>();
  for (const e of entries) {
    const emp = byEmp.get(e.employeeId) ?? { code: e.empCode, name: e.employeeName, ops: new Map() };
    const key = `${e.operationName}|${e.rate}`;
    const o = emp.ops.get(key) ?? { op: e.operationName, rate: e.rate, pieces: 0, amount: 0, minutes: 0 };
    o.pieces = r2(o.pieces + e.pieces);
    o.amount = r2(o.amount + e.amount);
    o.minutes += e.thekaMinutes;
    emp.ops.set(key, o);
    byEmp.set(e.employeeId, emp);
  }

  const columns: Column[] = [
    { header: "Sr", kind: "int", width: 5 },
    { header: "Employee ID", kind: "text", width: 12 },
    { header: "Employee Name", kind: "text", width: 24 },
    { header: "Operation Name", kind: "text", width: 28 },
    { header: "No. of Pieces Done", kind: "hours", width: 17 },
    { header: "Per Piece Rate (₹)", kind: "rate", width: 16 },
    { header: "Contract Pay (₹)", kind: "money", width: 16 },
    { header: "Theka Hours", kind: "hours", width: 12 },
  ];
  const rows: Cell[][] = [];
  let sr = 0;
  let grand = 0;
  let grandMin = 0;
  const emps = [...byEmp.values()].sort((a, b) => a.code.localeCompare(b.code));
  for (const emp of emps) {
    sr++;
    const ops = [...emp.ops.values()].sort((a, b) => a.op.localeCompare(b.op));
    ops.forEach((o, i) => rows.push([i === 0 ? sr : null, i === 0 ? emp.code : "", i === 0 ? emp.name : "", o.op, o.pieces, o.rate, o.amount, r2(o.minutes / 60)]));
    const total = r2(ops.reduce((s, o) => s + o.amount, 0));
    const minutes = ops.reduce((s, o) => s + o.minutes, 0);
    if (ops.length > 1) rows.push([null, "", "", `Total · ${emp.name}`, null, null, total, r2(minutes / 60)]);
    grand = r2(grand + total);
    grandMin += minutes;
  }

  const summary: SheetTab = {
    name: `Contract ${month}`,
    title: [`${COMPANY.name} · CONTRACT ${label.toUpperCase()}`, "Contract Pay = No. of Pieces × Per Piece Rate · Theka hours are deducted once in payroll, from Total Working Hours (H) only", `${emps.length} employees · ${entries.length} entries`],
    columns,
    rows,
    footer: [{ style: "net", cells: ["TOTAL", "", `${emps.length} employees`, "", null, null, grand, r2(grandMin / 60)] }],
  };

  const detail: SheetTab = {
    name: `Entries ${month}`,
    title: [`${COMPANY.name} · Theka work entries · ${label}`, "Every entry as recorded · \"Whole month\" = entered for the month without a date"],
    columns: [
      { header: "Date", kind: "text", width: 12 },
      { header: "Employee ID", kind: "text", width: 12 },
      { header: "Employee Name", kind: "text", width: 24 },
      { header: "Operation Name", kind: "text", width: 28 },
      { header: "Pieces", kind: "hours", width: 10 },
      { header: "Rate (₹)", kind: "rate", width: 10 },
      { header: "Contract Pay (₹)", kind: "money", width: 16 },
      { header: "Theka Hours", kind: "hours", width: 12 },
      { header: "Entered By", kind: "text", width: 22 },
      { header: "Note", kind: "text", width: 24 },
    ],
    rows: [...entries]
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.empCode.localeCompare(b.empCode))
      .map((e) => [e.date ?? "Whole month", e.empCode, e.employeeName, e.operationName, e.pieces, e.rate, e.amount, r2(e.thekaMinutes / 60), e.createdByName, e.note ?? ""]),
    footer: [{ style: "total", cells: ["TOTAL", "", "", "", null, null, grand, r2(grandMin / 60), "", ""] }],
  };

  return { title: `${COMPANY.name} – Contract ${label}`, tabs: [summary, detail] };
}
