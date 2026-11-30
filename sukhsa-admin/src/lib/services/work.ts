import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type User, type WorkResult, type WorkTask } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, TIME_RE, istMoment, todayIST } from "@/lib/dates";
import { diff, logChange } from "./audit";

/**
 * Work allotment. A supervisor gives a worker in their team a task with a time limit.
 * While it runs the worker shows as "Working". The supervisor marks it done with a remark,
 * and the result is worked out from the finish time:
 *   finished more than 5 min before due  -> Done within time (X early)
 *   within 5 min of due                  -> Done on time
 *   more than 5 min after due            -> Done X late
 * Admin and CEO can see, edit and delete every task.
 */

/** Minutes either side of the due time that still count as "on time". */
export const ON_TIME_WINDOW_MIN = 5;

export function judge(dueAt: Date, doneAt: Date): { result: WorkResult; diffMin: number } {
  const diffMin = Math.round((doneAt.getTime() - dueAt.getTime()) / 60000);
  const result: WorkResult = diffMin < -ON_TIME_WINDOW_MIN ? "early" : diffMin > ON_TIME_WINDOW_MIN ? "late" : "on_time";
  return { result, diffMin };
}

const minutes = z.coerce.number().int().min(5, "At least 5 minutes").max(24 * 60, "At most 24 hours");
const date = z.string().regex(DATE_RE, "Date must be YYYY-MM-DD");
const time = z.string().regex(TIME_RE, "Time must be HH:MM");

export const assignInput = z.object({
  employeeId: z.string().min(1),
  task: z.string().trim().min(2, "Write what the work is").max(200),
  /** Start, in India time. Defaults to now. */
  date: date.optional(),
  startTime: time.optional(),
  durationMin: minutes,
});

export const doneInput = z.object({
  remark: z.string().trim().min(1, "Write a remark").max(500),
  /** Finish time, in India time. Defaults to now. */
  date: date.optional(),
  doneTime: time.optional(),
});

export const workPatch = z.object({
  task: z.string().trim().min(2).max(200).optional(),
  date: date.optional(),
  startTime: time.optional(),
  durationMin: minutes.optional(),
  status: z.enum(["working", "done"]).optional(),
  doneDate: date.optional(),
  doneTime: time.optional(),
  remark: z.string().trim().max(500).nullable().optional(),
});

let indexed: Promise<unknown> | null = null;
/** The collection; its indexes are created once per server start (no separate setup step after deploy). */
async function col() {
  const c = (await getDb()).collection<WorkTask>(COLLECTIONS.workTasks);
  indexed ??= Promise.all((INDEXES[COLLECTIONS.workTasks] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    indexed = null;
    console.error("[work] index setup failed:", e);
  });
  await indexed;
  return c;
}

function oid(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Work");
  return new ObjectId(id);
}

async function personName(id: string) {
  const db = await getDb();
  const u = await db.collection<User>(COLLECTIONS.users).findOne({ _id: id }, { projection: { displayName: 1, email: 1 } });
  return u?.displayName || u?.email || id;
}

/** Supervisor allots work to a worker in their own team. */
export async function assignWork(input: z.infer<typeof assignInput>, actor: Actor) {
  if (actor.role !== "supervisor") throw new ApiError(403, "Only supervisors allot work to their team");
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId, active: true });
  if (!emp || emp.supervisorId !== actor.id) throw new ApiError(403, "This worker is not in your team");
  const tasks = await col();
  const running = await tasks.findOne({ employeeId: emp._id, status: "working" });
  if (running) throw new ApiError(409, `${emp.name} is still working on "${running.task}". Mark it done first.`);

  const now = new Date();
  const startAt = input.startTime ? istMoment(input.date ?? todayIST(now), input.startTime) : now;
  if (startAt.getTime() > now.getTime() + 12 * 3600_000) throw new ApiError(400, "The start time is too far ahead");
  const doc: WorkTask = {
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    supervisorId: actor.id,
    supervisorName: actor.name || (await personName(actor.id)),
    task: input.task,
    date: todayIST(startAt),
    startAt,
    durationMin: input.durationMin,
    dueAt: new Date(startAt.getTime() + input.durationMin * 60000),
    status: "working",
    doneAt: null,
    remark: null,
    result: null,
    diffMin: null,
    createdBy: actor.email,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const res = await tasks.insertOne(doc);
    doc._id = res.insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `${emp.name} already has running work. Mark it done first.`);
    throw e;
  }
  await logChange(actor, { action: "work.assign", entity: "work", entityId: String(doc._id), changes: diff(null, { employee: emp.empCode, task: doc.task, startAt: doc.startAt, durationMin: doc.durationMin }) });
  return doc;
}

/** Supervisor marks their worker's task done with a remark. */
export async function markDone(id: string, input: z.infer<typeof doneInput>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  if (actor.role === "supervisor" && t.supervisorId !== actor.id) throw new ApiError(403, "This work belongs to another supervisor");
  if (t.status === "done") throw new ApiError(409, "This work is already marked done");
  const now = new Date();
  const doneAt = input.doneTime ? istMoment(input.date ?? todayIST(now), input.doneTime) : now;
  if (doneAt < t.startAt) throw new ApiError(400, "The finish time is before the work started");
  if (doneAt.getTime() > now.getTime() + 5 * 60000) throw new ApiError(400, "The finish time can't be in the future");
  const j = judge(t.dueAt, doneAt);
  const set = { status: "done" as const, doneAt, remark: input.remark, ...j, updatedAt: now, updatedBy: actor.email };
  await tasks.updateOne({ _id: t._id }, { $set: set });
  await logChange(actor, { action: "work.done", entity: "work", entityId: id, changes: diff({ status: t.status }, { status: "done", doneAt, remark: input.remark, result: j.result }) });
  return { ...t, ...set };
}

/** Admin / CEO correct any task. */
export async function updateWork(id: string, patch: z.infer<typeof workPatch>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  const next: WorkTask = { ...t };
  if (patch.task !== undefined) next.task = patch.task;
  if (patch.date || patch.startTime) {
    next.startAt = istMoment(patch.date ?? t.date, patch.startTime ?? timeOf(t.startAt));
    next.date = todayIST(next.startAt);
  }
  if (patch.durationMin !== undefined) next.durationMin = patch.durationMin;
  next.dueAt = new Date(next.startAt.getTime() + next.durationMin * 60000);
  if (patch.remark !== undefined) next.remark = patch.remark || null;
  if (patch.status === "working") Object.assign(next, { status: "working", doneAt: null, result: null, diffMin: null });
  else if (patch.status === "done" || t.status === "done") {
    const doneAt =
      patch.doneDate || patch.doneTime ? istMoment(patch.doneDate ?? todayIST(t.doneAt ?? new Date()), patch.doneTime ?? timeOf(t.doneAt ?? new Date())) : (t.doneAt ?? new Date());
    if (doneAt < next.startAt) throw new ApiError(400, "The finish time is before the work started");
    Object.assign(next, { status: "done", doneAt, ...judge(next.dueAt, doneAt) });
  }
  next.updatedAt = new Date();
  next.updatedBy = actor.email;
  try {
    await tasks.replaceOne({ _id: t._id }, next);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `${t.employeeName} already has other running work`);
    throw e;
  }
  await logChange(actor, { action: "work.update", entity: "work", entityId: id, changes: diff(t, next) });
  return next;
}

export async function deleteWork(id: string, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  await tasks.deleteOne({ _id: t._id });
  await logChange(actor, { action: "work.delete", entity: "work", entityId: id, changes: diff({ employee: t.empCode, task: t.task, date: t.date, status: t.status }, null) });
  return { deleted: true };
}

const timeOf = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export interface WorkFilter {
  supervisorId?: string;
  employeeId?: string;
  date?: string;
  status?: "working" | "done";
  limit?: number;
}

export async function listWork(f: WorkFilter) {
  const q: Record<string, unknown> = {};
  if (f.supervisorId) q.supervisorId = f.supervisorId;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.date) q.date = f.date;
  if (f.status) q.status = f.status;
  return (await col()).find(q).sort({ startAt: -1 }).limit(Math.min(f.limit ?? 200, 500)).toArray();
}

/** Running tasks of these workers (for the board), whatever day they started. */
export async function runningFor(employeeIds: string[]) {
  if (!employeeIds.length) return [];
  return (await col()).find({ employeeId: { $in: employeeIds }, status: "working" }).toArray();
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
    date: t.date,
    startAt: t.startAt.toISOString(),
    durationMin: t.durationMin,
    dueAt: t.dueAt.toISOString(),
    status: t.status,
    doneAt: t.doneAt ? t.doneAt.toISOString() : null,
    remark: t.remark,
    result: t.result,
    diffMin: t.diffMin,
  };
}
export type WorkView = ReturnType<typeof workView>;
