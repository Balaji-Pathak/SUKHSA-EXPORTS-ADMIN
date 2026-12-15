import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee } from "@/lib/schema";
import { slipEarnings, type SalarySlip } from "@/lib/salary-slip";
import type { monthlyPayroll } from "./payroll";

/**
 * Salary slips of a month's permanent staff, by employee id. Every amount is the payroll's own figure (nothing is
 * worked out again here); the PF / ESI / bank details come from the employee's record.
 */
export async function salarySlips(p: Awaited<ReturnType<typeof monthlyPayroll>>): Promise<Map<string, SalarySlip>> {
  const rows = p.rows.filter((r) => r.category === "permanent");
  const db = await getDb();
  const people = await db
    .collection<Employee>(COLLECTIONS.employees)
    .find({ _id: { $in: rows.map((r) => r.employeeId) } }, { projection: { payslip: 1 } })
    .toArray();
  const details = new Map(people.map((e) => [e._id, e.payslip]));
  return new Map(
    rows.map((r) => [
      r.employeeId,
      {
        month: p.month,
        monthLabel: p.label,
        empCode: r.empCode,
        name: r.name,
        designation: r.department,
        workingDays: r.payDays,
        details: details.get(r.employeeId) ?? null,
        // PL pay (Sarvottam) is minimum wages for days off, so it is split into Basic / HRA / TA / SA like hourly pay
        ...slipEarnings(r.hourlyPayable + r.plPay, r.pfEsiAmount),
        contractPay: r.contractPay,
        gross: r.payableAmount,
        pf: r.pf,
        esi: r.esi,
        tea: r.teaAmount,
        advance: r.advance,
        net: r.inHand,
      },
    ]),
  );
}
