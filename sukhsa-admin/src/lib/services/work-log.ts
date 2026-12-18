import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type WorkLog, type WorkRow } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { DEPARTMENTS, DEPT_LABEL, MAX_HOURS_A_DAY, WORK_MANAGEMENT, WORK_TYPES, WORK_TYPE_LABEL, hasChakki, hasOption, noSize, rowCost, workFigures, workProblem } from "@/lib/work-log";
import { diff, logChange } from "./audit";

/**
 * Work Management (Sukhsa only): work done in one department on one day, one row per employee and operation.
 * Cost of a row = hours x hourly rate, rounded off to whole rupees. The rate is saved on each row (editing keeps the saved
 * rate while the employee stays on the entry), so a later pay change never alters saved work.
 */

const MAX_ROWS = 100;

export function assertEnabled() {
  if (!WORK_MANAGEMENT) throw new ApiError(404, "Work Management is not used in this company");
}

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const logs = db.collection<WorkLog>(COLLECTIONS.workLogs);
  ready ??= Promise.all((INDEXES[COLLECTIONS.workLogs] ?? []).map(([spec, opts]) => logs.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[work-log] index setup failed:", e);
  });
  await ready;
  return { db, logs };
}

// ---------- input ----------

export const workInput = z.object({
  date: z.string().regex(DATE_RE, "Choose the date"),
  department: z.enum(DEPARTMENTS, { error: "Choose the department" }),
  rows: z
    .array(
      z.object({
        employeeId: z.string().min(1, "Choose the employee"),
        operation: z.string().trim().min(1, "Choose the operation").max(60, "Operation is too long"),
        spareItem: z.string().trim().max(60).nullable().optional(),
        chakkiPart: z.string().trim().max(40).nullable().optional(),
        category: z.string().trim().nullable().optional(),
        size: z.string().trim().nullable().optional(),
        workType: z.enum(WORK_TYPES, { error: "Choose Normal or Theka" }).default("normal"),
        quantity: z.coerce.number({ error: "Enter the quantity" }).min(0, "Quantity can't be below 0").max(1_000_000, "Quantity is too large").transform((n) => Math.round(n * 100) / 100),
        hours: z.coerce.number({ error: "Enter the hours" }).positive("Hours must be more than 0").max(MAX_HOURS_A_DAY, "At most 24 hours").transform((n) => Math.round(n * 100) / 100),
      }),
    )
    .min(1, "Add at least one row of work")
    .max(MAX_ROWS, `At most ${MAX_ROWS} rows on one entry`),
  note: z.string().trim().max(300).nullable().optional(),
});
export type WorkInput = z.infer<typeof workInput>;

/** Turn the form into a saved entry. `before`: the entry being edited. */
async function build(input: WorkInput, before: WorkLog | null) {
  if (input.date > todayIST()) throw new ApiError(400, "Work can't be recorded for a future date");
  const dept = input.department;
  const ids = [...new Set(input.rows.map((r) => r.employeeId))];
  const db = await getDb();
  const people = await db.collection<Employee>(COLLECTIONS.employees).find({ _id: { $in: ids } }, { projection: { empCode: 1, name: 1, hourlyRate: 1, active: 1 } }).toArray();
  const byId = new Map(people.map((p) => [p._id, p]));
  const savedRate = new Map((before?.rows ?? []).map((r) => [r.employeeId, r.hourlyRate]));

  const rows = input.rows.map((r, n) => {
    const at = `Row ${n + 1}: `;
    const p = byId.get(r.employeeId);
    if (!p) throw new ApiError(400, `${at}this employee no longer exists`);
    if (!p.active && !savedRate.has(p._id)) throw new ApiError(400, `${at}${p.name} is no longer active`);
    const wrong = workProblem(dept, r);
    if (wrong) throw new ApiError(400, at + wrong);
    const spareItem = dept === "spares" && hasOption(r.operation) ? r.spareItem!.trim() : null;
    const sized = !noSize(dept, r.operation);
    const category = sized ? r.category! : null;
    const size = sized ? r.size! : null;
    return {
      employeeId: p._id,
      empCode: p.empCode,
      name: p.name,
      operation: r.operation,
      spareItem,
      chakkiPart: hasChakki(dept) ? r.chakkiPart! : null,
      category,
      size,
      workType: r.workType,
      quantity: r.quantity,
      hours: r.hours,
      hourlyRate: savedRate.get(p._id) ?? p.hourlyRate ?? 0,
    };
  });

  // One person can't work more than 24 hours on one entry, whatever the number of rows
  const hoursOf = new Map<string, number>();
  for (const r of rows) hoursOf.set(r.employeeId, (hoursOf.get(r.employeeId) ?? 0) + r.hours);
  for (const [id, h] of hoursOf) if (h > MAX_HOURS_A_DAY) throw new ApiError(400, `${byId.get(id)!.name} has ${h} hours in total. One day has at most ${MAX_HOURS_A_DAY}.`);

  const f = workFigures(rows);
  const saved: WorkRow[] = rows.map((r, i) => ({ ...r, cost: f.costs[i]! }));
  return { date: input.date, month: input.date.slice(0, 7), department: dept, rows: saved, totalQty: f.totalQty, totalHours: f.totalHours, totalCost: f.totalCost, note: input.note || null };
}

/** Rows saved before cost was added work it out from their saved rate. */
export const costOf = (r: WorkRow) => r.cost ?? rowCost(r.hours, r.hourlyRate);
export const totalCostOf = (w: WorkLog) => w.totalCost ?? w.rows.reduce((s, r) => s + costOf(r), 0);
const rowText = (r: WorkRow) => `${r.name}: ${r.operation}${r.spareItem ? ` ${r.spareItem}` : ""}${r.chakkiPart ? ` (${r.chakkiPart})` : ""}${r.size ? ` ${r.size} ${r.category}` : ""} × ${r.quantity}, ${r.hours}h × ₹${r.hourlyRate} = ₹${costOf(r)}, ${WORK_TYPE_LABEL[r.workType ?? "normal"]}`;
const auditView = (w: WorkLog) => ({
  date: w.date,
  department: DEPT_LABEL[w.department],
  work: w.rows.map(rowText).join("; "),
  "total quantity": w.totalQty,
  "total hours": w.totalHours,
  "total cost": totalCostOf(w),
  note: w.note,
});

function oid(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Work entry");
  return new ObjectId(id);
}

export async function listWork(f: { month?: string } = {}) {
  assertEnabled();
  const { logs } = await cols();
  return logs.find(f.month ? { month: f.month } : {}).sort({ date: -1, createdAt: -1 }).toArray();
}

export async function getWork(id: string) {
  assertEnabled();
  const { logs } = await cols();
  const w = await logs.findOne({ _id: oid(id) });
  if (!w) throw notFound("Work entry");
  return w;
}

export async function createWork(input: WorkInput, actor: Actor) {
  assertEnabled();
  const { logs } = await cols();
  const now = new Date();
  const doc: WorkLog = { ...(await build(input, null)), createdBy: actor.email, createdByName: actor.name || actor.email, createdAt: now, updatedAt: now };
  doc._id = (await logs.insertOne(doc)).insertedId;
  await logChange(actor, { action: "worklog.add", entity: "worklog", entityId: String(doc._id), changes: diff(null, auditView(doc)) });
  return doc;
}

/** Many departments filled on one Add Work page, saved together. */
export const workEntries = z.object({ entries: z.array(workInput).min(1, "Add at least one row of work").max(DEPARTMENTS.length) });

/**
 * Save the work of several departments in one go (one entry per department). Everything is checked first, so either
 * all of it is saved or none of it. One employee's hours over all the departments still can't pass 24.
 */
export async function createWorkMany(inputs: WorkInput[], actor: Actor) {
  assertEnabled();
  if (new Set(inputs.map((i) => i.department)).size !== inputs.length) throw new ApiError(400, "Each department can come only once");
  if (new Set(inputs.map((i) => i.date)).size > 1) throw new ApiError(400, "All the work must be for the same date");
  const built = [];
  for (const input of inputs) {
    try {
      built.push(await build(input, null));
    } catch (e) {
      if (e instanceof ApiError && inputs.length > 1) throw new ApiError(e.status, `${DEPT_LABEL[input.department]} · ${e.message}`);
      throw e;
    }
  }
  const hours = new Map<string, { name: string; h: number }>();
  for (const r of built.flatMap((b) => b.rows)) hours.set(r.employeeId, { name: r.name, h: (hours.get(r.employeeId)?.h ?? 0) + r.hours });
  for (const { name, h } of hours.values()) if (h > MAX_HOURS_A_DAY) throw new ApiError(400, `${name} has ${h} hours in total over all departments. One day has at most ${MAX_HOURS_A_DAY}.`);

  const { logs } = await cols();
  const now = new Date();
  const docs: WorkLog[] = built.map((b) => ({ ...b, createdBy: actor.email, createdByName: actor.name || actor.email, createdAt: now, updatedAt: now }));
  const res = await logs.insertMany(docs);
  docs.forEach((d, i) => (d._id = res.insertedIds[i]));
  for (const d of docs) await logChange(actor, { action: "worklog.add", entity: "worklog", entityId: String(d._id), changes: diff(null, auditView(d)) });
  return docs;
}

export async function updateWork(id: string, input: WorkInput, actor: Actor) {
  assertEnabled();
  const { logs } = await cols();
  const before = await logs.findOne({ _id: oid(id) });
  if (!before) throw notFound("Work entry");
  const next = await build(input, before);
  const after = await logs.findOneAndUpdate({ _id: before._id }, { $set: { ...next, updatedAt: new Date(), updatedBy: actor.email } }, { returnDocument: "after" });
  await logChange(actor, { action: "worklog.update", entity: "worklog", entityId: id, changes: diff(auditView(before), auditView(after!)) });
  return after!;
}

export async function deleteWork(id: string, actor: Actor) {
  assertEnabled();
  const { logs } = await cols();
  const before = await logs.findOneAndDelete({ _id: oid(id) });
  if (!before) throw notFound("Work entry");
  await logChange(actor, { action: "worklog.delete", entity: "worklog", entityId: id, changes: diff(auditView(before), null) });
  return { ok: true };
}

export function workView(w: WorkLog) {
  return {
    id: String(w._id),
    date: w.date,
    month: w.month,
    department: w.department,
    rows: w.rows.map((r) => ({ employeeId: r.employeeId, empCode: r.empCode, name: r.name, operation: r.operation, spareItem: r.spareItem ?? null, chakkiPart: r.chakkiPart, category: r.category, size: r.size, workType: r.workType ?? "normal", quantity: r.quantity, hours: r.hours, hourlyRate: r.hourlyRate, cost: costOf(r) })),
    totalQty: w.totalQty,
    totalHours: w.totalHours,
    totalCost: totalCostOf(w),
    note: w.note,
    createdByName: w.createdByName,
  };
}
export type WorkView = ReturnType<typeof workView>;
