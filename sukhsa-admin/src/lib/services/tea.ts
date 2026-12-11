import "server-only";
import { ATTENDANCE_BUILD_ROLES } from "@/lib/access";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type TeaExpense, type TeaExpenseLog } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { TEA_RATE_PER_CUP, teaExpense } from "@/lib/payroll";
import { assertMonthOpen } from "./locks";
import { logChange } from "./audit";

/**
 * Tea cups of a month, entered per employee in Fill attendance (next to Theka).
 *   Tea expense = cups x ₹2.50 (the rate is saved on the record).
 *   Payroll deducts it from the in-hand salary as its own line, once: one record per employee per month.
 *   Every change also goes to tea_expense_log (kept permanently, for proof).
 */

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const tea = db.collection<TeaExpense>(COLLECTIONS.teaExpenses);
  const log = db.collection<TeaExpenseLog>(COLLECTIONS.teaExpenseLog);
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.teaExpenses] ?? []).map(([spec, opts]) => tea.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.teaExpenseLog] ?? []).map(([spec, opts]) => log.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[tea] index setup failed:", e);
  });
  await ready;
  return { db, tea, log };
}

export interface TeaTotal {
  cups: number;
  rate: number;
  amount: number;
}

/** Tea per employee and month ("<employeeId>|<YYYY-MM>" -> cups, rate, amount). */
export async function teaTotals(f: { months?: string[]; employeeId?: string }) {
  const { tea } = await cols();
  const q: Record<string, unknown> = {};
  if (f.months) q.month = { $in: f.months };
  if (f.employeeId) q.employeeId = f.employeeId;
  const rows = await tea.find(q, { projection: { employeeId: 1, month: 1, cups: 1, rate: 1, amount: 1 } }).toArray();
  return new Map<string, TeaTotal>(rows.map((r) => [`${r.employeeId}|${r.month}`, { cups: r.cups, rate: r.rate, amount: r.amount }]));
}

/**
 * Set an employee's tea cups for a month (0 or null removes it). Admin, Super Admin or Supervisor; not in a locked month.
 * Returns true when something changed.
 */
export async function setTeaCups(employeeId: string, month: string, cups: number | null, actor: Actor): Promise<boolean> {
  if (!ATTENDANCE_BUILD_ROLES.includes(actor.role)) throw new ApiError(403, "Your role can't change tea cups");
  if (cups !== null && (!Number.isInteger(cups) || cups < 0 || cups > 2000)) throw new ApiError(400, "Tea cups must be a whole number from 0 to 2000");
  await assertMonthOpen(month);
  const { db, tea, log } = await cols();
  const emp = await db.collection(COLLECTIONS.employees).findOne<{ empCode: string; name: string }>({ _id: employeeId as never }, { projection: { empCode: 1, name: 1 } });
  if (!emp) throw notFound("Employee");
  const _id = `${employeeId}_${month}`;
  const prev = await tea.findOne({ _id });
  const next = cups ? cups : null;
  if ((prev?.cups ?? null) === next && (!prev || prev.rate === TEA_RATE_PER_CUP)) return false;

  const now = new Date();
  const byName = actor.name || actor.email;
  const amount = next ? teaExpense(next, TEA_RATE_PER_CUP) : null;
  if (next === null) await tea.deleteOne({ _id });
  else
    await tea.updateOne(
      { _id },
      {
        $set: { employeeId, empCode: emp.empCode, employeeName: emp.name, month, cups: next, rate: TEA_RATE_PER_CUP, amount: amount!, note: null, updatedBy: actor.id, updatedByName: byName, updatedAt: now },
        $setOnInsert: { createdBy: actor.id, createdByName: byName, createdAt: now },
      },
      { upsert: true },
    );
  const action = !prev ? "add" : next === null ? "delete" : "edit";
  await log.insertOne({ month, employeeId, empCode: emp.empCode, employeeName: emp.name, action, fromCups: prev?.cups ?? null, toCups: next, rate: prev?.rate ?? TEA_RATE_PER_CUP, fromAmount: prev?.amount ?? null, toAmount: amount, note: null, by: actor.id, byName, at: now });
  await logChange(actor, { action: `tea.${action === "edit" ? "update" : action}`, entity: "tea", entityId: employeeId, changes: { [`tea cups ${month}`]: { from: prev?.cups ?? null, to: next }, [`tea expense ${month}`]: { from: prev?.amount ?? null, to: amount } } });
  return true;
}
