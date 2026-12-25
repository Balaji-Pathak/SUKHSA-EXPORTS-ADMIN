import "server-only";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type AttendanceRecord, type Employee, type LeaveRequest } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { ADMIN_ROLES } from "@/lib/access";
import { DATE_RE, todayIST } from "@/lib/dates";
import {
  BALANCE_TYPES,
  LEAVE_TYPES,
  LEAVE_TYPE_KEYS,
  MAX_LEAVE_SPAN,
  daysText,
  emptyBalance,
  leaveDays,
  rangeText,
  round,
  spanDays,
  splitLeave,
  type BalanceType,
  type LeaveBalance,
  type LeaveStatus,
  type LeaveType,
} from "@/lib/leave";
import { diff, logChange } from "./audit";
import { notifyRoles, notifyUser } from "./notifications";

/**
 * HR › Leaves. Supervisor, Admin and the CEO enter leave for an employee; Admin and the CEO approve or reject it.
 * PL and SL have 12 days a year each (src/lib/leave.ts); days beyond the balance become Unpaid (absent).
 * Nothing here changes attendance or payroll: approved leave is shown next to them.
 */

let ready: Promise<unknown> | null = null;
async function col() {
  const db = await getDb();
  const c = db.collection<LeaveRequest>(COLLECTIONS.leaves);
  ready ??= Promise.all((INDEXES[COLLECTIONS.leaves] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[leaves] index setup failed:", e);
  });
  await ready;
  return { db, c };
}

const who = (a: Actor) => a.name?.trim() || a.email;
const canDecide = (a: Actor) => ADMIN_ROLES.includes(a.role);
const oid = (id: string) => {
  if (!ObjectId.isValid(id)) throw notFound("Leave");
  return new ObjectId(id);
};
const COUNTED: LeaveStatus[] = ["pending", "approved"];

async function nextLeaveNo(db: Awaited<ReturnType<typeof getDb>>) {
  const r = await db
    .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
    .findOneAndUpdate({ _id: "leave_counter" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `LV-${String(r?.seq ?? 1).padStart(4, "0")}`;
}

// ---------- input ----------

const thisYear = () => Number(todayIST().slice(0, 4));
const date = (what: string) => z.string({ message: `Choose the ${what} date` }).regex(DATE_RE, `Choose the ${what} date`);

export const leaveInput = z
  .object({
    employeeId: z.string({ message: "Choose the employee" }).trim().min(1, "Choose the employee"),
    type: z.enum(LEAVE_TYPE_KEYS as [LeaveType, ...LeaveType[]], { message: "Choose the leave type" }),
    from: date("from"),
    to: date("to"),
    halfDay: z.boolean().optional().default(false),
    reason: z.string({ message: "Write the reason" }).trim().min(3, "Write the reason (at least 3 letters)").max(300, "Reason is too long"),
    /** Admin / CEO only: save it approved straight away */
    approve: z.boolean().optional().default(false),
  })
  .superRefine((v, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.to < v.from) return bad("to", "The To date can't be before the From date");
    if (v.from.slice(0, 4) !== v.to.slice(0, 4)) return bad("to", "From and To must be in the same year. Enter the days of the next year as a second leave.");
    const y = Number(v.from.slice(0, 4));
    if (y < thisYear() - 1 || y > thisYear() + 1) return bad("from", "Choose a date in last year, this year or next year");
    if (spanDays(v.from, v.to) > MAX_LEAVE_SPAN) return bad("to", `One leave can cover at most ${MAX_LEAVE_SPAN} days`);
    if (v.halfDay && v.from !== v.to) return bad("halfDay", "A half day is for one date only");
  });

export const decisionInput = z.object({ note: z.string().trim().max(300, "Too long").optional().transform((s) => s || null) });
export const rejectInput = z.object({ note: z.string({ message: "Write why it is rejected" }).trim().min(3, "Write why it is rejected").max(300, "Too long") });

// ---------- balances ----------

/** Each employee's PL / SL balance for the year (approved = used, pending = waiting) and their unpaid days. */
export async function balances(employeeIds: string[], year: number, exceptId?: ObjectId) {
  const { c } = await col();
  const map = new Map<string, LeaveBalance>(employeeIds.map((id) => [id, emptyBalance(year)]));
  if (!employeeIds.length) return map;
  const match: Filter<LeaveRequest> = { employeeId: { $in: employeeIds }, year, status: { $in: COUNTED } };
  if (exceptId) match._id = { $ne: exceptId };
  const rows = await c
    .aggregate<{ _id: { e: string; t: LeaveType; s: LeaveStatus }; paid: number; unpaid: number }>([
      { $match: match },
      { $group: { _id: { e: "$employeeId", t: "$type", s: "$status" }, paid: { $sum: "$paidDays" }, unpaid: { $sum: "$unpaidDays" } } },
    ])
    .toArray();
  for (const r of rows) {
    const b = map.get(r._id.e);
    if (!b) continue;
    if (r._id.s === "approved") b.unpaid = round(b.unpaid + r.unpaid);
    if (r._id.t === "UL") continue;
    const t = b[r._id.t as BalanceType];
    if (r._id.s === "approved") t.used = round(t.used + r.paid);
    else t.pending = round(t.pending + r.paid);
  }
  for (const b of map.values()) for (const t of BALANCE_TYPES) b[t].left = round(b[t].allowed - b[t].used - b[t].pending);
  return map;
}

export async function balanceOf(employeeId: string, year: number) {
  return (await balances([employeeId], year)).get(employeeId)!;
}

// ---------- create ----------

/** The checks every new leave goes through. Returns the employee and the working days. */
async function check(input: z.infer<typeof leaveInput>, exceptId?: ObjectId) {
  const { db, c } = await col();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId });
  if (!emp) throw new ApiError(400, "Choose the employee from the list");
  if (!emp.active) throw new ApiError(400, `${emp.name} is inactive. Make them active first.`);
  const { dates, total } = leaveDays(input.from, input.to, input.halfDay);
  if (!dates.length) throw new ApiError(400, "Those dates are only Sundays. Sundays are never counted as leave.");

  const overlap = await c.findOne({ employeeId: emp._id, status: { $in: COUNTED }, days: { $in: dates }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (overlap)
    throw new ApiError(409, `${emp.name} already has ${overlap.status === "pending" ? "a pending" : "an approved"} leave on ${rangeText(overlap.from, overlap.to)} (${overlap.leaveNo}). Choose other dates or cancel that leave first.`);

  const worked = await db
    .collection<AttendanceRecord>(COLLECTIONS.attendance)
    .find({ employeeId: emp._id, date: { $in: dates } }, { projection: { date: 1 } })
    .sort({ date: 1 })
    .toArray();
  if (worked.length) {
    const list = worked.slice(0, 4).map((w) => rangeText(w.date, w.date, false)).join(", ");
    throw new ApiError(409, `${emp.name} has attendance on ${list}${worked.length > 4 ? ` and ${worked.length - 4} more` : ""}. A day they came to work can't be leave.`);
  }
  return { emp, dates, total };
}

export async function createLeave(input: z.infer<typeof leaveInput>, actor: Actor) {
  if (input.approve && !canDecide(actor)) throw new ApiError(403, "Only Admin or the CEO can approve leave");
  const { db, c } = await col();
  const { emp, dates, total } = await check(input);
  const year = Number(input.from.slice(0, 4));
  const bal = (await balances([emp._id], year)).get(emp._id)!;
  // An approved-at-once leave only needs the approved days to fit; a pending one also leaves room for other pending ones.
  const left = input.type === "UL" ? 0 : input.approve ? bal[input.type].allowed - bal[input.type].used : bal[input.type].left;
  const { paid, unpaid } = splitLeave(input.type, total, left);
  const now = new Date();
  const doc: LeaveRequest = {
    leaveNo: await nextLeaveNo(db),
    employeeId: emp._id,
    empCode: emp.empCode,
    employeeName: emp.name,
    department: emp.department,
    type: input.type,
    from: input.from,
    to: input.to,
    halfDay: total === 0.5,
    year,
    days: dates,
    months: [...new Set(dates.map((d) => d.slice(0, 7)))],
    totalDays: total,
    paidDays: paid,
    unpaidDays: unpaid,
    reason: input.reason.replace(/\s+/g, " "),
    status: input.approve ? "approved" : "pending",
    createdById: actor.id,
    createdBy: actor.email,
    createdByName: who(actor),
    createdByRole: actor.role,
    createdAt: now,
    decidedBy: input.approve ? actor.email : null,
    decidedByName: input.approve ? who(actor) : null,
    decidedAt: input.approve ? now : null,
    decisionNote: null,
    updatedAt: now,
  };
  const res = await c.insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, { action: input.approve ? "leave.add_approved" : "leave.add", entity: "employee", entityId: emp._id, changes: diff(null, leaveAudit(doc)) });
  if (!input.approve)
    await notifyRoles(
      ["super_admin", "admin"],
      { kind: "leave.request", title: `Leave to approve: ${emp.name}`, body: `${LEAVE_TYPES[doc.type].label} · ${rangeText(doc.from, doc.to)} · ${daysText(doc.totalDays)} · by ${doc.createdByName}`, link: `/admin/leaves?status=pending` },
      actor,
    );
  return doc;
}

// ---------- approve / reject / cancel ----------

async function findLeave(id: string) {
  const { c } = await col();
  const l = await c.findOne({ _id: oid(id) });
  if (!l) throw notFound("Leave");
  return l;
}

export async function approveLeave(id: string, note: string | null, actor: Actor) {
  if (!canDecide(actor)) throw new ApiError(403, "Only Admin or the CEO can approve leave");
  const { db, c } = await col();
  const l = await findLeave(id);
  if (l.status !== "pending") throw new ApiError(409, `This leave is already ${l.status}`);
  // Check again: attendance may have been entered since.
  const worked = await db.collection<AttendanceRecord>(COLLECTIONS.attendance).countDocuments({ employeeId: l.employeeId, date: { $in: l.days } });
  if (worked) throw new ApiError(409, `${l.employeeName} now has attendance on ${worked} of these days. Reject this leave or cancel it and enter the right dates.`);
  // The balance at approval: only approved leave counts, so the split may change (e.g. other leave was approved first).
  const bal = (await balances([l.employeeId], l.year, l._id)).get(l.employeeId)!;
  const left = l.type === "UL" ? 0 : bal[l.type].allowed - bal[l.type].used;
  const { paid, unpaid } = splitLeave(l.type, l.totalDays, left);
  const now = new Date();
  const set = { status: "approved" as const, paidDays: paid, unpaidDays: unpaid, decidedBy: actor.email, decidedByName: who(actor), decidedAt: now, decisionNote: note, updatedAt: now };
  const r = await c.updateOne({ _id: l._id, status: "pending" }, { $set: set });
  if (!r.modifiedCount) throw new ApiError(409, "Someone else just decided this leave. Refresh the page.");
  const after = { ...l, ...set };
  await logChange(actor, { action: "leave.approve", entity: "employee", entityId: l.employeeId, changes: diff(leaveAudit(l), leaveAudit(after)) });
  await notifyUser(l.createdById, { kind: "leave.decided", title: `Leave approved: ${l.employeeName}`, body: `${LEAVE_TYPES[l.type].label} · ${rangeText(l.from, l.to)}${unpaid ? ` · ${daysText(unpaid)} unpaid` : ""}`, link: l.createdByRole === "supervisor" ? "/supervisor/leaves" : "/admin/leaves" }, actor);
  return after;
}

export async function rejectLeave(id: string, note: string, actor: Actor) {
  if (!canDecide(actor)) throw new ApiError(403, "Only Admin or the CEO can reject leave");
  const { c } = await col();
  const l = await findLeave(id);
  if (l.status !== "pending") throw new ApiError(409, `This leave is already ${l.status}`);
  const now = new Date();
  const set = { status: "rejected" as const, decidedBy: actor.email, decidedByName: who(actor), decidedAt: now, decisionNote: note, updatedAt: now };
  const r = await c.updateOne({ _id: l._id, status: "pending" }, { $set: set });
  if (!r.modifiedCount) throw new ApiError(409, "Someone else just decided this leave. Refresh the page.");
  await logChange(actor, { action: "leave.reject", entity: "employee", entityId: l.employeeId, changes: diff(leaveAudit(l), leaveAudit({ ...l, ...set })) });
  await notifyUser(l.createdById, { kind: "leave.decided", title: `Leave rejected: ${l.employeeName}`, body: `${rangeText(l.from, l.to)} · ${note}`, link: l.createdByRole === "supervisor" ? "/supervisor/leaves" : "/admin/leaves" }, actor);
  return { ...l, ...set };
}

/** Pending: whoever entered it, or Admin / CEO. Approved: Admin / CEO only. The days go back to the balance. */
export async function cancelLeave(id: string, note: string | null, actor: Actor) {
  const { c } = await col();
  const l = await findLeave(id);
  if (l.status === "pending" ? !(canDecide(actor) || l.createdById === actor.id) : l.status === "approved" ? !canDecide(actor) : true)
    throw new ApiError(l.status === "pending" || l.status === "approved" ? 403 : 409, l.status === "approved" ? "Only Admin or the CEO can cancel an approved leave" : l.status === "pending" ? "Only the person who entered it, Admin or the CEO can cancel it" : `This leave is already ${l.status}`);
  const now = new Date();
  const set = { status: "cancelled" as const, decisionNote: note, updatedAt: now, ...(l.status === "pending" ? { decidedBy: actor.email, decidedByName: who(actor), decidedAt: now } : {}) };
  const r = await c.updateOne({ _id: l._id, status: l.status }, { $set: set });
  if (!r.modifiedCount) throw new ApiError(409, "This leave just changed. Refresh the page.");
  await logChange(actor, { action: "leave.cancel", entity: "employee", entityId: l.employeeId, changes: diff(leaveAudit(l), leaveAudit({ ...l, ...set })) });
  return { ...l, ...set };
}

function leaveAudit(l: LeaveRequest) {
  return {
    leave: `${l.leaveNo} · ${LEAVE_TYPES[l.type].label} · ${rangeText(l.from, l.to)}`,
    days: l.totalDays,
    paid: l.paidDays,
    unpaid: l.unpaidDays,
    status: l.status,
    reason: l.reason,
    ...(l.decisionNote ? { note: l.decisionNote } : {}),
  };
}

// ---------- lists ----------

export interface LeaveFilter {
  status?: LeaveStatus;
  type?: LeaveType;
  month?: string;
  department?: string;
  q?: string;
  employeeId?: string;
  year?: number;
}

export async function listLeaves(f: LeaveFilter = {}, limit = 1000) {
  const { c } = await col();
  const q: Filter<LeaveRequest> = {};
  if (f.status) q.status = f.status;
  if (f.type) q.type = f.type;
  if (f.month) q.months = f.month;
  if (f.department) q.department = f.department;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.year) q.year = f.year;
  if (f.q?.trim()) {
    const rx = new RegExp(f.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ employeeName: rx }, { empCode: rx }, { leaveNo: rx }, { reason: rx }];
  }
  // Pending first (oldest waiting on top), then the newest leave.
  const rows = await c.find(q).sort({ from: -1, createdAt: -1 }).limit(limit).toArray();
  return rows.sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || (a.status === "pending" ? +a.createdAt - +b.createdAt : 0));
}

/** The numbers at the top of the Leaves page. */
export async function leaveStats(month: string) {
  const { c } = await col();
  const today = todayIST();
  const [pending, approvedMonth, rejectedMonth, todayOff] = await Promise.all([
    c.countDocuments({ status: "pending" }),
    c.find({ status: "approved", months: month }, { projection: { days: 1, totalDays: 1, halfDay: 1 } }).toArray(),
    c.countDocuments({ status: "rejected", months: month }),
    c.find({ status: "approved", days: today }, { projection: { employeeName: 1 } }).toArray(),
  ]);
  const daysInMonth = approvedMonth.reduce((s, l) => s + (l.halfDay ? 0.5 : l.days.filter((d) => d.startsWith(month)).length), 0);
  return { pending, approvedCount: approvedMonth.length, approvedDays: round(daysInMonth), rejected: rejectedMonth, todayOff: todayOff.map((l) => l.employeeName) };
}

/** Approved leave days per "<employeeId>|<date>" in a month: what Attendance shows as L. */
export async function leaveByDay(month: string, employeeId?: string) {
  const { c } = await col();
  const map = new Map<string, { type: LeaveType; leaveNo: string; half: boolean; unpaid: boolean }>();
  const rows = await c.find({ status: "approved", months: month, ...(employeeId ? { employeeId } : {}) }).toArray();
  for (const l of rows) {
    // The last days of a leave are the unpaid ones (the balance runs out at the end).
    const paidCount = Math.ceil(l.paidDays);
    l.days.forEach((d, i) => {
      if (d.startsWith(month)) map.set(`${l.employeeId}|${d}`, { type: l.type, leaveNo: l.leaveNo, half: l.halfDay, unpaid: l.type === "UL" || i >= paidCount });
    });
  }
  return { map, leaves: rows };
}

export type LeaveView = ReturnType<typeof leaveView>;
export function leaveView(l: LeaveRequest) {
  return {
    id: String(l._id),
    leaveNo: l.leaveNo,
    employeeId: l.employeeId,
    empCode: l.empCode,
    employeeName: l.employeeName,
    department: l.department,
    type: l.type,
    from: l.from,
    to: l.to,
    halfDay: l.halfDay,
    year: l.year,
    totalDays: l.totalDays,
    paidDays: l.paidDays,
    unpaidDays: l.unpaidDays,
    reason: l.reason,
    status: l.status,
    createdById: l.createdById,
    createdByName: l.createdByName,
    createdByRole: l.createdByRole,
    createdAt: new Date(l.createdAt).toISOString(),
    decidedByName: l.decidedByName ?? null,
    decidedAt: l.decidedAt ? new Date(l.decidedAt).toISOString() : null,
    decisionNote: l.decisionNote ?? null,
  };
}
