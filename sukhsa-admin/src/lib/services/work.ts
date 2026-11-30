import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type User, type WorkTask } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { diff, logChange } from "./audit";

/**
 * Work allotment: a simple production plan.
 *   Any supervisor gives any active employee work (type + quantity/details) for a date: today or any day ahead.
 *   No times. An employee can have several pieces of work on the same day.
 *   The supervisor who gave it marks it done with a remark; they can edit or delete their own entries.
 *   Admin / CEO can see, edit, mark done and delete everything.
 * Separate from attendance and payroll: nothing here changes hours or pay.
 */

const date = z.string().regex(DATE_RE, "Choose a date");
const task = z.string().trim().min(2, "Write the work type").max(120);
const quantity = z.string().trim().max(200);

export const assignInput = z.object({
  employeeId: z.string().min(1, "Choose an employee"),
  task,
  quantity: quantity.optional(),
  date,
});

export const workPatch = z.object({
  task: task.optional(),
  quantity: quantity.nullable().optional(),
  date: date.optional(),
  /** "planned" reopens done work. */
  status: z.enum(["planned", "done"]).optional(),
  remark: z.string().trim().max(500).nullable().optional(),
});

export const doneInput = z.object({ remark: z.string().trim().min(1, "Write a remark").max(500) });

const ADMINS = new Set(["admin", "super_admin"]);

let ready: Promise<unknown> | null = null;
/** The collection; indexes are created (and old timer-era ones dropped) once per server start. */
async function col() {
  const db = await getDb();
  const c = db.collection<WorkTask>(COLLECTIONS.workTasks);
  ready ??= (async () => {
    const have = new Set((await c.indexes().catch(() => [])).map((i) => i.name));
    for (const old of ["one_running_task", "employee_history", "day"]) if (have.has(old)) await c.dropIndex(old);
    for (const [spec, opts] of INDEXES[COLLECTIONS.workTasks] ?? []) await c.createIndex(spec, opts);
  })().catch((e) => {
    ready = null;
    console.error("[work] index setup failed:", e);
  });
  await ready;
  return c;
}

function oid(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Work");
  return new ObjectId(id);
}

async function personName(actor: Actor) {
  if (actor.name) return actor.name;
  const db = await getDb();
  const u = await db.collection<User>(COLLECTIONS.users).findOne({ _id: actor.id }, { projection: { displayName: 1, email: 1 } });
  return u?.displayName || u?.email || actor.email;
}

/** Supervisors plan today or ahead; Admin / CEO may correct any date. */
function checkDate(d: string, actor: Actor) {
  if (!ADMINS.has(actor.role) && d < todayIST()) throw new ApiError(400, "Choose today or a later date");
}

/** A supervisor may change only the work they gave; Admin / CEO may change any. */
function canChange(t: WorkTask, actor: Actor) {
  if (ADMINS.has(actor.role)) return;
  if (t.supervisorId !== actor.id) throw new ApiError(403, `${t.supervisorName} gave this work. Only they (or Admin) can change it.`);
}

export async function assignWork(input: z.infer<typeof assignInput>, actor: Actor) {
  if (actor.role !== "supervisor") throw new ApiError(403, "Only supervisors allot work");
  checkDate(input.date, actor);
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId, active: true });
  if (!emp) throw new ApiError(404, "This employee is not active");
  const now = new Date();
  const doc: WorkTask = {
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    supervisorId: actor.id,
    supervisorName: await personName(actor),
    task: input.task,
    quantity: input.quantity || null,
    date: input.date,
    status: "planned",
    doneAt: null,
    remark: null,
    createdBy: actor.email,
    createdAt: now,
    updatedAt: now,
  };
  const res = await (await col()).insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, { action: "work.assign", entity: "work", entityId: String(doc._id), changes: diff(null, { employee: emp.empCode, task: doc.task, quantity: doc.quantity, date: doc.date }) });
  return doc;
}

export async function updateWork(id: string, patch: z.infer<typeof workPatch>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  const set: Partial<WorkTask> = { updatedAt: new Date(), updatedBy: actor.email };
  if (patch.task !== undefined) set.task = patch.task;
  if (patch.quantity !== undefined) set.quantity = patch.quantity || null;
  if (patch.date !== undefined && patch.date !== t.date) {
    checkDate(patch.date, actor);
    set.date = patch.date;
  }
  if (patch.remark !== undefined) set.remark = patch.remark || null;
  if (patch.status === "planned" && t.status === "done") Object.assign(set, { status: "planned", doneAt: null });
  if (patch.status === "done" && t.status !== "done") Object.assign(set, { status: "done", doneAt: new Date() });
  await tasks.updateOne({ _id: t._id }, { $set: set });
  const after = { ...t, ...set };
  await logChange(actor, { action: "work.update", entity: "work", entityId: id, changes: diff(t, after) });
  return after;
}

export async function markDone(id: string, input: z.infer<typeof doneInput>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  if (t.status === "done") throw new ApiError(409, "This work is already marked done");
  const set = { status: "done" as const, doneAt: new Date(), remark: input.remark, updatedAt: new Date(), updatedBy: actor.email };
  await tasks.updateOne({ _id: t._id }, { $set: set });
  await logChange(actor, { action: "work.done", entity: "work", entityId: id, changes: diff({ status: t.status }, { status: "done", remark: input.remark }) });
  return { ...t, ...set };
}

export async function deleteWork(id: string, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  await tasks.deleteOne({ _id: t._id });
  await logChange(actor, { action: "work.delete", entity: "work", entityId: id, changes: diff({ employee: t.empCode, task: t.task, date: t.date, status: t.status }, null) });
  return { deleted: true };
}

export interface WorkFilter {
  supervisorId?: string;
  employeeId?: string;
  date?: string;
  /** inclusive range */
  from?: string;
  to?: string;
  status?: "planned" | "done";
  limit?: number;
}

export async function listWork(f: WorkFilter) {
  const q: Record<string, unknown> = {};
  if (f.supervisorId) q.supervisorId = f.supervisorId;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.date) q.date = f.date;
  else if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
  if (f.status) q.status = f.status;
  return (await col()).find(q).sort({ date: 1, empCode: 1, createdAt: 1 }).limit(Math.min(f.limit ?? 300, 1000)).toArray();
}

/** Plain JSON for the browser. */
export function workView(t: WorkTask) {
  return {
    id: String(t._id),
    employeeId: t.employeeId,
    empCode: t.empCode,
    employeeName: t.employeeName,
    supervisorId: t.supervisorId,
    supervisorName: t.supervisorName,
    task: t.task,
    quantity: t.quantity ?? null,
    date: t.date,
    status: t.status === "done" ? ("done" as const) : ("planned" as const),
    remark: t.remark ?? null,
  };
}
export type WorkView = ReturnType<typeof workView>;
