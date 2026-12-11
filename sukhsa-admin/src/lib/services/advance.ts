import "server-only";
import { ATTENDANCE_BUILD_ROLES } from "@/lib/access";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AdvancePayment, type AdvancePaymentLog } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { MAX_ADVANCE } from "@/lib/payroll";
import { assertMonthOpen } from "./locks";
import { logChange } from "./audit";

/**
 * Advance payment of a month, entered per employee in Fill attendance (next to the tea cups).
 *   Whole rupees: one record per employee per month, so it can never be deducted twice.
 *   Payroll deducts it from the in-hand salary as its own line (Net Payable itself is not changed).
 *   Every change also goes to advance_payment_log (kept permanently, for proof).
 */

async function cols() {
  const db = await getDb();
  return { db, adv: db.collection<AdvancePayment>(COLLECTIONS.advancePayments), log: db.collection<AdvancePaymentLog>(COLLECTIONS.advancePaymentLog) };
}

let ready: Promise<unknown> | null = null;
/** Indexes are made with the first save, so only reading payroll never changes the database. */
async function ensureIndexes({ adv, log }: Awaited<ReturnType<typeof cols>>) {
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.advancePayments] ?? []).map(([spec, opts]) => adv.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.advancePaymentLog] ?? []).map(([spec, opts]) => log.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[advance] index setup failed:", e);
  });
  await ready;
}

/** Advance per employee and month ("<employeeId>|<YYYY-MM>" -> rupees). */
export async function advanceTotals(f: { months?: string[]; employeeId?: string }) {
  const { adv } = await cols();
  const q: Record<string, unknown> = {};
  if (f.months) q.month = { $in: f.months };
  if (f.employeeId) q.employeeId = f.employeeId;
  const rows = await adv.find(q, { projection: { employeeId: 1, month: 1, amount: 1 } }).toArray();
  return new Map<string, number>(rows.map((r) => [`${r.employeeId}|${r.month}`, r.amount]));
}

/**
 * Set an employee's advance payment for a month (0 or null removes it). Admin, Super Admin or Supervisor; not in a locked month.
 * Returns true when something changed.
 */
export async function setAdvance(employeeId: string, month: string, amount: number | null, actor: Actor): Promise<boolean> {
  if (!ATTENDANCE_BUILD_ROLES.includes(actor.role)) throw new ApiError(403, "Your role can't change an advance payment");
  if (amount !== null && (!Number.isInteger(amount) || amount < 0 || amount > MAX_ADVANCE)) throw new ApiError(400, `Advance payment must be whole rupees from 0 to ${MAX_ADVANCE}`);
  await assertMonthOpen(month);
  const c = await cols();
  const { db, adv, log } = c;
  const emp = await db.collection(COLLECTIONS.employees).findOne<{ empCode: string; name: string }>({ _id: employeeId as never }, { projection: { empCode: 1, name: 1 } });
  if (!emp) throw notFound("Employee");
  const _id = `${employeeId}_${month}`;
  const prev = await adv.findOne({ _id });
  const next = amount ? amount : null;
  if ((prev?.amount ?? null) === next) return false;

  await ensureIndexes(c);
  const now = new Date();
  const byName = actor.name || actor.email;
  if (next === null) await adv.deleteOne({ _id });
  else
    await adv.updateOne(
      { _id },
      {
        $set: { employeeId, empCode: emp.empCode, employeeName: emp.name, month, amount: next, updatedBy: actor.id, updatedByName: byName, updatedAt: now },
        $setOnInsert: { createdBy: actor.id, createdByName: byName, createdAt: now },
      },
      { upsert: true },
    );
  const action = !prev ? "add" : next === null ? "delete" : "edit";
  await log.insertOne({ month, employeeId, empCode: emp.empCode, employeeName: emp.name, action, fromAmount: prev?.amount ?? null, toAmount: next, by: actor.id, byName, at: now });
  await logChange(actor, { action: `advance.${action === "edit" ? "update" : action}`, entity: "advance", entityId: employeeId, changes: { [`advance payment ${month}`]: { from: prev?.amount ?? null, to: next } } });
  return true;
}
