import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AttendanceRecord, type Employee, type User, type WorkResult, type WorkTask } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, TIME_RE, clockIST, fmtMinutes, istMoment, todayIST } from "@/lib/dates";
import { diff, logChange } from "./audit";
import { notifyUser } from "./notifications";

/**
 * Work allotment. Any supervisor gives any worker a task with a time limit.
 * While it runs the worker shows as "Working"; one running task per worker.
 * The supervisor who gave it marks it done with a remark (Admin / CEO can too, and another
 * supervisor can take it over with a reason). The result is worked out from the finish time:
 *   finished more than 5 min before due  -> Done within time (X early)
 *   within 5 min of due                  -> Done on time
 *   more than 5 min after due            -> Done X late
 * Gate breaks pause the timer: break minutes are added to the due time.
 * Admin and CEO can see, edit and delete every task.
 */

/** Minutes either side of the due time that still count as "on time". */
export const ON_TIME_WINDOW_MIN = 5;

export function judge(dueAt: Date, doneAt: Date): { result: WorkResult; diffMin: number } {
  const diffMin = Math.round((doneAt.getTime() - dueAt.getTime()) / 60000);
  const result: WorkResult = diffMin < -ON_TIME_WINDOW_MIN ? "early" : diffMin > ON_TIME_WINDOW_MIN ? "late" : "on_time";
  return { result, diffMin };
}

/** Due time after adding gate breaks (including a break still running at `at`). */
export function effectiveDue(t: Pick<WorkTask, "dueAt" | "breakMin" | "pausedAt">, at = new Date()): Date {
  const running = t.pausedAt ? Math.max(0, at.getTime() - t.pausedAt.getTime()) : 0;
  return new Date(t.dueAt.getTime() + (t.breakMin ?? 0) * 60000 + running);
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

export const takeOverInput = z.object({ reason: z.string().trim().min(3, "Write why you are taking over").max(300) });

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

async function personName(actor: Actor) {
  if (actor.name) return actor.name;
  const db = await getDb();
  const u = await db.collection<User>(COLLECTIONS.users).findOne({ _id: actor.id }, { projection: { displayName: 1, email: 1 } });
  return u?.displayName || u?.email || actor.email;
}

/** "You already gave …" / "Ramesh gave …": why a worker can't get new work right now. */
export function busyMessage(running: WorkTask, actorId: string) {
  const since = `${clockIST(running.startAt)}${running.date !== todayIST() ? ` on ${running.date}` : ""}`;
  return running.supervisorId === actorId
    ? `You already gave ${running.employeeName} "${running.task}" at ${since}. Mark that work done first.`
    : `${running.supervisorName} gave ${running.employeeName} "${running.task}" at ${since}. Ask ${running.supervisorName} to mark it done first.`;
}

/** The worker's open gate shift (today, or an overnight one). */
async function openShift(employeeId: string) {
  const db = await getDb();
  return db.collection<AttendanceRecord>(COLLECTIONS.attendance).findOne({ employeeId, outTime: null }, { sort: { date: -1 } });
}

/** A supervisor allots work to any active worker. */
export async function assignWork(input: z.infer<typeof assignInput>, actor: Actor) {
  if (actor.role !== "supervisor") throw new ApiError(403, "Only supervisors allot work");
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId, active: true });
  if (!emp) throw new ApiError(404, "This worker is not active");
  const tasks = await col();
  const running = await tasks.findOne({ employeeId: emp._id, status: "working" });
  if (running) throw new ApiError(409, busyMessage(running, actor.id));

  const now = new Date();
  const startAt = input.startTime ? istMoment(input.date ?? todayIST(now), input.startTime) : now;
  if (startAt.getTime() > now.getTime() + 12 * 3600_000) throw new ApiError(400, "The start time is too far ahead");
  // Already on a break at the gate: the timer waits until they are back.
  const shift = await openShift(emp._id);
  const doc: WorkTask = {
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    supervisorId: actor.id,
    supervisorName: await personName(actor),
    task: input.task,
    date: todayIST(startAt),
    startAt,
    durationMin: input.durationMin,
    dueAt: new Date(startAt.getTime() + input.durationMin * 60000),
    breakMin: 0,
    pausedAt: shift?.isPaused ? now : null,
    status: "working",
    doneAt: null,
    remark: null,
    result: null,
    diffMin: null,
    overdueNotified: false,
    handovers: [],
    createdBy: actor.email,
    createdAt: now,
    updatedAt: now,
  };
  try {
    const res = await tasks.insertOne(doc);
    doc._id = res.insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) {
      const other = await tasks.findOne({ employeeId: emp._id, status: "working" });
      throw new ApiError(409, other ? busyMessage(other, actor.id) : `${emp.name} already has running work`);
    }
    throw e;
  }
  await logChange(actor, { action: "work.assign", entity: "work", entityId: String(doc._id), changes: diff(null, { employee: emp.empCode, task: doc.task, startAt: doc.startAt, durationMin: doc.durationMin }) });
  return doc;
}

/** Close a running pause into breakMin, at `at`. */
function closePause(t: Pick<WorkTask, "breakMin" | "pausedAt">, at: Date) {
  if (!t.pausedAt) return { breakMin: t.breakMin ?? 0, pausedAt: null };
  return { breakMin: (t.breakMin ?? 0) + Math.max(0, Math.round((at.getTime() - t.pausedAt.getTime()) / 60000)), pausedAt: null };
}

/** Mark a running task done with a remark: the supervisor who gave it, or Admin / CEO. */
export async function markDone(id: string, input: z.infer<typeof doneInput>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  if (t.status === "done") throw new ApiError(409, "This work is already marked done");
  if (actor.role === "supervisor" && t.supervisorId !== actor.id)
    throw new ApiError(403, `${t.supervisorName} gave this work. Ask ${t.supervisorName} to mark it done, or take it over.`);
  const now = new Date();
  const doneAt = input.doneTime ? istMoment(input.date ?? todayIST(now), input.doneTime) : now;
  if (doneAt < t.startAt) throw new ApiError(400, "The finish time is before the work started");
  if (doneAt.getTime() > now.getTime() + 5 * 60000) throw new ApiError(400, "The finish time can't be in the future");
  const pause = closePause(t, doneAt);
  const j = judge(effectiveDue({ dueAt: t.dueAt, ...pause }), doneAt);
  const set = { status: "done" as const, doneAt, remark: input.remark, ...pause, ...j, updatedAt: now, updatedBy: actor.email };
  await tasks.updateOne({ _id: t._id }, { $set: set });
  await logChange(actor, { action: "work.done", entity: "work", entityId: id, changes: diff({ status: t.status }, { status: "done", doneAt, remark: input.remark, result: j.result }) });
  return { ...t, ...set };
}

/** Another supervisor takes over running work (e.g. the first one went home). The first one is told. */
export async function takeOver(id: string, input: z.infer<typeof takeOverInput>, actor: Actor) {
  if (actor.role !== "supervisor") throw new ApiError(403, "Only supervisors take over work");
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  if (t.status !== "working") throw new ApiError(409, "This work is already done");
  if (t.supervisorId === actor.id) throw new ApiError(409, "This work is already yours");
  const name = await personName(actor);
  const now = new Date();
  const hand = { fromId: t.supervisorId, fromName: t.supervisorName, toId: actor.id, toName: name, at: now, reason: input.reason };
  const res = await tasks.updateOne(
    { _id: t._id, status: "working", supervisorId: t.supervisorId },
    { $set: { supervisorId: actor.id, supervisorName: name, updatedAt: now, updatedBy: actor.email }, $push: { handovers: hand } },
  );
  if (!res.modifiedCount) throw new ApiError(409, "This work changed just now. Refresh and try again.");
  await logChange(actor, { action: "work.takeover", entity: "work", entityId: id, reason: input.reason, changes: { supervisor: { from: t.supervisorName, to: name } } });
  await notifyUser(
    t.supervisorId,
    { kind: "work.taken_over", title: `${name} took over ${t.employeeName}'s work`, body: `"${t.task}" · Reason: ${input.reason}`, link: "/supervisor" },
    actor,
  );
  return { ...t, supervisorId: actor.id, supervisorName: name, handovers: [...(t.handovers ?? []), hand] };
}

/** Admin / CEO correct any task. */
export async function updateWork(id: string, patch: z.infer<typeof workPatch>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  const next: WorkTask = { ...t, breakMin: t.breakMin ?? 0, pausedAt: t.pausedAt ?? null };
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
    Object.assign(next, { status: "done", doneAt, ...closePause(next, doneAt) });
    Object.assign(next, judge(effectiveDue(next), doneAt));
  }
  // New due time: the over-time reminder may be needed again.
  if (next.status === "working" && effectiveDue(next) > new Date()) next.overdueNotified = false;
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

/**
 * Gate actions move the work timer: a break pauses it, coming back resumes it.
 * Going home with work still running pauses it and tells the supervisor who gave it.
 * Never breaks the gate action itself.
 */
export async function onGate(employeeId: string, action: "in" | "pause" | "resume" | "out", actor: Actor) {
  try {
    const tasks = await col();
    const t = await tasks.findOne({ employeeId, status: "working" });
    if (!t) return;
    const now = new Date();
    if (action === "pause" || action === "out") {
      if (!t.pausedAt) await tasks.updateOne({ _id: t._id }, { $set: { pausedAt: now, updatedAt: now } });
      if (action === "out")
        await notifyUser(
          t.supervisorId,
          {
            kind: "work.gate_out",
            title: `${t.employeeName} went home with work still running`,
            body: `"${t.task}" (given at ${clockIST(t.startAt)}) is paused. Mark it done, or it continues when ${t.employeeName} comes back in.`,
            link: "/supervisor",
          },
          actor,
        );
    } else if (t.pausedAt) {
      await tasks.updateOne({ _id: t._id }, { $set: { ...closePause(t, now), updatedAt: now } });
    }
  } catch (e) {
    console.error("[work] gate sync failed:", e);
  }
}

let lastOverdueCheck = 0;
/**
 * Tell the supervisor once when their worker's work runs past its due time (breaks added).
 * Called from the notification bell's poll, at most once a minute per server.
 */
export async function notifyOverdue(now = new Date(), force = false) {
  if (!force && now.getTime() - lastOverdueCheck < 60_000) return 0;
  lastOverdueCheck = now.getTime();
  const tasks = await col();
  const candidates = await tasks.find({ status: "working", overdueNotified: { $ne: true }, pausedAt: null, dueAt: { $lt: now } }).limit(200).toArray();
  let sent = 0;
  for (const t of candidates) {
    const due = effectiveDue(t, now);
    if (due > now) continue;
    const claimed = await tasks.updateOne({ _id: t._id, overdueNotified: { $ne: true } }, { $set: { overdueNotified: true } });
    if (!claimed.modifiedCount) continue;
    const over = Math.max(1, Math.round((now.getTime() - due.getTime()) / 60000));
    await notifyUser(t.supervisorId, {
      kind: "work.overdue",
      title: `${t.employeeName}'s work is over time`,
      body: `"${t.task}" was due at ${clockIST(due)} (${fmtMinutes(t.durationMin)} given) · ${fmtMinutes(over)} over. Mark it done or check on it.`,
      link: "/supervisor",
    });
    sent++;
  }
  return sent;
}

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

/** All running work (for the board), whatever day it started. */
export async function runningWork() {
  return (await col()).find({ status: "working" }).toArray();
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
    breakMin: t.breakMin ?? 0,
    pausedAt: t.pausedAt ? t.pausedAt.toISOString() : null,
    status: t.status,
    doneAt: t.doneAt ? t.doneAt.toISOString() : null,
    remark: t.remark,
    result: t.result,
    diffMin: t.diffMin,
    handovers: (t.handovers ?? []).map((h) => ({ fromName: h.fromName, toName: h.toName, at: h.at.toISOString(), reason: h.reason })),
  };
}
export type WorkView = ReturnType<typeof workView>;
