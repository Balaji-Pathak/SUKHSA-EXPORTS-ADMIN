import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type CycleTime, type WorkLog, type WorkOptionDoc } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DEPARTMENTS, DEPT_LABEL, OPERATIONS, WORK_MANAGEMENT, applyWorkOptions, chakkiPartsFor, deptId, hasChakki, isBaseDepartment, isBasePart, type WorkOption } from "@/lib/work-log";
import { logChange } from "./audit";

/**
 * Production Setup: departments, operations and Chakki parts added to Daily Production's lists. They are merged
 * into the built-in lists (applyWorkOptions) on the server before every check and in the browser by the pages.
 * Built-in ones can't be removed; an added one can be removed only while no work and no cycle time uses it.
 */

function assertEnabled() {
  if (!WORK_MANAGEMENT) throw new ApiError(404, "Daily Production is not used in this company");
}

let ready: Promise<unknown> | null = null;
async function col() {
  const c = (await getDb()).collection<WorkOptionDoc>(COLLECTIONS.workOptions);
  ready ??= Promise.all((INDEXES[COLLECTIONS.workOptions] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[work-options] index setup failed:", e);
  });
  await ready;
  return c;
}

export const workOptionView = (o: WorkOptionDoc) => ({ id: String(o._id), kind: o.kind, department: o.department, value: o.value, parts: !!o.parts, createdBy: o.createdBy, createdAt: o.createdAt.toISOString() });
export type WorkOptionView = ReturnType<typeof workOptionView>;

export async function listWorkOptions() {
  assertEnabled();
  return (await (await col()).find({}).sort({ createdAt: 1 }).toArray()).map(workOptionView);
}

// Read at most every 20 seconds per server, so something added on one server shows up on the others quickly.
let cache: { at: number; list: WorkOption[] } | null = null;
/** Merge the added departments, operations and parts into the lists. Returns them (for the browser). */
export async function loadWorkOptions(): Promise<WorkOption[]> {
  if (!WORK_MANAGEMENT) return [];
  if (!cache || Date.now() - cache.at > 20_000) {
    try {
      const list = (await (await col()).find({}, { projection: { kind: 1, department: 1, value: 1, parts: 1 } }).sort({ createdAt: 1 }).toArray()).map((o) => ({ kind: o.kind, department: o.department, value: o.value, parts: !!o.parts }));
      cache = { at: Date.now(), list };
    } catch (e) {
      console.error("[work-options] could not read Production Setup:", e);
      cache ??= { at: 0, list: [] };
    }
  }
  applyWorkOptions(cache.list);
  return cache.list;
}
const forget = () => {
  cache = null;
};

const tidy = (v: string) => v.trim().replace(/\s+/g, " ");
export const workOptionInput = z.object({
  kind: z.enum(["department", "operation", "part", "hide"], { error: "Choose what to add" }),
  department: z.string().trim().default(""),
  value: z
    .string()
    .transform(tidy)
    .pipe(z.string().min(1, "Type the name").max(40, "At most 40 characters")),
  parts: z.boolean().optional(),
  /** Adding a Chakki part: the built-in part it replaces (rename). That part is taken off the list; old entries keep it. */
  replaces: z.string().trim().max(40).optional(),
});
export type WorkOptionInput = z.infer<typeof workOptionInput>;

const kindText = { department: "department", operation: "operation", part: "Chakki part", hide: "Hidden built-in part" } as const;

export async function addWorkOption(input: WorkOptionInput, actor: Actor) {
  assertEnabled();
  const c = await col();
  await loadWorkOptions();
  const value = input.value;
  const key = value.toUpperCase();
  let department = input.department;
  if (input.kind === "department") {
    department = deptId(value);
    if (!department) throw new ApiError(400, "Use letters or numbers in the name");
    if (DEPARTMENTS.includes(department) || DEPARTMENTS.some((d) => DEPT_LABEL[d]!.toUpperCase() === key)) throw new ApiError(409, `${value} is already a department`);
  } else {
    if (!DEPARTMENTS.includes(department)) throw new ApiError(400, "Choose the department first");
    if (input.kind === "operation") {
      if (department === "colour") throw new ApiError(400, "Colour's colours are added in Product Master (Color)");
      if (OPERATIONS[department]!.some((o) => o.toUpperCase() === key)) throw new ApiError(409, `${DEPT_LABEL[department]} already has ${value}`);
    } else if (input.kind === "hide") {
      if (!isBasePart(department, value)) throw new ApiError(400, "Only a built-in Chakki part can be hidden");
      if (!chakkiPartsFor(department).includes(value)) throw new ApiError(409, `${value} is already hidden`);
    } else {
      if (!hasChakki(department)) throw new ApiError(400, `${DEPT_LABEL[department]} has no Chakki parts`);
      if (isBasePart(department, value)) throw new ApiError(409, `${value} is a built-in part that was hidden: use “Show again” instead`);
      if (chakkiPartsFor(department).some((o) => o.toUpperCase() === key)) throw new ApiError(409, `${DEPT_LABEL[department]} already has the part ${value}`);
    }
  }
  const replaces = input.kind === "part" && input.replaces ? input.replaces : null;
  if (replaces && (!isBasePart(department, replaces) || !chakkiPartsFor(department).includes(replaces))) throw new ApiError(400, `${replaces} is not a built-in part on the list`);
  const doc: WorkOptionDoc = { kind: input.kind, department, value, key, ...(input.kind === "department" ? { parts: !!input.parts } : {}), createdBy: actor.email, createdAt: new Date() };
  try {
    doc._id = (await c.insertOne(doc)).insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `${value} is already there`);
    throw e;
  }
  if (replaces) {
    try {
      await c.insertOne({ kind: "hide", department, value: replaces, key: replaces.toUpperCase(), createdBy: actor.email, createdAt: new Date() });
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) {
        await c.deleteOne({ _id: doc._id });
        throw e;
      }
    }
  }
  forget();
  await loadWorkOptions();
  if (replaces) {
    await logChange(actor, { action: "workoption.rename", entity: "workoption", entityId: String(doc._id), changes: { [`${DEPT_LABEL[department]} Chakki part`]: { from: replaces, to: value } } });
    return workOptionView(doc);
  }
  const where = input.kind === "department" ? "" : `${DEPT_LABEL[department]} · `;
  await logChange(actor, { action: "workoption.add", entity: "workoption", entityId: String(doc._id), changes: { [`${kindText[input.kind]}`]: { from: null, to: `${where}${value}${input.kind === "department" ? (doc.parts ? " (with Chakki parts)" : "") : ""}` } } });
  return workOptionView(doc);
}

/** Where an added option is still used (work entries, cycle times, or a department's own lists). */
async function usage(o: WorkOptionDoc) {
  const db = await getDb();
  const logs = db.collection<WorkLog>(COLLECTIONS.workLogs);
  const cycles = db.collection<CycleTime>(COLLECTIONS.cycleTimes);
  if (o.kind === "department") {
    const [work, times, lists] = await Promise.all([
      logs.countDocuments({ department: o.department }),
      cycles.countDocuments({ department: o.department }),
      (await col()).countDocuments({ department: o.department, kind: { $ne: "department" } }),
    ]);
    return { work, times, lists };
  }
  const field = o.kind === "operation" ? "operation" : "part";
  const rowField = o.kind === "operation" ? "rows.operation" : "rows.chakkiPart";
  const [work, times] = await Promise.all([logs.countDocuments({ department: o.department, [rowField]: o.value }), cycles.countDocuments({ department: o.department, [field]: o.value })]);
  return { work, times, lists: 0 };
}

export async function deleteWorkOption(id: string, actor: Actor) {
  assertEnabled();
  if (!ObjectId.isValid(id)) throw notFound("Item");
  const c = await col();
  const o = await c.findOne({ _id: new ObjectId(id) });
  if (!o) throw notFound("Item");
  if (o.kind === "department" && isBaseDepartment(o.department)) throw new ApiError(400, "Built-in departments can't be removed");
  const u = o.kind === "hide" ? { work: 0, times: 0, lists: 0 } : await usage(o);
  const why = [u.work && `${u.work} work entr${u.work === 1 ? "y" : "ies"}`, u.times && `${u.times} cycle time${u.times === 1 ? "" : "s"}`, u.lists && `${u.lists} operation${u.lists === 1 ? "" : "s"} / part${u.lists === 1 ? "" : "s"}`].filter(Boolean);
  if (why.length) throw new ApiError(409, `${o.value} is still used by ${why.join(" and ")}. ${u.lists ? "Remove those first." : u.work ? "It can't be removed." : "Remove its cycle time first, then the part."}`);
  await c.deleteOne({ _id: o._id });
  forget();
  await loadWorkOptions();
  await logChange(actor, { action: "workoption.delete", entity: "workoption", entityId: id, changes: { [kindText[o.kind]]: { from: o.kind === "department" ? o.value : `${DEPT_LABEL[o.department] ?? o.department} · ${o.value}`, to: null } } });
  return { ok: true };
}
