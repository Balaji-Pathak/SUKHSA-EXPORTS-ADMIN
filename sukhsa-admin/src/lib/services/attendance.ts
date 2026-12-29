import "server-only";
import { setTheka } from "./employees";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee } from "@/lib/schema";
import { calculateDay, FULL_DAY_MINUTES, isSundayDate, PayrollInputError } from "@/lib/payroll";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, MONTH_RE, TIME_RE } from "@/lib/dates";
import { diff, logChange } from "./audit";
import { assertMonthOpen } from "./locks";
import { assertAttendanceKeepsTheka } from "./theka";

// ---------- validation ----------

export const attendanceQuery = z.object({
  month: z.string().regex(MONTH_RE, "use YYYY-MM").optional(),
  date: z.string().regex(DATE_RE, "use YYYY-MM-DD").optional(),
  employeeId: z.string().optional(),
  status: z.enum(["open", "on_duty", "completed", "short_shift", "overtime", "sunday"]).optional(),
});

const timeOrNull = z.union([z.string().regex(TIME_RE, "use HH:MM"), z.literal(""), z.null()]).transform((v) => v || null);

export const attendanceInput = z.object({
  employeeId: z.string().min(1, "required"),
  date: z.string().regex(DATE_RE, "use YYYY-MM-DD"),
  inTime: z.string().regex(TIME_RE, "use HH:MM"),
  outTime: timeOrNull.default(null),
  pausedMinutes: z.coerce.number().int().min(0).max(1440).default(0),
  reason: z.string().trim().max(300).optional(),
});

export const attendancePatch = z.object({
  inTime: z.string().regex(TIME_RE, "use HH:MM").optional(),
  outTime: timeOrNull.optional(),
  pausedMinutes: z.coerce.number().int().min(0).max(1440).optional(),
  reason: z.string({ error: "please give a reason for the correction" }).trim().min(3, "please give a reason for the correction").max(300),
});

export const deleteInput = z.object({ reason: z.string({ error: "please give a reason" }).trim().min(3, "please give a reason").max(300) });

// ---------- helpers ----------

/** Payroll fields for a record (spec §1–2). No Out time yet -> still open, nothing calculated. */
export function compute(e: Pick<Employee, "breakMinutes">, date: string, inTime: string, outTime: string | null, pausedSeconds: number, otMinutes = 0) {
  if (!outTime) return { calc: null, status: "open" };
  try {
    const { date: _d, ...calc } = calculateDay({ date, inTime, outTime, pausedSeconds, breakMinutes: e.breakMinutes, otMinutes });
    void _d;
    return { calc, status: calc.status as string };
  } catch (err) {
    if (err instanceof PayrollInputError) throw new ApiError(400, err.message);
    throw err;
  }
}

// ---------- reads ----------

/** "2026-12" -> ["2026-12-06", "2026-12-13", …] */
const sundaysOf = (month: string) => {
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`).filter(isSundayDate);
};

/** `onlyEmployeeIds` limits results to a team (used for supervisors). */
export async function listAttendance(q: z.infer<typeof attendanceQuery>, onlyEmployeeIds?: string[]) {
  const db = await getDb();
  const filter: Record<string, unknown> = {};
  if (q.month) filter.month = q.month;
  if (q.date) filter.date = q.date;
  if (q.employeeId) filter.employeeId = q.employeeId;
  if (onlyEmployeeIds) filter.employeeId = q.employeeId ? (onlyEmployeeIds.includes(q.employeeId) ? q.employeeId : "__none__") : { $in: onlyEmployeeIds };
  // "open" = any shift without an Out time (Gate Desk "on_duty" or a manual entry).
  if (q.status === "open") filter.outTime = null;
  // "overtime" = a weekday with more than 8 hours worked (Net − 8h), or any Sunday work (all of it is over time)
  else if (q.status === "overtime") filter.$or = [{ "calc.netMinutes": { $gt: FULL_DAY_MINUTES } }, { "calc.isSunday": true, "calc.netMinutes": { $gt: 0 } }];
  // "sunday" = every record on a Sunday, shifts still open included (picked by date, not by the worked-out figures)
  else if (q.status === "sunday") filter.$and = [q.month ? { date: { $in: sundaysOf(q.month) } } : { "calc.isSunday": true }];
  else if (q.status) filter.status = q.status;
  if (!q.month && !q.date && !q.employeeId && !q.status) throw new ApiError(400, "Give a month, a date, an employeeId or a status");
  return db
    .collection<AttendanceRecord>(COLLECTIONS.attendance)
    .find(filter, { projection: { source: 0, legacy: 0 } })
    .sort({ date: -1, empCode: 1 })
    .limit(5000)
    .toArray();
}

// ---------- writes ----------

export async function createAttendance(input: z.infer<typeof attendanceInput>, actor: Actor) {
  const db = await getDb();
  const month = input.date.slice(0, 7);
  await assertMonthOpen(month);
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId });
  if (!emp) throw notFound("Employee");

  const pausedSeconds = input.pausedMinutes * 60;
  const { calc, status } = compute(emp, input.date, input.inTime, input.outTime, pausedSeconds);
  const now = new Date();
  const doc: AttendanceRecord = {
    _id: `${input.date}_${emp._id}`,
    employeeId: emp._id,
    empCode: emp.empCode,
    date: input.date,
    month,
    inTime: input.inTime,
    outTime: input.outTime,
    pausedSeconds,
    status,
    calc,
    syncedToSheet: false,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await db.collection<AttendanceRecord>(COLLECTIONS.attendance).insertOne(doc);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new ApiError(409, `${emp.empCode} already has a record on ${input.date}. Edit it instead.`);
    throw err;
  }
  await logChange(actor, { action: "attendance.create", entity: "attendance", entityId: doc._id, reason: input.reason, changes: diff(null, doc) });
  return doc;
}

export async function correctAttendance(id: string, patch: z.infer<typeof attendancePatch>, actor: Actor) {
  const db = await getDb();
  const col = db.collection<AttendanceRecord>(COLLECTIONS.attendance);
  const before = await col.findOne({ _id: id });
  if (!before) throw notFound("Attendance record");
  await assertMonthOpen(before.month);
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: before.employeeId });

  const inTime = patch.inTime ?? before.inTime;
  const outTime = patch.outTime !== undefined ? patch.outTime : before.outTime;
  const pausedSeconds = patch.pausedMinutes !== undefined ? patch.pausedMinutes * 60 : before.pausedSeconds;
  // A correction keeps the day's OT hours (Fill attendance OT field)
  const { calc, status } = compute(emp ?? { breakMinutes: 30 }, before.date, inTime, outTime, pausedSeconds, before.otMinutes ?? 0);
  // Theka work already recorded for this day must still fit in it.
  await assertAttendanceKeepsTheka(before.employeeId, before.month, new Map([[before.date, calc?.netMinutes ?? 0]]));

  const after = await col.findOneAndUpdate(
    { _id: id },
    { $set: { inTime, outTime, pausedSeconds, calc, status, updatedAt: new Date() } },
    { returnDocument: "after", projection: { source: 0, legacy: 0 } },
  );
  await logChange(actor, { action: "attendance.correct", entity: "attendance", entityId: id, reason: patch.reason, changes: diff(before, after) });
  return after!;
}

export async function deleteAttendance(id: string, reason: string, actor: Actor) {
  const db = await getDb();
  const col = db.collection<AttendanceRecord>(COLLECTIONS.attendance);
  const before = await col.findOne({ _id: id });
  if (!before) throw notFound("Attendance record");
  await assertMonthOpen(before.month);
  await assertAttendanceKeepsTheka(before.employeeId, before.month, new Map([[before.date, 0]]));
  await col.deleteOne({ _id: id });
  await logChange(actor, { action: "attendance.delete", entity: "attendance", entityId: id, reason, changes: diff(before, null) });
  return { deleted: id };
}

// ---------- Build Monthly Attendance (back-fill a whole month for one employee) ----------

export const buildMonthInput = z.object({
  month: z.string().regex(MONTH_RE, "use YYYY-MM"),
  days: z
    .array(
      z.object({
        date: z.string().regex(DATE_RE, "use YYYY-MM-DD"),
        inTime: z.string().regex(TIME_RE, "use HH:MM"),
        outTime: z.string().regex(TIME_RE, "use HH:MM"),
        pausedMinutes: z.coerce.number().int().min(0).max(1440).default(0),
        /** Overtime typed apart from In / Out, in minutes. Not sent (e.g. a sheet import) = keep the day's saved OT. */
        otMinutes: z.coerce.number().int().min(0).max(960, "overtime can be at most 16 hours").optional(),
      }),
    )
    .max(31),
  /** Days in the month that already have a record but are now unticked: delete them. */
  removeDates: z.array(z.string().regex(DATE_RE)).max(31).default([]),
  /** Month-end Theka work for this employee and month, in hours (sent by Fill attendance). */
  thekaHours: z.coerce.number().min(0).max(744).optional(),
  /** Tea cups taken in the month (x ₹2.50, deducted in payroll); null or 0 removes them. Sent only when changed. */
  teaCups: z.coerce.number().int("Tea cups must be a whole number").min(0).max(2000).nullable().optional(),
  /** PL / holiday days of the month (Sarvottam, permanent staff): the full list, sent only when changed. */
  plDates: z.array(z.string().regex(DATE_RE, "use YYYY-MM-DD")).max(31).optional(),
});

/**
 * Save a whole month for one employee in one go: creates missing days, updates changed days,
 * removes days that were unticked. Payroll is recalculated for every saved day. One activity-log entry.
 */
export async function buildMonth(employeeId: string, input: z.infer<typeof buildMonthInput>, actor: Actor) {
  if (!input.days.length && !input.removeDates.length && input.thekaHours === undefined && input.teaCups === undefined && input.plDates === undefined) throw new ApiError(400, "Tick at least one day");
  const db = await getDb();
  await assertMonthOpen(input.month);
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId });
  if (!emp) throw notFound("Employee");
  // Check the Theka number before saving any day, so a refused Theka never leaves the month half-saved.
  if (input.thekaHours !== undefined) {
    const { thekaTotals } = await import("./theka");
    if ((await thekaTotals({ months: [input.month], employeeId })).size > 0) {
      throw new ApiError(400, "This month's Theka comes from Theka work entries. Change it on the Theka work page.");
    }
  }
  const dates = new Set<string>();
  for (const d of input.days) {
    if (d.date.slice(0, 7) !== input.month) throw new ApiError(400, `${d.date} is not in ${input.month}`);
    if (dates.has(d.date)) throw new ApiError(400, `${d.date} appears twice`);
    dates.add(d.date);
  }
  const col = db.collection<AttendanceRecord>(COLLECTIONS.attendance);
  const existing = new Map(
    (await col.find({ employeeId, month: input.month }, { projection: { _id: 1, date: 1, inTime: 1, outTime: 1, pausedSeconds: 1, otMinutes: 1 } }).toArray()).map((r) => [r.date, r]),
  );

  const now = new Date();
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  /** date -> new worked minutes, to check recorded Theka work still fits */
  const changes = new Map<string, number>();
  const ops = input.days.map((d) => {
    const pausedSeconds = d.pausedMinutes * 60;
    const prev = existing.get(d.date);
    const otMinutes = d.otMinutes ?? prev?.otMinutes ?? 0;
    const { calc, status } = compute(emp, d.date, d.inTime, d.outTime, pausedSeconds, otMinutes);
    changes.set(d.date, calc?.netMinutes ?? 0);
    if (!prev) created++;
    else if (prev.inTime === d.inTime && prev.outTime === d.outTime && (prev.pausedSeconds ?? 0) === pausedSeconds && (prev.otMinutes ?? 0) === otMinutes) unchanged++;
    else updated++;
    return {
      updateOne: {
        filter: { employeeId, date: d.date },
        update: {
          $set: { inTime: d.inTime, outTime: d.outTime, pausedSeconds, otMinutes, calc, status, isPaused: false, pausedAtMs: null, empCode: emp.empCode, updatedAt: now },
          $setOnInsert: { _id: `${d.date}_${employeeId}`, employeeId, date: d.date, month: input.month, syncedToSheet: false, createdAt: now },
        },
        upsert: true,
      },
    };
  });
  const toRemove = input.removeDates.filter((d) => d.slice(0, 7) === input.month && !dates.has(d) && existing.has(d));
  for (const d of toRemove) changes.set(d, 0);
  await assertAttendanceKeepsTheka(employeeId, input.month, changes);
  // PL days are checked before anything is saved (a PL day may also be Present: both are paid).
  let pl: string[] | null = null;
  if (input.plDates !== undefined) {
    const after = new Set([...[...existing.keys()].filter((d) => !toRemove.includes(d)), ...dates]);
    pl = await (await import("./pl")).checkPlDates(emp, input.month, input.plDates, after);
  }

  if (ops.length) await col.bulkWrite(ops as never, { ordered: true });
  if (toRemove.length) await col.deleteMany({ employeeId, date: { $in: toRemove } });

  await logChange(actor, {
    action: "attendance.build_month",
    entity: "attendance",
    entityId: `${input.month}_${employeeId}`,
    reason: `Built monthly attendance for ${emp.empCode}`,
    changes: {
      "days added": { from: null, to: created },
      "days changed": { from: null, to: updated },
      "days removed": { from: null, to: toRemove.length },
    },
  });
  // Theka for the month (logged separately when it changes)
  if (input.thekaHours !== undefined) await setTheka(employeeId, input.month, input.thekaHours, actor);
  // Tea cups for the month (cups x ₹2.50 is deducted in payroll)
  if (input.teaCups !== undefined) await (await import("./tea")).setTeaCups(employeeId, input.month, input.teaCups, actor);
  // PL / holiday days of the month (Sarvottam)
  const plRes = pl ? await (await import("./pl")).savePlDates(emp, input.month, pl, actor) : null;
  return { created, updated, unchanged, removed: toRemove.length, plAdded: plRes?.added ?? 0, plRemoved: plRes?.removed ?? 0 };
}
