import "server-only";
import { ADMIN_ROLES, ATTENDANCE_BUILD_ROLES } from "@/lib/access";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AdvanceCut, type AdvancePayment, type AdvancePaymentLog, type PayrollRun } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { MAX_ADVANCE } from "@/lib/payroll";
import { advanceSchedule, cutOf, type AdvanceMonth } from "@/lib/advance-plan";
import { currentMonthIST, fmtRupees, monthLabel } from "@/lib/dates";
import { assertMonthOpen } from "./locks";
import { logChange } from "./audit";

/**
 * Advances, repaid in monthly cuts (see src/lib/advance-plan.ts).
 *   advance_payments: advance given per employee and month, with the cut per month the employee asked for.
 *   advance_cuts:     a month's cut chosen by Admin / Super Admin instead of the usual one (0 = skip the month).
 *   Payroll deducts each month's cut from the in-hand salary. A month sent for approval keeps the cuts it was frozen with.
 *   Every change also goes to advance_payment_log (kept permanently, for proof).
 */

async function cols() {
  const db = await getDb();
  return {
    db,
    adv: db.collection<AdvancePayment>(COLLECTIONS.advancePayments),
    cuts: db.collection<AdvanceCut>(COLLECTIONS.advanceCuts),
    log: db.collection<AdvancePaymentLog>(COLLECTIONS.advancePaymentLog),
  };
}

let ready: Promise<unknown> | null = null;
/** Indexes are made with the first save, so only reading payroll never changes the database. */
async function ensureIndexes({ adv, cuts, log }: Awaited<ReturnType<typeof cols>>) {
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.advancePayments] ?? []).map(([spec, opts]) => adv.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.advanceCuts] ?? []).map(([spec, opts]) => cuts.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.advancePaymentLog] ?? []).map(([spec, opts]) => log.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[advance] index setup failed:", e);
  });
  await ready;
}

/** Every employee's advance months (or one employee's), up to `upTo` (default: this month). */
async function schedules(f: { employeeId?: string; upTo?: string }) {
  const { db, adv, cuts } = await cols();
  const q = f.employeeId ? { employeeId: f.employeeId } : {};
  const [given, overrides, runs] = await Promise.all([
    adv.find(q, { projection: { employeeId: 1, month: 1, amount: 1, monthlyCut: 1 } }).toArray(),
    cuts.find(q, { projection: { employeeId: 1, month: 1, amount: 1 } }).toArray(),
    db.collection<PayrollRun>(COLLECTIONS.payrollRuns).find({ status: { $in: ["submitted", "approved", "paid"] }, advances: { $type: "object" } }, { projection: { advances: 1 } }).toArray(),
  ]);
  const upTo = [f.upTo, currentMonthIST()].filter(Boolean).sort().reverse()[0]!;
  const byEmp = new Map<string, typeof given>();
  for (const g of given) byEmp.set(g.employeeId, [...(byEmp.get(g.employeeId) ?? []), g]);
  const out = new Map<string, AdvanceMonth[]>();
  for (const [emp, list] of byEmp) {
    const ov = new Map(overrides.filter((o) => o.employeeId === emp).map((o) => [o.month, o.amount]));
    const fr = new Map(runs.map((r) => [r._id, r.advances?.[emp] ?? 0]));
    out.set(emp, advanceSchedule(list, ov, fr, upTo));
  }
  return out;
}

/** Advance cut per employee and month ("<employeeId>|<YYYY-MM>" -> rupees; months with no cut are left out). */
export async function advanceTotals(f: { months?: string[]; employeeId?: string }) {
  const upTo = f.months?.length ? [...f.months].sort().reverse()[0] : undefined;
  const all = await schedules({ employeeId: f.employeeId, upTo });
  const want = f.months ? new Set(f.months) : null;
  const map = new Map<string, number>();
  for (const [emp, months] of all) for (const m of months) if (m.cut > 0 && (!want || want.has(m.month))) map.set(`${emp}|${m.month}`, m.cut);
  return map;
}

/** One employee's advance still due after each month ("YYYY-MM" -> rupees), from the first advance up to this month. */
export async function advanceDueByMonth(employeeId: string) {
  const months = (await schedules({ employeeId })).get(employeeId) ?? [];
  return new Map(months.map((m) => [m.month, m.dueAfter]));
}

/** Months in which advances were given (for lists of months that have data). */
export async function advanceMonths(filter: Record<string, unknown> = {}) {
  const { adv } = await cols();
  return (await adv.distinct("month", filter)) as string[];
}

/** One employee's advance as the pop-up and the employee page show it, for `month`. */
export async function advanceStatus(employeeId: string, month: string) {
  const { adv } = await cols();
  const months = (await schedules({ employeeId, upTo: month })).get(employeeId) ?? [];
  const upToMonth = months.filter((m) => m.month <= month);
  const prev = upToMonth.filter((m) => m.month < month).at(-1);
  const here = upToMonth.find((m) => m.month === month) ?? null;
  const givenHere = await adv.findOne({ _id: `${employeeId}_${month}` }, { projection: { amount: 1, monthlyCut: 1 } });
  // The usual cut in force: from the latest advance given up to this month
  const planCut = here?.planCut ?? prev?.planCut ?? 0;
  const latest = months.at(-1);
  return {
    month,
    /** Advance given in this month, and the cut per month saved with it */
    givenThisMonth: givenHere?.amount ?? 0,
    monthlyCutThisMonth: givenHere ? cutOf(givenHere) : null,
    /** Due at the start of the month (before anything given this month) */
    dueAtStart: prev?.dueAfter ?? 0,
    /** Due this month before the cut */
    dueBefore: here?.dueBefore ?? prev?.dueAfter ?? 0,
    planCut,
    /** This month's cut: the usual one, or the one an admin chose */
    cut: here?.cut ?? 0,
    auto: here?.auto ?? 0,
    override: here?.override ?? null,
    frozen: here?.frozen !== null && here?.frozen !== undefined,
    dueAfter: here?.dueAfter ?? prev?.dueAfter ?? 0,
    /** Totals so far (up to this month) */
    totalGiven: upToMonth.reduce((s, m) => s + m.given, 0),
    totalCut: upToMonth.reduce((s, m) => s + m.cut, 0),
    /** Due today (after this month and every month up to now) */
    dueNow: latest?.dueAfter ?? 0,
    history: upToMonth.map((m) => ({ month: m.month, label: monthLabel(m.month), given: m.given, cut: m.cut, changed: m.override !== null && m.frozen === null, dueAfter: m.dueAfter })).reverse(),
  };
}
export type AdvanceStatus = Awaited<ReturnType<typeof advanceStatus>>;

async function employeeOf(db: Awaited<ReturnType<typeof getDb>>, employeeId: string) {
  const emp = await db.collection(COLLECTIONS.employees).findOne<{ empCode: string; name: string }>({ _id: employeeId as never }, { projection: { empCode: 1, name: 1 } });
  if (!emp) throw notFound("Employee");
  return emp;
}

function checkMonth(month: string) {
  if (month > currentMonthIST()) throw new ApiError(400, "An advance can't be entered for a future month");
}

/**
 * Advance given to an employee in a month, and the cut per month they asked for. Admin, Super Admin or Supervisor.
 * amount 0 / null removes the month's advance. A second advance in the same month is entered as the new total.
 */
export async function setAdvanceGiven(employeeId: string, month: string, amount: number | null, monthlyCut: number | null, actor: Actor): Promise<boolean> {
  if (!ATTENDANCE_BUILD_ROLES.includes(actor.role)) throw new ApiError(403, "Your role can't change an advance");
  if (amount !== null && (!Number.isInteger(amount) || amount < 0 || amount > MAX_ADVANCE)) throw new ApiError(400, `Advance must be whole rupees from 0 to ${MAX_ADVANCE}`);
  const next = amount ? amount : null;
  if (next !== null && (monthlyCut === null || !Number.isInteger(monthlyCut) || monthlyCut < 1 || monthlyCut > MAX_ADVANCE)) throw new ApiError(400, "Enter the cut per month in whole rupees (at least ₹1)");
  checkMonth(month);
  await assertMonthOpen(month);
  const c = await cols();
  const { db, adv, log } = c;
  const emp = await employeeOf(db, employeeId);
  const _id = `${employeeId}_${month}`;
  const prev = await adv.findOne({ _id });
  const prevCut = prev ? cutOf(prev) : null;
  const nextCut = next === null ? null : monthlyCut;
  if ((prev?.amount ?? null) === next && prevCut === nextCut) return false;

  await ensureIndexes(c);
  const now = new Date();
  const byName = actor.name || actor.email;
  if (next === null) await adv.deleteOne({ _id });
  else
    await adv.updateOne(
      { _id },
      {
        $set: { employeeId, empCode: emp.empCode, employeeName: emp.name, month, amount: next, monthlyCut: nextCut!, updatedBy: actor.id, updatedByName: byName, updatedAt: now },
        $setOnInsert: { createdBy: actor.id, createdByName: byName, createdAt: now },
      },
      { upsert: true },
    );
  const action = !prev ? "add" : next === null ? "delete" : "edit";
  await log.insertOne({ month, employeeId, empCode: emp.empCode, employeeName: emp.name, kind: "given", action, fromAmount: prev?.amount ?? null, toAmount: next, fromCut: prevCut, toCut: nextCut, by: actor.id, byName, at: now });
  await logChange(actor, {
    action: `advance.${action === "edit" ? "update" : action}`,
    entity: "advance",
    entityId: employeeId,
    changes: { [`advance given ${month}`]: { from: prev?.amount ?? null, to: next }, [`cut per month`]: { from: prevCut, to: nextCut } },
  });
  return true;
}

/**
 * Choose how much is cut from one month's salary instead of the usual cut (0 = skip this month). Admin and Super Admin only.
 * null goes back to the usual cut. Never more than what is due that month.
 */
export async function setAdvanceCut(employeeId: string, month: string, amount: number | null, actor: Actor): Promise<boolean> {
  if (!ADMIN_ROLES.includes(actor.role)) throw new ApiError(403, "Only Admin or Super Admin can change a month's advance cut");
  if (amount !== null && (!Number.isInteger(amount) || amount < 0 || amount > MAX_ADVANCE)) throw new ApiError(400, "The cut must be whole rupees");
  checkMonth(month);
  await assertMonthOpen(month);
  const c = await cols();
  const { db, cuts, log } = c;
  const emp = await employeeOf(db, employeeId);
  const st = await advanceStatus(employeeId, month);
  if (amount !== null && amount > st.dueBefore) throw new ApiError(400, `Only ${fmtRupees(st.dueBefore)} is due in ${monthLabel(month)}, so the cut can't be more than that`);
  const _id = `${employeeId}_${month}`;
  const prev = await cuts.findOne({ _id });
  // Choosing the usual cut again simply removes the change.
  const next = amount === null || amount === st.auto ? null : amount;
  if ((prev?.amount ?? null) === next) return false;

  await ensureIndexes(c);
  const now = new Date();
  const byName = actor.name || actor.email;
  if (next === null) await cuts.deleteOne({ _id });
  else await cuts.updateOne({ _id }, { $set: { employeeId, month, amount: next, updatedBy: actor.id, updatedByName: byName, updatedAt: now } }, { upsert: true });
  const action = !prev ? "add" : next === null ? "delete" : "edit";
  await log.insertOne({ month, employeeId, empCode: emp.empCode, employeeName: emp.name, kind: "cut", action, fromAmount: prev?.amount ?? null, toAmount: next, by: actor.id, byName, at: now });
  await logChange(actor, {
    action: `advance.${action === "edit" ? "update" : action}`,
    entity: "advance",
    entityId: employeeId,
    changes: { [`advance cut ${month}`]: { from: prev?.amount ?? st.auto, to: next ?? st.auto } },
  });
  return true;
}
