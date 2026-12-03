import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type User, type WorkProgressEvent, type WorkTask } from "@/lib/schema";
import { MAX_PIECES, PROGRESS_LABEL, pendingPieces, progressOf, resolveProgress, type WorkProgress } from "@/lib/work-progress";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { diff, logChange } from "./audit";

/**
 * Work allotment: a simple production plan.
 *   Any supervisor (or Admin / the CEO, from the work dashboard) gives any active employee work (a free-text description, e.g. "Cutting Loha – 10 Pieces")
 *   for a date: today or any day ahead.
 *   No times. An employee can have several pieces of work on the same day.
 *   Any supervisor, Admin or the CEO can mark it done (with a remark), edit or delete it.
 *   Older records (work type + quantity) show as "type – quantity" and move to the description when edited.
 * Completion: Not started / Partially done (pieces done out of the allotted total) / Done. Supervisors, Admin and the CEO
 * report it in Mark done / Update; marking done fills all pieces. Only Admin or the CEO reopen work (back to Not started).
 * Every change is kept on the record (progressHistory).
 * Separate from attendance and payroll: nothing here changes hours or pay.
 */

const date = z.string().regex(DATE_RE, "Choose a date");
const description = z.string({ message: "Write the work description" }).trim().min(2, "Write the work description").max(300, "Work description is too long");

const totalPieces = z.coerce.number({ message: "Total pieces must be a number" }).int("Total pieces must be a whole number").min(1, "Total pieces must be 1 or more").max(MAX_PIECES).nullable();

export const assignInput = z.object({
  employeeId: z.string().min(1, "Choose an employee"),
  description,
  date,
  /** Allotted quantity in pieces (optional) */
  totalPieces: totalPieces.optional(),
});

/** Several pieces of work for one employee and day, given together ("+ Add another work"). Each is its own record. */
export const assignManyInput = z.object({
  employeeId: z.string().min(1, "Choose an employee"),
  date,
  works: z.array(z.object({ description, totalPieces: totalPieces.optional() })).min(1, "Add at least one work").max(20, "At most 20 works at a time"),
});

/**
 * Report several works at once (the Mark done form for an employee's day). Per work: pieces done so far, or done = true.
 * Works already done are left out. The remark goes on every work that changes.
 */
export const reportInput = z.object({
  remark: z.string().trim().min(1, "Write a remark").max(500),
  works: z
    .array(
      z.object({
        id: z.string().min(1),
        done: z.boolean().optional(),
        completedPieces: z.coerce.number({ message: "Pieces done must be a number" }).int("Pieces done must be a whole number").min(0, "Pieces done can't be negative").max(MAX_PIECES).optional(),
      }),
    )
    .min(1, "Nothing to update")
    .max(50),
});

export const workPatch = z.object({
  /** Give the work to another employee (e.g. the one assigned is absent). Not for work already done. */
  employeeId: z.string().min(1, "Choose an employee").optional(),
  description: description.optional(),
  date: date.optional(),
  /** "planned" reopens done work. */
  status: z.enum(["planned", "done"]).optional(),
  remark: z.string().trim().max(500).nullable().optional(),
  /** Allotted quantity (null clears it) */
  totalPieces: totalPieces.optional(),
  /** Completion (Admin / CEO): not started, partially done (with completedPieces), done */
  progress: z.enum(["not_started", "partial", "done"]).optional(),
  completedPieces: z.coerce.number({ message: "Pieces done must be a number" }).int("Pieces done must be a whole number").min(0, "Pieces done can't be negative").max(MAX_PIECES).optional(),
});

export const doneInput = z.object({ remark: z.string().trim().min(1, "Write a remark").max(500) });

const ADMINS = new Set(["admin", "super_admin"]);

let ready: Promise<unknown> | null = null;
/** The collection; indexes are created (and old timer-era ones dropped) once per server start. */
async function col() {
  const db = await getDb();
  const c = db.collection<WorkTask>(COLLECTIONS.workTasks);
  ready ??= (async () => {
    // Old timer-era indexes go first (one could clash with a new one); the rest run side by side, not one after another.
    const have = new Set((await c.indexes().catch(() => [])).map((i) => i.name));
    await Promise.all(["one_running_task", "employee_history", "day"].filter((old) => have.has(old)).map((old) => c.dropIndex(old)));
    await Promise.all((INDEXES[COLLECTIONS.workTasks] ?? []).map(([spec, opts]) => c.createIndex(spec, opts)));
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

/** Supervisors, Admin and the CEO may edit, mark done or delete any work. */
function canChange(_t: WorkTask, actor: Actor) {
  if (ADMINS.has(actor.role) || actor.role === "supervisor") return;
  throw new ApiError(403, "Only supervisors, Admin or the CEO can change work");
}

/** The work's description; older records join their work type and quantity ("Chakki – 10 pieces"). */
export const descriptionOf = (t: Pick<WorkTask, "description" | "task" | "quantity">) => t.description?.trim() || [t.task, t.quantity].filter(Boolean).join(" – ");

export async function assignWork(input: z.infer<typeof assignInput>, actor: Actor) {
  if (actor.role !== "supervisor" && !ADMINS.has(actor.role)) throw new ApiError(403, "Only supervisors, Admin or the CEO allot work");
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
    description: input.description,
    date: input.date,
    status: "planned",
    doneAt: null,
    remark: null,
    totalPieces: input.totalPieces ?? null,
    completedPieces: 0,
    progress: "not_started",
    progressHistory: [],
    createdBy: actor.email,
    createdAt: now,
    updatedAt: now,
  };
  const res = await (await col()).insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, { action: "work.assign", entity: "work", entityId: String(doc._id), changes: diff(null, { employee: emp.empCode, work: doc.description, date: doc.date, ...(doc.totalPieces ? { "total pieces": doc.totalPieces } : {}) }) });
  return doc;
}

/** Give several works to one employee for one day. Everything is checked first; then all are saved. */
export async function assignMany(input: z.infer<typeof assignManyInput>, actor: Actor) {
  if (actor.role !== "supervisor" && !ADMINS.has(actor.role)) throw new ApiError(403, "Only supervisors, Admin or the CEO allot work");
  checkDate(input.date, actor);
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId, active: true });
  if (!emp) throw new ApiError(404, "This employee is not active");
  const now = new Date();
  const byName = await personName(actor);
  const docs: WorkTask[] = input.works.map((w, i) => ({
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    supervisorId: actor.id,
    supervisorName: byName,
    description: w.description,
    date: input.date,
    status: "planned",
    doneAt: null,
    remark: null,
    totalPieces: w.totalPieces ?? null,
    completedPieces: 0,
    progress: "not_started",
    progressHistory: [],
    createdBy: actor.email,
    // a millisecond apart, so they keep the order they were typed in
    createdAt: new Date(now.getTime() + i),
    updatedAt: now,
  }));
  const res = await (await col()).insertMany(docs, { ordered: true });
  docs.forEach((d, i) => (d._id = res.insertedIds[i]));
  for (const d of docs) {
    await logChange(actor, { action: "work.assign", entity: "work", entityId: String(d._id), changes: diff(null, { employee: emp.empCode, work: d.description, date: d.date, ...(d.totalPieces ? { "total pieces": d.totalPieces } : {}) }) });
  }
  return docs;
}

/**
 * The Mark done form for an employee's day: pieces done per work (or done), one remark.
 * Every work is checked before anything is saved, so a mistake in one saves none.
 *   pieces = total (or done = true) -> Done;  0 < pieces < total -> Partially done;  0 on work not started -> no change.
 */
export async function reportWork(input: z.infer<typeof reportInput>, actor: Actor) {
  const tasks = await col();
  if (new Set(input.works.map((w) => w.id)).size !== input.works.length) throw new ApiError(400, "The same work is listed twice");
  const found = await tasks.find({ _id: { $in: input.works.map((w) => oid(w.id)) } }).toArray();
  const byId = new Map(found.map((t) => [String(t._id), t]));
  const plan: { id: string; kind: "done" | "partial"; pieces: number }[] = [];
  for (const w of input.works) {
    const t = byId.get(w.id);
    if (!t) throw notFound("Work");
    canChange(t, actor);
    const name = `“${descriptionOf(t)}”`;
    if (t.status === "done") throw new ApiError(409, `${name} is already done`);
    const total = t.totalPieces ?? null;
    const was = progressOf(t);
    if (w.done || (total && w.completedPieces === total)) {
      plan.push({ id: w.id, kind: "done", pieces: total ?? 0 });
      continue;
    }
    const c = w.completedPieces ?? 0;
    if (!total) {
      if (c > 0) throw new ApiError(400, `${name} has no total pieces: mark it done, or add the total in Edit`);
      continue;
    }
    if (c > total) throw new ApiError(400, `${name}: pieces done (${c}) can't be more than the ${total} allotted`);
    if (c === 0) {
      if (was === "partial") throw new ApiError(400, `${name}: ${t.completedPieces} pieces were already done. To set it back to 0, Admin or the CEO can reopen it in Edit`);
      continue; // still not started
    }
    if (c === (t.completedPieces ?? 0) && was === "partial") continue; // unchanged
    plan.push({ id: w.id, kind: "partial", pieces: c });
  }
  if (plan.length === 0) throw new ApiError(400, "Nothing changed: enter the pieces done, or choose Done");
  const saved: WorkTask[] = [];
  for (const p of plan) {
    saved.push(
      p.kind === "done"
        ? await markDone(p.id, { remark: input.remark }, actor)
        : await updateWork(p.id, { progress: "partial", completedPieces: p.pieces, remark: input.remark }, actor),
    );
  }
  return saved;
}

export async function updateWork(id: string, patch: z.infer<typeof workPatch>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  const set: Partial<WorkTask> = { updatedAt: new Date(), updatedBy: actor.email };
  // Older records move to the single description field when edited (their work type + quantity are kept in it).
  const legacy = t.description === undefined;
  if (patch.description !== undefined || legacy) set.description = patch.description ?? descriptionOf(t);
  if (patch.date !== undefined && patch.date !== t.date) {
    checkDate(patch.date, actor);
    set.date = patch.date;
  }
  if (patch.employeeId !== undefined && patch.employeeId !== t.employeeId) {
    const doneAfter = patch.status ? patch.status === "done" : t.status === "done";
    if (doneAfter) throw new ApiError(400, "Done work can't be moved to another employee");
    const db = await getDb();
    const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: patch.employeeId, active: true });
    if (!emp) throw new ApiError(404, "This employee is not active");
    Object.assign(set, { employeeId: emp._id, empCode: emp.empCode, employeeName: emp.name });
  }
  if (patch.remark !== undefined) set.remark = patch.remark || null;

  // Completion: progress, pieces done and the allotted total are checked together (see lib/work-progress).
  // Supervisors report progress (partly done / done); taking work back (to Not started, or out of Done) is Admin / CEO only.
  if (!ADMINS.has(actor.role) && (patch.progress === "not_started" || (t.status === "done" && (patch.progress !== undefined || patch.completedPieces !== undefined)))) {
    throw new ApiError(403, "Only Admin or the CEO can reopen work");
  }
  const was = progressOf(t);
  const wasDone = t.completedPieces ?? (was === "done" ? (t.totalPieces ?? 0) : 0);
  const total = patch.totalPieces !== undefined ? patch.totalPieces : (t.totalPieces ?? null);
  const target: WorkProgress =
    patch.progress ?? (patch.status === "done" ? "done" : patch.status === "planned" && t.status === "done" ? "not_started" : was);
  const touched = patch.progress !== undefined || patch.completedPieces !== undefined || patch.status !== undefined || total !== (t.totalPieces ?? null);
  let history: WorkProgressEvent | null = null;
  if (touched) {
    const r = resolveProgress(target, patch.completedPieces ?? wasDone, total);
    if (!r.ok) throw new ApiError(400, r.error);
    Object.assign(set, { totalPieces: total, completedPieces: r.completedPieces, progress: r.progress });
    if (r.progress === "done" && t.status !== "done") Object.assign(set, { status: "done", doneAt: new Date() });
    if (r.progress !== "done" && t.status === "done") Object.assign(set, { status: "planned", doneAt: null });
    if (r.progress !== was || r.completedPieces !== wasDone || total !== (t.totalPieces ?? null)) {
      history = { at: new Date(), by: actor.email, byName: await personName(actor), progress: r.progress, completedPieces: r.completedPieces, totalPieces: total, remark: patch.remark ?? t.remark ?? null };
    }
  }
  const doneAfter = (set.status ?? t.status) === "done";
  if (set.employeeId && doneAfter) throw new ApiError(400, "Done work can't be moved to another employee");

  const update: Record<string, unknown> = { $set: set };
  if (legacy) update.$unset = { task: "", quantity: "" };
  if (history) update.$push = { progressHistory: history };
  await tasks.updateOne({ _id: t._id }, update);
  const after = { ...t, ...set, progressHistory: [...(t.progressHistory ?? []), ...(history ? [history] : [])] };
  if (legacy) {
    delete after.task;
    delete after.quantity;
  }
  const { progressHistory: _h1, ...beforeLog } = { ...t, description: descriptionOf(t) };
  const { progressHistory: _h2, ...afterLog } = after;
  await logChange(actor, { action: history ? "work.progress" : "work.update", entity: "work", entityId: id, changes: diff(beforeLog, afterLog) });
  return after;
}

export async function markDone(id: string, input: z.infer<typeof doneInput>, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  if (t.status === "done") throw new ApiError(409, "This work is already marked done");
  // Done = every allotted piece finished.
  const completedPieces = t.totalPieces ?? t.completedPieces ?? 0;
  const set = { status: "done" as const, progress: "done" as const, completedPieces, doneAt: new Date(), remark: input.remark, updatedAt: new Date(), updatedBy: actor.email };
  const history: WorkProgressEvent = { at: new Date(), by: actor.email, byName: await personName(actor), progress: "done", completedPieces, totalPieces: t.totalPieces ?? null, remark: input.remark };
  await tasks.updateOne({ _id: t._id }, { $set: set, $push: { progressHistory: history } });
  await logChange(actor, { action: "work.done", entity: "work", entityId: id, changes: diff({ status: t.status }, { status: "done", remark: input.remark }) });
  return { ...t, ...set, progressHistory: [...(t.progressHistory ?? []), history] };
}

export async function deleteWork(id: string, actor: Actor) {
  const tasks = await col();
  const t = await tasks.findOne({ _id: oid(id) });
  if (!t) throw notFound("Work");
  canChange(t, actor);
  await tasks.deleteOne({ _id: t._id });
  await logChange(actor, { action: "work.delete", entity: "work", entityId: id, changes: diff({ employee: t.empCode, work: descriptionOf(t), date: t.date, status: t.status }, null) });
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
  /** 1 = oldest date first (default), -1 = newest first */
  order?: 1 | -1;
}

export async function listWork(f: WorkFilter) {
  const q: Record<string, unknown> = {};
  if (f.supervisorId) q.supervisorId = f.supervisorId;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.date) q.date = f.date;
  else if (f.from || f.to) q.date = { ...(f.from ? { $gte: f.from } : {}), ...(f.to ? { $lte: f.to } : {}) };
  if (f.status) q.status = f.status;
  return (await col()).find(q).sort({ date: f.order ?? 1, empCode: 1, createdAt: 1 }).limit(Math.min(f.limit ?? 300, 5000)).toArray();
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
    description: descriptionOf(t),
    date: t.date,
    status: t.status === "done" ? ("done" as const) : ("planned" as const),
    remark: t.remark ?? null,
    /** Completion and pieces: done / allotted, and what is still pending (null when no total was given) */
    progress: progressOf(t),
    progressLabel: PROGRESS_LABEL[progressOf(t)],
    totalPieces: t.totalPieces ?? null,
    completedPieces: progressOf(t) === "done" ? (t.completedPieces ?? t.totalPieces ?? 0) : (t.completedPieces ?? 0),
    pendingPieces: pendingPieces(progressOf(t) === "done" ? (t.totalPieces ?? 0) : (t.completedPieces ?? 0), t.totalPieces ?? null),
    history: (t.progressHistory ?? []).map((h) => ({
      at: (h.at instanceof Date ? h.at : new Date(h.at)).toISOString(),
      byName: h.byName,
      progress: h.progress,
      completedPieces: h.completedPieces,
      totalPieces: h.totalPieces,
      remark: h.remark,
    })),
    /** When the supervisor gave the work (ISO) */
    assignedAt: (t.createdAt instanceof Date ? t.createdAt : new Date(t.createdAt)).toISOString(),
  };
}
export type WorkView = ReturnType<typeof workView>;
