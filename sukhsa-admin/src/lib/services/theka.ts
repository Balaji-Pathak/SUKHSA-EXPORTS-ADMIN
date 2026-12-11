import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AttendanceRecord, type Employee, type ThekaEntry, type ThekaOperation } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, MONTH_RE, currentMonthIST, dayLabel, monthLabel, todayIST } from "@/lib/dates";
import { assertMonthOpen } from "./locks";
import { diff, logChange } from "./audit";
import { rateChoices } from "@/lib/theka-rates";

/**
 * Theka (contract) work.
 *   Operations: each has a per-piece rate (e.g. GLASS ₹4.50). Supervisors add new ones; Admin / CEO change rates.
 *   Entries: employee + operation + pieces (+ Theka hours), for one day or for a whole month at once.
 *     Contract pay = pieces x the operation's rate, saved on the entry (a later rate change never alters it).
 *     Theka hours are taken out of the employee's hourly-paid hours in payroll, once, for the month.
 *
 * One source of truth for a month's Theka hours: if an employee has any Theka entries in a month, their total is
 * that month's Theka; only months without entries use the older single "Theka hours" number. Never both.
 */

const ADMINS = new Set(["admin", "super_admin"]);
const STAFF = new Set(["admin", "super_admin", "supervisor"]);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toUpperCase();

// ---------- collections ----------

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const ops = db.collection<ThekaOperation>(COLLECTIONS.thekaOperations);
  const entries = db.collection<ThekaEntry>(COLLECTIONS.thekaEntries);
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.thekaOperations] ?? []).map(([spec, opts]) => ops.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.thekaEntries] ?? []).map(([spec, opts]) => entries.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[theka] index setup failed:", e);
  });
  await ready;
  return { db, ops, entries };
}

function oid(id: string, what: string) {
  if (!ObjectId.isValid(id)) throw notFound(what);
  return new ObjectId(id);
}

function requireStaff(actor: Actor) {
  if (!STAFF.has(actor.role)) throw new ApiError(403, "Only supervisors, Admin or the CEO can manage Theka work");
}

// ---------- operations ----------

const opName = z
  .string({ message: "Write the operation name" })
  .trim()
  .min(2, "Write the operation name")
  .max(80)
  // The price is its own field: keep it out of the name (no "₹2", "Rs 2", "2/piece").
  .refine((s) => !/₹|\brs\.?\s*\d|\d\s*\/\s*(pc|pcs|piece)|per\s*piece/i.test(s), "Write only the operation name; the price per piece has its own field");
const opRate = z.coerce.number({ message: "Enter the rate per piece" }).positive("Rate must be more than 0").max(100000).transform(round2);

export const operationInput = z.object({ name: opName, rate: opRate });
export const operationPatch = z.object({ name: opName.optional(), rate: opRate.optional(), active: z.boolean().optional() });

export async function listOperations(opts: { includeInactive?: boolean } = {}) {
  const { ops } = await cols();
  return ops.find(opts.includeInactive ? {} : { active: true }).sort({ nameKey: 1 }).toArray();
}

/** Supervisors, Admin and the CEO can add an operation (name + rate). */
export async function createOperation(input: z.infer<typeof operationInput>, actor: Actor) {
  requireStaff(actor);
  const { ops } = await cols();
  const now = new Date();
  const doc: ThekaOperation = { name: input.name.replace(/\s+/g, " "), nameKey: keyOf(input.name), rate: input.rate, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
  const res = await ops.insertOne(doc).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${doc.name}" is already in the operation list`);
    throw e;
  });
  doc._id = res.insertedId;
  await logChange(actor, { action: "theka.operation_add", entity: "theka", entityId: String(doc._id), changes: diff(null, { operation: doc.name, rate: doc.rate }) });
  return doc;
}

/** Only Admin / CEO change an operation's name, rate or availability. Saved entries keep their own rate. */
export async function updateOperation(id: string, patch: z.infer<typeof operationPatch>, actor: Actor) {
  if (!ADMINS.has(actor.role)) throw new ApiError(403, "Only Admin or the CEO can change an operation or its rate");
  const { ops } = await cols();
  const before = await ops.findOne({ _id: oid(id, "Operation") });
  if (!before) throw notFound("Operation");
  const set: Partial<ThekaOperation> = { updatedAt: new Date(), updatedBy: actor.email };
  if (patch.name !== undefined) Object.assign(set, { name: patch.name.replace(/\s+/g, " "), nameKey: keyOf(patch.name) });
  if (patch.rate !== undefined) set.rate = patch.rate;
  if (patch.active !== undefined) set.active = patch.active;
  await ops.updateOne({ _id: before._id }, { $set: set }).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${patch.name}" is already in the operation list`);
    throw e;
  });
  const after = { ...before, ...set };
  await logChange(actor, { action: "theka.operation_update", entity: "theka", entityId: id, changes: diff({ operation: before.name, rate: before.rate, active: before.active }, { operation: after.name, rate: after.rate, active: after.active }) });
  return after;
}

// ---------- entries ----------

export const entryInput = z
  .object({
    employeeId: z.string().min(1, "Choose an employee"),
    /** "day": one date; "month": a whole past (or current) month at once */
    kind: z.enum(["day", "month"]),
    date: z.string().regex(DATE_RE, "Choose a date").optional(),
    month: z.string().regex(MONTH_RE, "Choose a month").optional(),
    operationId: z.string().min(1, "Choose an operation"),
    pieces: z.coerce.number({ message: "Enter the number of pieces" }).positive("Pieces must be more than 0").max(10_000_000).transform(round2),
    /** Theka hours (0 if the pieces were made outside working hours) */
    hours: z.coerce.number({ message: "Enter the Theka hours" }).min(0).max(744).transform(round2),
    /** Price per piece picked in the form, for operations with more than one rate (see theka-rates.ts). */
    rate: z.coerce.number().positive().max(100000).transform(round2).optional(),
    note: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "day") {
      if (!v.date) ctx.addIssue({ code: "custom", path: ["date"], message: "Choose a date" });
      else if (v.date > todayIST()) ctx.addIssue({ code: "custom", path: ["date"], message: "Theka work can't be recorded for a future date" });
      if (v.hours > 24) ctx.addIssue({ code: "custom", path: ["hours"], message: "A day has at most 24 hours" });
    } else {
      if (!v.month) ctx.addIssue({ code: "custom", path: ["month"], message: "Choose a month" });
      else if (v.month > currentMonthIST()) ctx.addIssue({ code: "custom", path: ["month"], message: "Theka work can't be recorded for a future month" });
    }
  });
export type EntryInput = z.infer<typeof entryInput>;

export interface EntryFilter {
  month?: string;
  employeeId?: string;
  operationId?: string;
}

export async function listEntries(f: EntryFilter) {
  const { entries } = await cols();
  const q: Record<string, unknown> = {};
  if (f.month) q.month = f.month;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.operationId) q.operationId = f.operationId;
  return entries.find(q).sort({ month: -1, empCode: 1, date: 1, operationName: 1 }).limit(5000).toArray();
}

/**
 * Theka hours must fit inside the hours actually worked:
 *   day entry   -> all Theka hours that day <= that day's completed attendance;
 *   any entry   -> all Theka hours that month <= the month's working hours.
 */
async function checkHours(db: Awaited<ReturnType<typeof cols>>["db"], entries: Awaited<ReturnType<typeof cols>>["entries"], emp: Employee, month: string, date: string | null, minutes: number, skipId?: ObjectId) {
  if (minutes === 0) return;
  const att = db.collection<AttendanceRecord>(COLLECTIONS.attendance);
  const others = { employeeId: emp._id, ...(skipId ? { _id: { $ne: skipId } } : {}) };
  const sumOf = async (q: Record<string, unknown>) =>
    (await entries.aggregate<{ m: number }>([{ $match: { ...others, ...q } }, { $group: { _id: null, m: { $sum: "$thekaMinutes" } } }]).toArray())[0]?.m ?? 0;
  const h = (m: number) => `${round2(m / 60)}h`;

  const [dayRec, monthRecs, dayOthers, monthOthers] = await Promise.all([
    date ? att.findOne({ employeeId: emp._id, date }, { projection: { calc: 1, outTime: 1 } }) : null,
    att.find({ employeeId: emp._id, month }, { projection: { calc: 1 } }).toArray(),
    date ? sumOf({ date }) : 0,
    sumOf({ month }),
  ]);
  if (date) {
    const worked = dayRec?.calc?.netMinutes ?? 0;
    if (!dayRec?.calc) throw new ApiError(400, `${emp.name} has no completed attendance on ${dayLabel(date)}. Record the attendance first, or enter 0 Theka hours.`);
    if (dayOthers + minutes > worked) {
      throw new ApiError(400, `${emp.name} worked ${h(worked)} on ${dayLabel(date)}${dayOthers ? ` and already has ${h(dayOthers)} of Theka that day` : ""}. Theka hours can't be more than the hours worked.`);
    }
  }
  const monthWorked = monthRecs.reduce((s, r) => s + (r.calc?.netMinutes ?? 0), 0);
  if (monthOthers + minutes > monthWorked) {
    throw new ApiError(400, `${emp.name} worked ${h(monthWorked)} in ${monthLabel(month)}${monthOthers ? ` and already has ${h(monthOthers)} of Theka` : ""}. Theka hours can't be more than the hours worked.`);
  }
}

/** Build the stored entry from the form, with the operation's current rate. */
async function resolve(input: EntryInput) {
  const { db, ops } = await cols();
  const [emp, op] = await Promise.all([
    db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId }),
    ops.findOne({ _id: oid(input.operationId, "Operation") }),
  ]);
  if (!emp) throw notFound("Employee");
  if (!op) throw notFound("Operation");
  const date = input.kind === "day" ? input.date! : null;
  const month = date ? date.slice(0, 7) : input.month!;
  return { emp, op, date, month };
}

/** The rate to save: the one picked (it must be one of the operation's choices), else the default. */
function pickRate(op: ThekaOperation, picked: number | undefined, fallback: number, alsoAllowed?: number) {
  if (picked === undefined) return fallback;
  const ok = [...rateChoices(op.name, op.rate), ...(alsoAllowed !== undefined ? [alsoAllowed] : [])];
  if (!ok.includes(picked)) throw new ApiError(400, `${op.name} can be paid at ${ok.map((r) => `₹${r}`).join(" or ")} a piece.`);
  return picked;
}

export async function createEntry(input: EntryInput, actor: Actor) {
  requireStaff(actor);
  const { db, entries } = await cols();
  const { emp, op, date, month } = await resolve(input);
  if (!op.active) throw new ApiError(400, `"${op.name}" is no longer in use. Choose another operation.`);
  await assertMonthOpen(month);
  const thekaMinutes = Math.round(input.hours * 60);
  await checkHours(db, entries, emp, month, date, thekaMinutes);
  const rate = pickRate(op, input.rate, op.rate);
  const now = new Date();
  const doc: ThekaEntry = {
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    month,
    date,
    operationId: String(op._id),
    operationName: op.name,
    rate,
    pieces: input.pieces,
    amount: round2(input.pieces * rate),
    thekaMinutes,
    note: input.note || null,
    createdBy: actor.email,
    createdByName: actor.name || actor.email,
    createdAt: now,
    updatedAt: now,
  };
  const res = await entries.insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, {
    action: "theka.entry_add",
    entity: "theka",
    entityId: emp._id,
    changes: diff(null, { when: date ?? `${month} (whole month)`, operation: op.name, pieces: doc.pieces, rate: doc.rate, amount: doc.amount, hours: input.hours }),
  });
  return doc;
}

export async function updateEntry(id: string, input: EntryInput, actor: Actor) {
  requireStaff(actor);
  const { db, entries } = await cols();
  const before = await entries.findOne({ _id: oid(id, "Theka entry") });
  if (!before) throw notFound("Theka entry");
  await assertMonthOpen(before.month);
  const { emp, op, date, month } = await resolve(input);
  if (month !== before.month) await assertMonthOpen(month);
  // Same operation keeps the rate it was saved with (unless another choice is picked); a different operation takes its current rate.
  const sameOp = String(op._id) === before.operationId;
  if (!sameOp && !op.active) throw new ApiError(400, `"${op.name}" is no longer in use. Choose another operation.`);
  const rate = pickRate(op, input.rate, sameOp ? before.rate : op.rate, sameOp ? before.rate : undefined);
  const thekaMinutes = Math.round(input.hours * 60);
  await checkHours(db, entries, emp, month, date, thekaMinutes, before._id);
  const set: Partial<ThekaEntry> = {
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    month,
    date,
    operationId: String(op._id),
    operationName: sameOp ? before.operationName : op.name,
    rate,
    pieces: input.pieces,
    amount: round2(input.pieces * rate),
    thekaMinutes,
    note: input.note || null,
    updatedAt: new Date(),
    updatedBy: actor.email,
  };
  await entries.updateOne({ _id: before._id }, { $set: set });
  const view = (e: Partial<ThekaEntry>) => ({ employee: e.empCode, when: e.date ?? `${e.month} (whole month)`, operation: e.operationName, pieces: e.pieces, rate: e.rate, amount: e.amount, hours: round2((e.thekaMinutes ?? 0) / 60) });
  await logChange(actor, { action: "theka.entry_update", entity: "theka", entityId: emp._id, changes: diff(view(before), view({ ...before, ...set })) });
  return { ...before, ...set };
}

/** Whose entry this is and its month (null if it doesn't exist), e.g. to refresh those Google Sheets after a change. */
export async function entryRef(id: string): Promise<{ employeeId: string; month: string } | null> {
  if (!ObjectId.isValid(id)) return null;
  const { entries } = await cols();
  const e = await entries.findOne({ _id: new ObjectId(id) }, { projection: { employeeId: 1, month: 1 } });
  return e && { employeeId: e.employeeId, month: e.month };
}

export async function deleteEntry(id: string, actor: Actor) {
  requireStaff(actor);
  const { entries } = await cols();
  const e = await entries.findOne({ _id: oid(id, "Theka entry") });
  if (!e) throw notFound("Theka entry");
  await assertMonthOpen(e.month);
  await entries.deleteOne({ _id: e._id });
  await logChange(actor, {
    action: "theka.entry_delete",
    entity: "theka",
    entityId: e.employeeId,
    changes: diff({ when: e.date ?? `${e.month} (whole month)`, operation: e.operationName, pieces: e.pieces, amount: e.amount, hours: round2(e.thekaMinutes / 60) }, null),
  });
  return { deleted: true };
}

// ---------- totals for payroll ----------

export interface ThekaTotal {
  minutes: number;
  amount: number;
  entries: number;
}

/** Theka hours and contract pay per employee and month, from the entries ("<employeeId>|<YYYY-MM>" -> totals). */
export async function thekaTotals(f: { months?: string[]; employeeId?: string }) {
  const { entries } = await cols();
  const match: Record<string, unknown> = {};
  if (f.months) match.month = { $in: f.months };
  if (f.employeeId) match.employeeId = f.employeeId;
  const rows = await entries
    .aggregate<{ _id: { e: string; m: string }; minutes: number; amount: number; n: number }>([
      { $match: match },
      { $group: { _id: { e: "$employeeId", m: "$month" }, minutes: { $sum: "$thekaMinutes" }, amount: { $sum: "$amount" }, n: { $sum: 1 } } },
    ])
    .toArray();
  return new Map<string, ThekaTotal>(rows.map((r) => [`${r._id.e}|${r._id.m}`, { minutes: r.minutes, amount: round2(r.amount), entries: r.n }]));
}

/** One month of Theka work for the overview: pieces, pay, people, and the biggest operations by pay. */
export async function thekaMonthSummary(month: string) {
  const { entries } = await cols();
  const [r] = await entries
    .aggregate<{ all: { pieces: number; amount: number; entries: number }[]; people: { n: number }[]; ops: { _id: string; pieces: number; amount: number }[] }>([
      { $match: { month } },
      {
        $facet: {
          all: [{ $group: { _id: null, pieces: { $sum: "$pieces" }, amount: { $sum: "$amount" }, entries: { $sum: 1 } } }],
          people: [{ $group: { _id: "$employeeId" } }, { $count: "n" }],
          ops: [{ $group: { _id: "$operationName", pieces: { $sum: "$pieces" }, amount: { $sum: "$amount" } } }, { $sort: { amount: -1 } }, { $limit: 4 }],
        },
      },
    ])
    .toArray();
  const all = r?.all[0];
  return {
    pieces: all?.pieces ?? 0,
    amount: round2(all?.amount ?? 0),
    entries: all?.entries ?? 0,
    employees: r?.people[0]?.n ?? 0,
    topOperations: (r?.ops ?? []).map((o) => ({ name: o._id, pieces: o.pieces, amount: round2(o.amount) })),
  };
}

/**
 * The month's Theka for payroll: the entries' total when the employee has any entries that month,
 * otherwise the older single "Theka hours" number. Never both, so Theka is never taken off twice.
 */
export function effectiveTheka(total: ThekaTotal | undefined, manualMinutes: number | undefined) {
  if (total && total.entries > 0) return { minutes: total.minutes, contractPay: total.amount, fromEntries: true };
  return { minutes: manualMinutes ?? 0, contractPay: 0, fromEntries: false };
}

/** Theka minutes per employee per day, from day entries ("<employeeId>|<YYYY-MM-DD>" -> minutes). */
export async function thekaByDay(f: { month?: string; employeeId?: string }) {
  const { entries } = await cols();
  const match: Record<string, unknown> = { date: { $ne: null }, thekaMinutes: { $gt: 0 } };
  if (f.month) match.month = f.month;
  if (f.employeeId) match.employeeId = f.employeeId;
  const rows = await entries.aggregate<{ _id: { e: string; d: string }; m: number }>([{ $match: match }, { $group: { _id: { e: "$employeeId", d: "$date" }, m: { $sum: "$thekaMinutes" } } }]).toArray();
  return new Map(rows.map((r) => [`${r._id.e}|${r._id.d}`, r.m]));
}

/**
 * Attendance changes must leave room for Theka work already recorded: a day's worked hours can't drop below
 * that day's Theka hours, and the month's worked hours can't drop below the month's Theka hours.
 * `changes`: date -> the day's new worked minutes (0 when the day is removed or has no Out yet).
 */
export async function assertAttendanceKeepsTheka(employeeId: string, month: string, changes: Map<string, number>) {
  if (!changes.size) return;
  const { db, entries } = await cols();
  const [byDay, monthTheka, recs] = await Promise.all([
    thekaByDay({ month, employeeId }),
    entries.aggregate<{ m: number }>([{ $match: { employeeId, month } }, { $group: { _id: null, m: { $sum: "$thekaMinutes" } } }]).toArray(),
    db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ employeeId, month }, { projection: { date: 1, calc: 1 } }).toArray(),
  ]);
  const h = (m: number) => `${round2(m / 60)}h`;
  for (const [date, net] of changes) {
    const th = byDay.get(`${employeeId}|${date}`) ?? 0;
    if (th > net) {
      throw new ApiError(400, `${dayLabel(date)} has ${h(th)} of Theka work, so its worked hours can't go below that. Change or delete that Theka work first (Theka work page).`);
    }
  }
  const total = monthTheka[0]?.m ?? 0;
  if (!total) return;
  const worked = new Map(recs.map((r) => [r.date, r.calc?.netMinutes ?? 0]));
  for (const [date, net] of changes) worked.set(date, net);
  const monthWorked = [...worked.values()].reduce((s, m) => s + m, 0);
  if (monthWorked < total) {
    throw new ApiError(400, `${monthLabel(month)} has ${h(total)} of Theka work, so the month's worked hours can't go below that. Change the Theka work first (Theka work page).`);
  }
}

// ---------- plain JSON for the browser ----------

export function operationView(o: ThekaOperation) {
  return { id: String(o._id), name: o.name, rate: o.rate, active: o.active };
}
export type OperationView = ReturnType<typeof operationView>;

export function entryView(e: ThekaEntry) {
  return {
    id: String(e._id),
    employeeId: e.employeeId,
    empCode: e.empCode,
    employeeName: e.employeeName,
    month: e.month,
    date: e.date,
    operationId: e.operationId,
    operationName: e.operationName,
    rate: e.rate,
    pieces: e.pieces,
    amount: e.amount,
    hours: round2(e.thekaMinutes / 60),
    note: e.note,
    createdByName: e.createdByName,
  };
}
export type EntryView = ReturnType<typeof entryView>;
