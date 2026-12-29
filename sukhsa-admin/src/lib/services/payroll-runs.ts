import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee, type PayrollRemark, type PayrollRun, type PayrollRunStatus } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { fmtRupees, monthLabel } from "@/lib/dates";
import { pfEsiMinFor } from "@/lib/payroll";
import { monthlyPayroll } from "./payroll";
import { logChange } from "./audit";
import { notifyRoles } from "./notifications";
import { STATUS_LABEL } from "./locks";

export const runAction = z.object({
  action: z.enum(["submit", "approve", "reject", "mark_paid", "reopen"]),
  note: z.string().trim().max(500).optional(),
});
export type RunAction = z.infer<typeof runAction>["action"];

/** Who may do what, from which status. */
const RULES: Record<RunAction, { from: PayrollRunStatus[]; to: PayrollRunStatus; roles: Actor["role"][]; needsNote?: boolean }> = {
  // Accounts prepares and submits; the CEO never needs to "submit" to themselves.
  submit: { from: ["draft", "rejected"], to: "submitted", roles: ["admin"] },
  // The CEO approves a submitted month, or approves directly once all their notes are done (or on a draft).
  approve: { from: ["submitted", "rejected", "draft"], to: "approved", roles: ["super_admin"] },
  // "Request changes": the month stays unapproved and becomes editable for Accounts.
  reject: { from: ["submitted"], to: "rejected", roles: ["super_admin"], needsNote: true },
  mark_paid: { from: ["approved"], to: "paid", roles: ["admin", "super_admin"] },
  reopen: { from: ["submitted", "approved", "paid"], to: "draft", roles: ["super_admin"], needsNote: true },
};

/** What the signed-in person can do next on this month (drives the buttons). */
export function allowedActions(status: PayrollRunStatus, role: Actor["role"]): RunAction[] {
  return (Object.keys(RULES) as RunAction[]).filter((a) => RULES[a].from.includes(status) && RULES[a].roles.includes(role));
}

export async function transitionRun(month: string, action: RunAction, note: string | undefined, actor: Actor) {
  const rule = RULES[action];
  if (!rule.roles.includes(actor.role)) {
    throw new ApiError(403, action === "approve" || action === "reject" || action === "reopen" ? "Only the Super Admin (CEO) can do this" : "Your role can't do this");
  }
  if (rule.needsNote && !note) throw new ApiError(400, "Please add a note explaining why");

  const db = await getDb();
  const col = db.collection<PayrollRun>(COLLECTIONS.payrollRuns);
  const current = (await col.findOne({ _id: month }))?.status ?? "draft";
  if (!rule.from.includes(current)) {
    const verb: Record<RunAction, string> = { submit: "submitted", approve: "approved", reject: "sent back", mark_paid: "marked as paid", reopen: "reopened" };
    throw new ApiError(409, `${monthLabel(month)} is "${STATUS_LABEL[current]}", so it can't be ${verb[action]} now`);
  }

  const p = await monthlyPayroll(month);
  // Submitting, or approving a month that wasn't submitted, needs a clean month.
  if (action === "submit" || (action === "approve" && current !== "submitted")) {
    const open = ((await col.findOne({ _id: month }))?.remarks ?? []).filter((r) => r.status === "open").length;
    if (open) throw new ApiError(400, `${open} CEO note(s) are still open. They must be marked done first.`);
    if (p.totals.openShifts > 0) throw new ApiError(400, `${p.totals.openShifts} shift(s) in ${monthLabel(month)} have no Out time. Fix them in Attendance first.`);
    if (p.totals.payableAmount <= 0) throw new ApiError(400, `Nothing is payable in ${monthLabel(month)}`);
  }
  const stamp = { by: actor.email, at: new Date(), total: p.totals.payableAmount, employees: p.rows.filter((r) => r.days > 0).length };
  // Hourly rates are frozen with the month, so a later rate change never alters a submitted/approved/paid month.
  const rates = Object.fromEntries(p.rows.map((r) => [r.employeeId, r.hourlyRate]));
  // Basic pay (PF / ESI) is frozen the same way.
  const basics = Object.fromEntries(p.rows.filter((r) => r.basicPay > 0).map((r) => [r.employeeId, r.basicPay]));
  // So is the PF / ESI day rule (minimum net work), so a later change to it never alters this month either.
  const pfEsiMinMinutes = pfEsiMinFor(month);
  // And the PF / ESI / PL switches (Settings page).
  const switches = p.switches;
  // And each employee's advance cut, so a later advance change never alters this month.
  const advances = Object.fromEntries(p.rows.filter((r) => r.advance > 0).map((r) => [r.employeeId, r.advance]));
  const set: Partial<PayrollRun> = { status: rule.to, updatedAt: new Date(), note: note ?? null };
  if (action === "submit") Object.assign(set, { submitted: stamp, approved: null, paid: null, rates, basics, pfEsiMinMinutes, advances, switches });
  if (action === "approve") {
    if (current === "submitted") {
      const submittedTotal = (await col.findOne({ _id: month }))?.submitted?.total;
      if (submittedTotal !== undefined && Math.abs(submittedTotal - p.totals.payableAmount) > 0.005) {
        throw new ApiError(409, "The totals changed after submission. Request changes so Accounts can re-check and submit again.");
      }
    } else {
      Object.assign(set, { rates, basics, pfEsiMinMinutes, advances, switches });
    }
    set.approved = stamp;
  }
  if (action === "mark_paid") set.paid = stamp;
  if (action === "reopen") Object.assign(set, { approved: null, paid: null, rates: null, basics: null, pfEsiMinMinutes: null, advances: null, switches: null });

  // "Request changes" with a written note also files it as an open month-level note for Accounts.
  const push: Record<string, unknown> = { events: { action, by: actor.email, role: actor.role, at: new Date(), note: note ?? null, total: p.totals.payableAmount } };
  const filed = action === "reject" && note ? newRemark({ text: note }, null, actor) : null;
  if (filed) push.remarks = filed;
  await col.updateOne({ _id: month }, { $set: set, $push: push }, { upsert: true });
  await logChange(actor, {
    action: `payroll.${action}`,
    entity: "payroll",
    entityId: month,
    reason: note,
    changes: { status: { from: current, to: rule.to }, "total ₹": { from: null, to: p.totals.payableAmount } },
  });
  // Tell the person who acts next. Clicking opens this month's payroll.
  const label = monthLabel(month);
  const link = `/admin/payroll?month=${month}`;
  const amount = fmtRupees(p.totals.payableAmount);
  const quoted = note ? ` · "${note}"` : "";
  if (action === "submit") await notifyRoles(["super_admin"], { kind: "payroll.submitted", title: `${label} payroll is waiting for your approval`, body: `${amount} for ${stamp.employees} staff${quoted}`, link }, actor);
  if (action === "approve") await notifyRoles(["admin"], { kind: "payroll.approved", title: `${label} payroll approved: ready to pay`, body: `${amount}${quoted}`, link }, actor);
  if (action === "reject") await notifyRoles(["admin"], { kind: "payroll.changes", title: `CEO requested changes to ${label} payroll`, body: note ?? null, link: `${link}#${filed ? `note-${filed.id}` : "notes"}` }, actor);
  if (action === "mark_paid") await notifyRoles(["super_admin"], { kind: "payroll.paid", title: `${label} payroll marked as paid`, body: amount, link }, actor);
  if (action === "reopen") await notifyRoles(["admin"], { kind: "payroll.reopened", title: `CEO reopened ${label} payroll`, body: note ?? null, link }, actor);
  return db.collection<PayrollRun>(COLLECTIONS.payrollRuns).findOne({ _id: month });
}

export async function listRuns(filter: { status?: PayrollRunStatus[]; limit?: number } = {}) {
  const db = await getDb();
  const q = filter.status ? { status: { $in: filter.status } } : {};
  return db.collection<PayrollRun>(COLLECTIONS.payrollRuns).find(q).sort({ _id: -1 }).limit(filter.limit ?? 24).toArray();
}

// ---------- CEO review notes ----------

export const remarkInput = z.object({
  text: z.string({ error: "write what needs to change" }).trim().min(3, "write what needs to change").max(1000),
  employeeId: z.string().min(1).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").optional(),
});
export const remarkAction = z.object({
  action: z.enum(["done", "reopen", "delete"]),
  reply: z.string().trim().max(1000).optional(),
});

function newRemark(input: { text: string; date?: string }, emp: { _id: string; empCode: string; name: string } | null, actor: Actor): PayrollRemark {
  return {
    id: randomUUID().slice(0, 8),
    employeeId: emp?._id ?? null,
    empCode: emp?.empCode ?? null,
    employeeName: emp?.name ?? null,
    date: input.date ?? null,
    text: input.text,
    by: actor.email,
    at: new Date(),
    status: "open",
    doneBy: null,
    doneAt: null,
    reply: null,
  };
}

/**
 * CEO adds a note while reviewing (on the month, an employee, or an employee + date).
 * The month stays unapproved: "Waiting for approval" becomes "Pending · changes requested",
 * which unlocks editing so Accounts can fix it.
 */
export async function addRemark(month: string, input: z.infer<typeof remarkInput>, actor: Actor) {
  if (actor.role !== "super_admin") throw new ApiError(403, "Only the Super Admin (CEO) can add review notes");
  if (input.date && input.date.slice(0, 7) !== month) throw new ApiError(400, `The date must be in ${monthLabel(month)}`);
  const db = await getDb();
  const col = db.collection<PayrollRun>(COLLECTIONS.payrollRuns);
  const run = await col.findOne({ _id: month });
  if (!run || (run.status !== "submitted" && run.status !== "rejected")) {
    throw new ApiError(409, "Notes can be added while a month is waiting for approval");
  }
  let emp = null;
  if (input.employeeId) {
    emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId }, { projection: { empCode: 1, name: 1 } });
    if (!emp) throw notFound("Employee");
  }
  const remark = newRemark(input, emp, actor);
  const set: Partial<PayrollRun> = { updatedAt: new Date() };
  const push: Record<string, unknown> = { remarks: remark };
  if (run.status === "submitted") {
    set.status = "rejected";
    push.events = { action: "request_changes", by: actor.email, role: actor.role, at: new Date(), note: input.text, total: run.submitted?.total };
  }
  await col.updateOne({ _id: month }, { $set: set, $push: push });
  await logChange(actor, {
    action: "payroll.note",
    entity: "payroll",
    entityId: month,
    reason: input.text,
    changes: { about: { from: null, to: emp ? `${emp.empCode}${input.date ? ` on ${input.date}` : ""}` : "whole month" } },
  });
  await notifyRoles(
    ["admin"],
    {
      kind: "payroll.note",
      title: `CEO note on ${monthLabel(month)} payroll`,
      body: `${emp ? `${emp.empCode} ${emp.name}${input.date ? `, ${input.date}` : ""}: ` : ""}${input.text}`,
      link: `/admin/payroll?month=${month}#note-${remark.id}`,
    },
    actor,
  );
  return remark;
}

/** Accounts marks a note done (with an optional reply); the CEO can reopen or delete a note. */
export async function updateRemark(month: string, id: string, input: z.infer<typeof remarkAction>, actor: Actor) {
  const db = await getDb();
  const col = db.collection<PayrollRun>(COLLECTIONS.payrollRuns);
  const run = await col.findOne({ _id: month });
  const remark = run?.remarks?.find((r) => r.id === id);
  if (!run || !remark) throw notFound("Note");
  if (run.status !== "rejected" && input.action !== "delete") {
    throw new ApiError(409, "Notes can only be changed while the month is pending with changes requested");
  }
  if ((input.action === "reopen" || input.action === "delete") && actor.role !== "super_admin") {
    throw new ApiError(403, "Only the Super Admin (CEO) can reopen or delete a note");
  }
  if (input.action === "delete") {
    await col.updateOne({ _id: month }, { $pull: { remarks: { id } }, $set: { updatedAt: new Date() } });
  } else {
    const done = input.action === "done";
    await col.updateOne(
      { _id: month, "remarks.id": id },
      {
        $set: {
          "remarks.$.status": done ? "done" : "open",
          "remarks.$.doneBy": done ? actor.email : null,
          "remarks.$.doneAt": done ? new Date() : null,
          "remarks.$.reply": done ? (input.reply ?? null) : remark.reply ?? null,
          updatedAt: new Date(),
        },
      },
    );
  }
  await logChange(actor, { action: `payroll.note_${input.action}`, entity: "payroll", entityId: month, reason: input.reply ?? remark.text });
  if (input.action === "done") {
    await notifyRoles(
      ["super_admin"],
      {
        kind: "payroll.note_done",
        title: `Accounts fixed a note on ${monthLabel(month)} payroll`,
        body: `${remark.empCode ? `${remark.empCode} ${remark.employeeName ?? ""}: ` : ""}${input.reply || remark.text}`,
        link: `/admin/payroll?month=${month}#note-${id}`,
      },
      actor,
    );
  }
  return { id, action: input.action };
}
