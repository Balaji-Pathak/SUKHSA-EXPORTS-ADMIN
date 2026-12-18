import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type Tool, type ToolIssue } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { diff, logChange } from "./audit";

/**
 * Store › Tools & Equipment: the tools the factory owns, who has which tool now, and the full history.
 *   A tool has a total quantity. Issuing gives pieces to an employee for some work; returning takes them back
 *   with their condition (OK / damaged / lost). Lost pieces come off the tool's total.
 *   Available = total − pieces out with employees. Nothing here touches stock, attendance or pay.
 * Admin, the CEO and Supervisors use it (guards don't).
 */

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const tools = db.collection<Tool>(COLLECTIONS.tools);
  const issues = db.collection<ToolIssue>(COLLECTIONS.toolIssues);
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.tools] ?? []).map(([spec, opts]) => tools.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.toolIssues] ?? []).map(([spec, opts]) => issues.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[tools] index setup failed:", e);
  });
  await ready;
  return { db, tools, issues };
}

const oid = (id: string, what: string) => {
  if (!ObjectId.isValid(id)) throw notFound(what);
  return new ObjectId(id);
};
const keyOf = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();
const note = z.string().trim().max(300, "Note is too long").optional().transform((s) => s || null);
const qty = (what: string) => z.coerce.number({ message: `Enter the ${what}` }).int(`${what[0]!.toUpperCase()}${what.slice(1)} must be a whole number`).min(1, `${what[0]!.toUpperCase()}${what.slice(1)} must be 1 or more`).max(10000);
const day = z.string().regex(DATE_RE, "Choose the date").refine((d) => d <= todayIST(), "The date can't be in the future");

// ---------- tools ----------

export const toolInput = z.object({
  name: z.string({ message: "Write the tool name" }).trim().min(2, "Write the tool name").max(80),
  code: z.string().trim().max(30).optional().transform((s) => s ?? ""),
  totalQty: qty("quantity"),
  note,
});
export const toolPatch = toolInput.partial().extend({ active: z.boolean().optional() });

/** Every tool with how many are out with employees and how many are available. */
export async function listTools(opts: { includeInactive?: boolean } = {}) {
  const { tools, issues } = await cols();
  const [all, out] = await Promise.all([
    tools.find(opts.includeInactive ? {} : { active: true }).sort({ nameKey: 1 }).toArray(),
    issues.aggregate<{ _id: string; qty: number }>([{ $match: { returned: null } }, { $group: { _id: "$toolId", qty: { $sum: "$qty" } } }]).toArray(),
  ]);
  const outBy = new Map(out.map((o) => [o._id, o.qty]));
  return all.map((t) => ({ ...t, out: outBy.get(String(t._id)) ?? 0, available: t.totalQty - (outBy.get(String(t._id)) ?? 0) }));
}

export async function createTool(input: z.infer<typeof toolInput>, actor: Actor) {
  const { tools } = await cols();
  const now = new Date();
  const doc: Tool = { name: input.name.replace(/\s+/g, " "), nameKey: keyOf(input.name), code: input.code, totalQty: input.totalQty, note: input.note, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
  const res = await tools.insertOne(doc).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${doc.name}" is already in the tool list`);
    throw e;
  });
  doc._id = res.insertedId;
  await logChange(actor, { action: "tool.add", entity: "tool", entityId: String(doc._id), changes: diff(null, { tool: doc.name, code: doc.code || null, quantity: doc.totalQty }) });
  return doc;
}

export async function updateTool(id: string, patch: z.infer<typeof toolPatch>, actor: Actor) {
  const { tools, issues } = await cols();
  const before = await tools.findOne({ _id: oid(id, "Tool") });
  if (!before) throw notFound("Tool");
  const set: Partial<Tool> = { updatedAt: new Date() };
  if (patch.name !== undefined) Object.assign(set, { name: patch.name.replace(/\s+/g, " "), nameKey: keyOf(patch.name) });
  if (patch.code !== undefined) set.code = patch.code;
  if (patch.note !== undefined) set.note = patch.note;
  if (patch.active !== undefined) set.active = patch.active;
  if (patch.totalQty !== undefined) {
    const [o] = await issues.aggregate<{ qty: number }>([{ $match: { toolId: id, returned: null } }, { $group: { _id: null, qty: { $sum: "$qty" } } }]).toArray();
    if (patch.totalQty < (o?.qty ?? 0)) throw new ApiError(400, `${o!.qty} of this tool are out with employees: the quantity can't be less than that`);
    set.totalQty = patch.totalQty;
  }
  if (patch.active === false) {
    const out = await issues.countDocuments({ toolId: id, returned: null });
    if (out) throw new ApiError(409, "Take this tool back from the employees first, then remove it");
  }
  await tools.updateOne({ _id: before._id }, { $set: set }).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${set.name}" is already in the tool list`);
    throw e;
  });
  const after = { ...before, ...set };
  // The tool's name on its issues follows a rename, so history and lists stay readable.
  if (set.name && set.name !== before.name) await issues.updateMany({ toolId: id }, { $set: { toolName: set.name } });
  await logChange(actor, { action: "tool.update", entity: "tool", entityId: id, changes: diff({ tool: before.name, code: before.code || null, quantity: before.totalQty, note: before.note, active: before.active }, { tool: after.name, code: after.code || null, quantity: after.totalQty, note: after.note, active: after.active }) });
  return after;
}

// ---------- issue / return ----------

export const issueInput = z.object({
  toolId: z.string({ message: "Choose the tool" }).min(1, "Choose the tool"),
  employeeId: z.string({ message: "Choose the employee" }).min(1, "Choose the employee"),
  qty: qty("quantity"),
  date: day,
  purpose: z.string({ message: "Write what work it is for" }).trim().min(2, "Write what work it is for").max(200, "Too long"),
  note,
});
export const returnInput = z.object({
  date: day,
  condition: z.enum(["ok", "damaged", "lost"], { error: "Choose the condition" }),
  note,
});

export async function issueTool(input: z.infer<typeof issueInput>, actor: Actor) {
  const { db, tools, issues } = await cols();
  const tool = await tools.findOne({ _id: oid(input.toolId, "Tool"), active: true });
  if (!tool) throw new ApiError(400, "Choose a tool from the list");
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId, active: true });
  if (!emp) throw new ApiError(400, "Choose an active employee from the list");
  const [o] = await issues.aggregate<{ qty: number }>([{ $match: { toolId: input.toolId, returned: null } }, { $group: { _id: null, qty: { $sum: "$qty" } } }]).toArray();
  const available = tool.totalQty - (o?.qty ?? 0);
  if (input.qty > available) throw new ApiError(400, available > 0 ? `Only ${available} ${tool.name} available (the rest are out with employees)` : `No ${tool.name} available: all are out with employees`);
  const now = new Date();
  const doc: ToolIssue = {
    toolId: input.toolId, toolName: tool.name, employeeId: emp._id, empCode: emp.empCode, employeeName: emp.name,
    qty: input.qty, date: input.date, purpose: input.purpose, note: input.note, issuedBy: actor.name?.trim() || actor.email, returned: null, createdAt: now, updatedAt: now,
  };
  const res = await issues.insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, { action: "tool.issue", entity: "tool", entityId: input.toolId, changes: diff(null, { tool: tool.name, employee: `${emp.name} (${emp.empCode})`, quantity: input.qty, date: input.date, "for work": input.purpose }) });
  return doc;
}

export async function returnTool(issueId: string, input: z.infer<typeof returnInput>, actor: Actor) {
  const { tools, issues } = await cols();
  const issue = await issues.findOne({ _id: oid(issueId, "Tool issue") });
  if (!issue) throw notFound("Tool issue");
  if (issue.returned) throw new ApiError(409, "This tool was already taken back");
  if (input.date < issue.date) throw new ApiError(400, "The return date can't be before the issue date");
  const returned = { date: input.date, condition: input.condition, note: input.note, by: actor.name?.trim() || actor.email, at: new Date() };
  await issues.updateOne({ _id: issue._id }, { $set: { returned, updatedAt: new Date() } });
  // Lost pieces are gone: the tool's total goes down by them.
  if (input.condition === "lost") await tools.updateOne({ _id: new ObjectId(issue.toolId) }, { $inc: { totalQty: -issue.qty }, $set: { updatedAt: new Date() } });
  await logChange(actor, { action: "tool.return", entity: "tool", entityId: issue.toolId, changes: diff(null, { tool: issue.toolName, employee: `${issue.employeeName} (${issue.empCode})`, quantity: issue.qty, returned: input.date, condition: CONDITION_TEXT[input.condition] }) });
  return { ...issue, returned };
}

/** A wrong entry: removes an issue that is still open (a returned one stays as history). */
export async function deleteIssue(issueId: string, actor: Actor) {
  const { issues } = await cols();
  const issue = await issues.findOne({ _id: oid(issueId, "Tool issue") });
  if (!issue) throw notFound("Tool issue");
  if (issue.returned) throw new ApiError(409, "A returned tool stays in the history");
  await issues.deleteOne({ _id: issue._id });
  await logChange(actor, { action: "tool.issue_delete", entity: "tool", entityId: issue.toolId, changes: diff({ tool: issue.toolName, employee: `${issue.employeeName} (${issue.empCode})`, quantity: issue.qty, date: issue.date }, null) });
  return { deleted: true };
}

const CONDITION_TEXT = { ok: "OK", damaged: "Damaged", lost: "Lost" } as const;

export interface IssueFilter {
  open?: boolean;
  toolId?: string;
  employeeId?: string;
  q?: string;
}

/** Issues, open ones first then newest first (at most 500). */
export async function listIssues(f: IssueFilter = {}) {
  const { issues } = await cols();
  const q: Record<string, unknown> = {};
  if (f.open) q.returned = null;
  if (f.toolId) q.toolId = f.toolId;
  if (f.employeeId) q.employeeId = f.employeeId;
  if (f.q?.trim()) {
    const rx = new RegExp(f.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ toolName: rx }, { employeeName: rx }, { empCode: rx }, { purpose: rx }];
  }
  return issues.find(q).sort({ date: -1, createdAt: -1 }).limit(500).toArray();
}

export const toolView = (t: Awaited<ReturnType<typeof listTools>>[number]) => ({
  id: String(t._id), name: t.name, code: t.code, totalQty: t.totalQty, out: t.out, available: t.available, note: t.note, active: t.active,
});
export const issueView = (i: ToolIssue) => ({
  id: String(i._id), toolId: i.toolId, toolName: i.toolName, employeeId: i.employeeId, empCode: i.empCode, employeeName: i.employeeName,
  qty: i.qty, date: i.date, purpose: i.purpose, note: i.note, issuedBy: i.issuedBy,
  returned: i.returned ? { date: i.returned.date, condition: i.returned.condition, note: i.returned.note, by: i.returned.by } : null,
});
export type ToolView = ReturnType<typeof toolView>;
export type IssueView = ReturnType<typeof issueView>;
