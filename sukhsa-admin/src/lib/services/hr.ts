import "server-only";
import { ObjectId, type Collection } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type EmployeeExit, type HrLetter } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { DATE_RE, currentMonthIST, monthLabel, todayIST } from "@/lib/dates";
import { DEFAULT_NOTICE_DAYS, EXIT_LETTERS, EXIT_REASON_MAX, EXIT_STATUS, EXIT_TYPES, LETTER_TYPES, MAX_NOTICE_DAYS, WARNING_LEVELS, daysBetween, letterText, type ExitStatus, type LetterData, type LetterType } from "@/lib/hr/letters";
import { logChange } from "./audit";

/**
 * HR › Leaves & Letters (CEO and Admin): exits (resignation / termination) and the letters issued.
 * An exit is "serving" during the notice; once its last working day has passed it becomes "left" and the employee
 * is made inactive (old attendance, payroll and letters stay). Letters save their exact text when issued.
 */

const cache: Partial<Record<string, Promise<unknown>>> = {};
async function col<T extends object>(name: string): Promise<Collection<T>> {
  const c = (await getDb()).collection<T>(name);
  cache[name] ??= Promise.all((INDEXES[name] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    delete cache[name];
    console.error(`[hr] index setup failed (${name}):`, e);
  });
  await cache[name];
  return c;
}
const exits = () => col<EmployeeExit>(COLLECTIONS.exits);
const letters = () => col<HrLetter>(COLLECTIONS.hrLetters);
const who = (a: Actor) => a.name?.trim() || a.email;

async function nextNo(counter: string, prefix: string) {
  const r = await (await getDb()).collection<{ _id: string; seq: number }>(COLLECTIONS.settings).findOneAndUpdate({ _id: counter }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `${prefix}-${String(r?.seq ?? 1).padStart(4, "0")}`;
}
async function employeeOf(id: string) {
  const e = await (await getDb()).collection<Employee>(COLLECTIONS.employees).findOne({ _id: id });
  if (!e) throw notFound("Employee");
  return e;
}
const oid = (id: string, what: string) => {
  if (!ObjectId.isValid(id)) throw notFound(what);
  return new ObjectId(id);
};

// ---------- exits ----------

export const exitView = (x: EmployeeExit) => ({
  id: String(x._id),
  exitNo: x.exitNo,
  employeeId: x.employeeId,
  empCode: x.empCode,
  employeeName: x.employeeName,
  department: x.department,
  type: x.type,
  noticeDate: x.noticeDate,
  noticeDays: x.noticeDays,
  lastDay: x.lastDay,
  reason: x.reason,
  status: x.status,
  closed: x.closed ? { how: x.closed.how, note: x.closed.note, by: x.closed.by, at: x.closed.at.toISOString() } : null,
  createdByName: x.createdByName,
  createdAt: x.createdAt.toISOString(),
});
export type ExitView = ReturnType<typeof exitView>;

const SYSTEM: Actor = { id: "system", email: "system", name: "System (exit)", role: "super_admin" };

/** Exits whose last working day has passed: Left, and the employee inactive. Runs at most once a minute per server. */
let settledAt = 0;
export async function settleExits(force = false) {
  if (!force && Date.now() - settledAt < 60_000) return 0;
  settledAt = Date.now();
  const c = await exits();
  const due = await c.find({ status: "serving", lastDay: { $lt: todayIST() } }).toArray();
  for (const x of due) await markLeft(x, SYSTEM);
  return due.length;
}
async function markLeft(x: EmployeeExit, actor: Actor) {
  const r = await (await exits()).updateOne({ _id: x._id, status: "serving" }, { $set: { status: "left", leftAt: new Date(), updatedAt: new Date() } });
  if (!r.modifiedCount) return;
  const emps = (await getDb()).collection<Employee>(COLLECTIONS.employees);
  const e = await emps.findOneAndUpdate({ _id: x.employeeId, active: true }, { $set: { active: false, updatedAt: new Date() } });
  await logChange(actor, { action: "exit.left", entity: "exit", entityId: String(x._id), changes: { [x.exitNo]: { from: EXIT_STATUS.serving, to: `${EXIT_STATUS.left} (last day ${x.lastDay})` } } });
  if (e) await logChange(actor, { action: "employee.deactivate", entity: "employee", entityId: x.employeeId, changes: { active: { from: true, to: false }, why: { from: null, to: `${EXIT_TYPES[x.type]} ${x.exitNo}` } } });
}

export async function listExits(f: { status?: ExitStatus; employeeId?: string } = {}) {
  await settleExits();
  const q: Record<string, unknown> = {};
  if (f.status) q.status = f.status;
  if (f.employeeId) q.employeeId = f.employeeId;
  return (await (await exits()).find(q).sort({ createdAt: -1 }).limit(500).toArray()).map(exitView);
}

const reasonText = z.string().trim().max(EXIT_REASON_MAX, "Reason is too long").nullable().optional().transform((s) => s || null);
export const exitInput = z
  .object({
    employeeId: z.string({ message: "Choose the employee" }).trim().min(1, "Choose the employee"),
    type: z.enum(Object.keys(EXIT_TYPES) as [keyof typeof EXIT_TYPES], { error: "Choose resignation or termination" }),
    noticeDate: z.string().regex(DATE_RE, "Choose the date it was given"),
    noticeDays: z.coerce.number().int("Whole days only").min(0, "Notice can't be negative").max(MAX_NOTICE_DAYS, `At most ${MAX_NOTICE_DAYS} days`).default(DEFAULT_NOTICE_DAYS),
    lastDay: z.string().regex(DATE_RE, "Choose the last working day"),
    reason: reasonText,
  })
  .superRefine((v, ctx) => {
    if (v.noticeDate > todayIST()) ctx.addIssue({ code: "custom", path: ["noticeDate"], message: "The date given can't be in the future" });
    if (v.lastDay < v.noticeDate) ctx.addIssue({ code: "custom", path: ["lastDay"], message: "The last working day can't be before the date given" });
    if (daysBetween(v.noticeDate, v.lastDay) > MAX_NOTICE_DAYS + 31) ctx.addIssue({ code: "custom", path: ["lastDay"], message: "The last working day is too far away" });
    if (v.type === "termination" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Write the reason for the termination" });
  });

export async function createExit(input: z.infer<typeof exitInput>, actor: Actor) {
  const e = await employeeOf(input.employeeId);
  if (!e.active) throw new ApiError(400, `${e.name} is already inactive`);
  const c = await exits();
  if (await c.findOne({ employeeId: e._id, open: true })) throw new ApiError(409, `${e.name} already has an exit`);
  const now = new Date();
  const doc: EmployeeExit = {
    exitNo: await nextNo("exit_counter", "EX"),
    employeeId: e._id,
    empCode: e.empCode,
    employeeName: e.name,
    department: e.department,
    type: input.type,
    noticeDate: input.noticeDate,
    noticeDays: input.noticeDays,
    lastDay: input.lastDay,
    reason: input.reason ?? null,
    status: "serving",
    open: true,
    createdBy: actor.email,
    createdByName: who(actor),
    createdAt: now,
    updatedAt: now,
  };
  try {
    doc._id = (await c.insertOne(doc)).insertedId;
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new ApiError(409, `${e.name} already has an exit`);
    throw err;
  }
  await logChange(actor, { action: "exit.create", entity: "exit", entityId: String(doc._id), changes: { [doc.exitNo]: { from: null, to: `${EXIT_TYPES[doc.type]} · ${e.name} (${e.empCode}) · last day ${doc.lastDay}` } } });
  // Entered after the last day: left straight away
  if (doc.lastDay < todayIST()) await markLeft(doc, actor);
  return exitView((await c.findOne({ _id: doc._id }))!);
}

async function exitDoc(id: string) {
  const x = await (await exits()).findOne({ _id: oid(id, "Exit") });
  if (!x) throw notFound("Exit");
  return x;
}

export const exitEditInput = z.object({ lastDay: z.string().regex(DATE_RE, "Choose the last working day").optional(), noticeDays: z.coerce.number().int().min(0).max(MAX_NOTICE_DAYS).optional(), reason: reasonText });
/** While serving notice: change the last working day, notice days or reason. */
export async function updateExit(id: string, input: z.infer<typeof exitEditInput>, actor: Actor) {
  const x = await exitDoc(id);
  if (x.status !== "serving") throw new ApiError(409, "Only an exit that is serving notice can be changed");
  const set: Partial<EmployeeExit> = {};
  if (input.lastDay && input.lastDay !== x.lastDay) {
    if (input.lastDay < x.noticeDate) throw new ApiError(400, "The last working day can't be before the date given");
    set.lastDay = input.lastDay;
  }
  if (input.noticeDays !== undefined && input.noticeDays !== x.noticeDays) set.noticeDays = input.noticeDays;
  if (input.reason !== undefined && (input.reason ?? null) !== x.reason) {
    if (x.type === "termination" && !input.reason) throw new ApiError(400, "Write the reason for the termination");
    set.reason = input.reason ?? null;
  }
  if (!Object.keys(set).length) return exitView(x);
  await (await exits()).updateOne({ _id: x._id }, { $set: { ...set, updatedAt: new Date() } });
  const label = { lastDay: "Last working day", noticeDays: "Notice days", reason: "Reason" } as const;
  await logChange(actor, { action: "exit.update", entity: "exit", entityId: id, changes: Object.fromEntries(Object.keys(set).map((k) => [`${x.exitNo} ${label[k as keyof typeof label]}`, { from: x[k as keyof EmployeeExit] ?? null, to: set[k as keyof EmployeeExit] ?? null }])) });
  const after = await exitDoc(id);
  if (after.lastDay < todayIST()) await markLeft(after, actor);
  return exitView(await exitDoc(id));
}

export const closeExitInput = z.object({ note: z.string().trim().max(300, "Note is too long").nullable().optional().transform((s) => s || null) });
/** Serving: withdraw (the employee stays). Left: undo (entered by mistake; the employee is made active again). */
export async function closeExit(id: string, how: "withdrawn" | "undone", input: z.infer<typeof closeExitInput>, actor: Actor) {
  const x = await exitDoc(id);
  if (how === "withdrawn" && x.status !== "serving") throw new ApiError(409, "Only an exit that is serving notice can be withdrawn");
  if (how === "undone" && x.status !== "left") throw new ApiError(409, "Only an exit marked Left can be undone");
  const r = await (await exits()).updateOne({ _id: x._id, status: x.status }, { $set: { status: "withdrawn", open: false, closed: { how, note: input.note ?? null, by: who(actor), at: new Date() }, updatedAt: new Date() } });
  if (!r.modifiedCount) throw new ApiError(409, "This exit was just changed. Reload and try again.");
  await logChange(actor, { action: how === "withdrawn" ? "exit.withdraw" : "exit.undo", entity: "exit", entityId: id, changes: { [x.exitNo]: { from: EXIT_STATUS[x.status], to: how === "withdrawn" ? "Withdrawn" : "Undone" }, ...(input.note ? { note: { from: null, to: input.note } } : {}) } });
  if (how === "undone") {
    const db = await getDb();
    const emps = db.collection<Employee>(COLLECTIONS.employees);
    const clash = await emps.findOne({ _id: { $ne: x.employeeId }, empCode: x.empCode, active: true });
    if (clash) throw new ApiError(409, `The exit is undone, but ${x.empCode} now belongs to ${clash.name}, so ${x.employeeName} stays inactive. Change one code, then make them active on the Employees page.`);
    const e = await emps.findOneAndUpdate({ _id: x.employeeId, active: false }, { $set: { active: true, updatedAt: new Date() } });
    if (e) await logChange(actor, { action: "employee.reactivate", entity: "employee", entityId: x.employeeId, changes: { active: { from: false, to: true }, why: { from: null, to: `${x.exitNo} undone` } } });
  }
  return exitView(await exitDoc(id));
}

/** Full & final summary: the last month's pay so far, advance still due and PL days this year. Nothing is paid by it. */
export async function exitSettlement(id: string) {
  const x = await exitDoc(id);
  const month = x.lastDay.slice(0, 7);
  const { monthlyPayroll } = await import("./payroll");
  const { advanceStatus } = await import("./advance");
  const [pay, adv] = await Promise.all([monthlyPayroll(month), advanceStatus(x.employeeId, currentMonthIST() > month ? currentMonthIST() : month)]);
  const row = pay.rows.find((r) => r.employeeId === x.employeeId);
  let plDays = 0;
  if (pay.switches.pl) {
    const { plDates } = await import("./pl");
    const year = x.lastDay.slice(0, 4);
    const months = Array.from({ length: Number(x.lastDay.slice(5, 7)) }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
    const pl = await plDates({ months, employeeId: x.employeeId });
    plDays = [...pl.values()].reduce((s, d) => s + d.length, 0);
  }
  return {
    exit: exitView(x),
    month,
    monthLabel: monthLabel(month),
    presentDays: row?.presentDays ?? 0,
    workingHours: row?.workingHours ?? 0,
    payable: row?.payableAmount ?? 0,
    pf: row?.pf ?? 0,
    esi: row?.esi ?? 0,
    tea: row?.teaAmount ?? 0,
    advanceCut: row?.advance ?? 0,
    inHand: row?.inHand ?? 0,
    advanceDue: adv.dueNow,
    plOn: pay.switches.pl,
    plDays,
    year: x.lastDay.slice(0, 4),
    runStatus: pay.run?.status ?? "draft",
  };
}
export type ExitSettlement = Awaited<ReturnType<typeof exitSettlement>>;

// ---------- letters ----------

export const letterView = (l: HrLetter) => ({
  id: String(l._id),
  letterNo: l.letterNo,
  type: l.type,
  typeLabel: LETTER_TYPES[l.type],
  employeeId: l.employeeId,
  empCode: l.empCode,
  employeeName: l.employeeName,
  date: l.date,
  exitId: l.exitId,
  text: l.text,
  cancelled: l.cancelled ? { reason: l.cancelled.reason, by: l.cancelled.by, at: l.cancelled.at.toISOString() } : null,
  createdByName: l.createdByName,
  createdAt: l.createdAt.toISOString(),
});
export type LetterView = ReturnType<typeof letterView>;

export async function listLetters(f: { type?: LetterType; employeeId?: string; q?: string } = {}) {
  const q: Record<string, unknown> = {};
  if (f.type) q.type = f.type;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.q) {
    const re = new RegExp(f.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ employeeName: re }, { empCode: re }, { letterNo: re }];
  }
  return (await (await letters()).find(q).sort({ createdAt: -1 }).limit(500).toArray()).map(letterView);
}

const opt = (max: number) => z.string().trim().max(max, "Too long").optional().transform((s) => s || undefined);
export const letterInput = z
  .object({
    type: z.enum(Object.keys(LETTER_TYPES) as [LetterType], { error: "Choose the letter" }),
    employeeId: z.string({ message: "Choose the employee" }).trim().min(1, "Choose the employee"),
    date: z.string().regex(DATE_RE, "Choose the letter date"),
    exitId: z.string().trim().optional().transform((s) => s || undefined),
    designation: opt(60),
    workingHours: opt(80),
    probationMonths: z.coerce.number().int().min(0, "Probation can't be negative").max(24, "At most 24 months").optional(),
    reason: opt(500),
    incidentDate: z.string().regex(DATE_RE).optional().or(z.literal("").transform(() => undefined)),
    level: z.enum(Object.keys(WARNING_LEVELS) as [keyof typeof WARNING_LEVELS]).optional(),
    purpose: opt(120),
    remarks: opt(500),
  })
  .superRefine((v, ctx) => {
    if (v.date > todayIST()) ctx.addIssue({ code: "custom", path: ["date"], message: "The letter date can't be in the future" });
    if (v.type === "offer" && !v.designation) ctx.addIssue({ code: "custom", path: ["designation"], message: "Write the designation" });
    if (v.type === "warning" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Write what the warning is for" });
    if (EXIT_LETTERS.includes(v.type) && !v.exitId) ctx.addIssue({ code: "custom", path: ["exitId"], message: "This letter is made from an exit: record the exit first" });
  });
export type LetterInput = z.infer<typeof letterInput>;

/** The last 3 completed months' in-hand pay (months with pay only). */
async function salaryMonths(employeeId: string) {
  const { monthlyPayrolls } = await import("./payroll");
  const cur = currentMonthIST();
  // The 3 months before this one, oldest first
  const months = [3, 2, 1].map((k) => new Date(Date.UTC(+cur.slice(0, 4), +cur.slice(5, 7) - 1 - k, 1)).toISOString().slice(0, 7));
  const pays = await monthlyPayrolls(months);
  return months
    .map((m, i) => ({ label: monthLabel(m), amount: pays[i]?.rows.find((r) => r.employeeId === employeeId)?.inHand ?? 0 }))
    .filter((m) => m.amount > 0);
}

/** The letter's data: the employee's details (now), the exit (for exit letters) and what was typed. */
async function letterData(input: LetterInput) {
  const e = await employeeOf(input.employeeId);
  let exit: EmployeeExit | null = null;
  if (EXIT_LETTERS.includes(input.type)) {
    exit = await exitDoc(input.exitId!);
    if (exit.employeeId !== e._id) throw new ApiError(400, "That exit is for another employee");
    if (exit.status === "withdrawn") throw new ApiError(400, "That exit was withdrawn");
    if (input.type === "termination" && exit.type !== "termination") throw new ApiError(400, "A termination letter needs a termination exit");
  }
  const d: LetterData = {
    company: COMPANY.name,
    name: e.name,
    empCode: e.empCode,
    department: e.department,
    fatherName: e.fatherName || undefined,
    joiningDate: e.payslip?.doj ?? "",
    basicPay: e.basicPay || undefined,
    hourlyRate: e.hourlyRate || undefined,
    designation: input.designation,
    workingHours: input.workingHours,
    probationMonths: input.probationMonths,
    reason: input.reason,
    incidentDate: input.incidentDate,
    level: input.level,
    purpose: input.purpose,
    remarks: input.remarks,
    ...(exit ? { exitType: exit.type, lastDay: exit.lastDay, noticeDate: exit.noticeDate, exitReason: exit.reason ?? undefined } : {}),
    ...(input.type === "salary" ? { salaryMonths: await salaryMonths(e._id) } : {}),
  };
  return { e, exit, text: letterText(input.type, d) };
}

/** The letter as it would be issued (for the preview). Saves nothing. */
export async function previewLetter(input: LetterInput) {
  return (await letterData(input)).text;
}

export async function createLetter(input: LetterInput, actor: Actor) {
  const { e, exit, text } = await letterData(input);
  const { type, employeeId: _e, date, exitId: _x, ...inputs } = input;
  const doc: HrLetter = {
    letterNo: await nextNo("letter_counter", "HR"),
    type,
    employeeId: e._id,
    empCode: e.empCode,
    employeeName: e.name,
    date,
    exitId: exit ? String(exit._id) : null,
    inputs: Object.fromEntries(Object.entries(inputs).filter(([, v]) => v !== undefined)),
    text,
    cancelled: null,
    createdBy: actor.email,
    createdByName: who(actor),
    createdAt: new Date(),
  };
  doc._id = (await (await letters()).insertOne(doc)).insertedId;
  await logChange(actor, { action: "letter.create", entity: "letter", entityId: String(doc._id), changes: { [doc.letterNo]: { from: null, to: `${LETTER_TYPES[type]} · ${e.name} (${e.empCode})` } } });
  return letterView(doc);
}

export const cancelLetterInput = z.object({ reason: z.string({ message: "Write why it is cancelled" }).trim().min(3, "Write why it is cancelled").max(300, "Too long") });
export async function cancelLetter(id: string, input: z.infer<typeof cancelLetterInput>, actor: Actor) {
  const c = await letters();
  const l = await c.findOne({ _id: oid(id, "Letter") });
  if (!l) throw notFound("Letter");
  if (l.cancelled) throw new ApiError(409, "This letter is already cancelled");
  await c.updateOne({ _id: l._id }, { $set: { cancelled: { reason: input.reason, by: who(actor), at: new Date() } } });
  await logChange(actor, { action: "letter.cancel", entity: "letter", entityId: id, changes: { [l.letterNo]: { from: LETTER_TYPES[l.type], to: `Cancelled: ${input.reason}` } } });
  return letterView((await c.findOne({ _id: l._id }))!);
}
