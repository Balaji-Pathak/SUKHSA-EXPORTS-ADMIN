/**
 * Round off saved tea expenses to whole rupees (142.50 -> 143). Only the rupee amount changes: cups, rate, dates,
 * attendance and Theka are not touched. Months already submitted / approved / paid are skipped. Each change is kept in
 * the permanent tea log. Safe to run again: amounts already whole are left alone.
 *
 *   npm run central:round-tea -- 2026-09 2026-10 2026-11            (dry run: shows what would change)
 *   npm run central:round-tea -- 2026-09 2026-10 2026-11 --apply    (saves)
 */
import { openCentral } from "./lib/common";
import { teaExpense } from "../src/lib/payroll";
import { COLLECTIONS, type PayrollRun, type TeaExpense, type TeaExpenseLog } from "../src/lib/schema";

async function main() {
  const apply = process.argv.includes("--apply");
  const months = process.argv.slice(2).filter((a) => /^\d{4}-\d{2}$/.test(a));
  if (!months.length) throw new Error("Give the months, e.g. 2026-09 2026-10 2026-11");
  const { client, db } = await openCentral();
  console.log(`${db.databaseName} · ${apply ? "SAVING" : "dry run"}`);

  const frozen = await db.collection<PayrollRun>(COLLECTIONS.payrollRuns).find({ _id: { $in: months }, status: { $in: ["submitted", "approved", "paid"] } }).toArray();
  for (const r of frozen) console.log(`${r._id}: payroll is ${r.status}, skipped`);
  const open = months.filter((m) => !frozen.some((r) => r._id === m));

  const tea = db.collection<TeaExpense>(COLLECTIONS.teaExpenses);
  let n = 0;
  for (const t of await tea.find({ month: { $in: open } }).sort({ month: 1, empCode: 1 }).toArray()) {
    const amount = teaExpense(t.cups, t.rate);
    if (amount === t.amount) continue;
    console.log(`${t.month}  ${t.empCode}  ${t.employeeName}: ${t.cups} cups  ${t.amount} -> ${amount}`);
    n++;
    if (!apply) continue;
    // Only if nobody changed it since it was read.
    const res = await tea.updateOne({ _id: t._id, amount: t.amount, cups: t.cups }, { $set: { amount } });
    if (!res.modifiedCount) {
      console.log("   changed meanwhile, skipped");
      continue;
    }
    await db.collection<TeaExpenseLog>(COLLECTIONS.teaExpenseLog).insertOne({ month: t.month, employeeId: t.employeeId, empCode: t.empCode, employeeName: t.employeeName, action: "edit", fromCups: t.cups, toCups: t.cups, rate: t.rate, fromAmount: t.amount, toAmount: amount, note: "Rounded off to whole rupees", by: "script:round-tea", byName: "Rounding command", at: new Date() });
  }
  console.log(`${n} ${apply ? "rounded off" : "would be rounded off"}`);
  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
