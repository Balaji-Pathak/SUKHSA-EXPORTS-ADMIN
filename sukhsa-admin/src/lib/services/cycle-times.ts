import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type CycleTime, type Employee } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DEFAULT_CYCLE_TIMES, cycleText, type CycleRule } from "@/lib/cycle-times";
import { DEPARTMENTS, DEPT_LABEL, OPERATIONS, WORK_MANAGEMENT, chakkiPartsFor, hasChakki, spareOptions, tonsWork, type Department } from "@/lib/work-log";
import { logChange } from "./audit";
import { loadWorkOptions } from "./work-options";

/**
 * Cycle times (Sukhsa Daily Production): the standard time of one piece (or one ton) of each job, used to work out
 * each employee's efficiency. The built-in times are saved the first time the list is read; after that they are
 * changed, added and removed on the Cycle Times page. Changing a time changes the efficiency shown for past work too
 * (nothing saved on the work itself changes).
 */

function assertEnabled() {
  if (!WORK_MANAGEMENT) throw new ApiError(404, "Daily Production is not used in this company");
}

let ready: Promise<unknown> | null = null;
async function col() {
  await loadWorkOptions(); // departments, operations and parts added in Production Setup
  const db = await getDb();
  const c = db.collection<CycleTime>(COLLECTIONS.cycleTimes);
  ready ??= (async () => {
    // First use ever (no collection yet): save the built-in times. Once it exists, removing every time keeps it empty.
    const fresh = !(await db.listCollections({ name: COLLECTIONS.cycleTimes }, { nameOnly: true }).toArray()).length;
    await Promise.all((INDEXES[COLLECTIONS.cycleTimes] ?? []).map(([spec, opts]) => c.createIndex(spec, opts)));
    if (!fresh) return;
    const codes = DEFAULT_CYCLE_TIMES.map((d) => d.empCode).filter((x): x is string => !!x);
    const people = codes.length ? await db.collection<Employee>(COLLECTIONS.employees).find({ empCode: { $in: codes } }, { projection: { empCode: 1, name: 1 } }).toArray() : [];
    const now = new Date();
    const docs: CycleTime[] = DEFAULT_CYCLE_TIMES.flatMap((d) => {
      const p = d.empCode ? people.find((x) => x.empCode === d.empCode) : null;
      if (d.empCode && !p) return [];
      return [{ department: d.department, operation: d.operation, part: d.part, employeeId: p?._id ?? null, employeeName: p?.name ?? null, seconds: d.seconds, per: d.per, createdBy: "built-in", createdAt: now, updatedAt: now }];
    });
    await c.insertMany(docs, { ordered: false }).catch((e) => {
      if ((e as { code?: number }).code !== 11000) throw e; // another server saved them at the same time
    });
  })().catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return c;
}

export const cycleView = (c: CycleTime): CycleRule => ({
  id: String(c._id),
  department: c.department,
  operation: c.operation,
  part: c.part,
  employeeId: c.employeeId,
  employeeName: c.employeeName,
  seconds: c.seconds,
  per: c.per,
});

export async function listCycleTimes(): Promise<CycleRule[]> {
  assertEnabled();
  return (await (await col()).find({}).sort({ department: 1, operation: 1, part: 1, employeeName: 1 }).toArray()).map(cycleView);
}

/** The jobs a cycle time can be set for: operations and parts of each department. */
export function cycleJobs() {
  return Object.fromEntries(
    DEPARTMENTS.map((d) => [
      d,
      {
        operations: d === "colour" ? [] : OPERATIONS[d].filter((o) => o !== "Other"),
        parts: hasChakki(d) ? chakkiPartsFor(d) : [],
        options: d === "spares" ? Object.fromEntries(OPERATIONS.spares.filter((o) => tonsWork("spares", o)).map((o) => [o, spareOptions(o)])) : {},
      },
    ]),
  ) as Record<Department, { operations: string[]; parts: string[]; options: Record<string, string[]> }>;
}

export const cycleInput = z.object({
  department: z.string({ error: "Choose the department" }).trim().min(1, "Choose the department").max(40),
  operation: z.string().trim().max(60).default(""),
  part: z.string().trim().max(60).default(""),
  employeeId: z.string().trim().nullable().optional(),
  seconds: z.coerce.number({ error: "Enter the time" }).positive("The time must be more than 0").max(86_400, "At most 24 hours").transform((n) => Math.round(n * 10) / 10),
});
export type CycleInput = z.infer<typeof cycleInput>;

/** Checks the job exists; Loading / Unloading are per ton, everything else per piece. */
async function checked(input: CycleInput) {
  const d = input.department;
  if (!DEPARTMENTS.includes(d)) throw new ApiError(400, "Choose the department");
  const jobs = cycleJobs()[d]!;
  if (d === "colour") input.operation = "";
  else if (!jobs.operations.includes(input.operation)) throw new ApiError(400, `Choose the ${d === "spares" ? "spare part" : "operation"}`);
  const perTon = tonsWork(d, input.operation);
  if (hasChakki(d)) {
    if (!jobs.parts.includes(input.part)) throw new ApiError(400, "Choose the Chakki part");
  } else if (perTon) {
    if (!(jobs.options[input.operation] ?? []).includes(input.part)) throw new ApiError(400, "Choose Salt, Chakki or Spares");
  } else input.part = "";
  let employeeName: string | null = null;
  if (input.employeeId) {
    const p = await (await getDb()).collection<Employee>(COLLECTIONS.employees).findOne({ _id: input.employeeId }, { projection: { name: 1 } });
    if (!p) throw new ApiError(400, "This employee no longer exists");
    employeeName = p.name;
  }
  return { department: d, operation: input.operation, part: input.part, employeeId: input.employeeId || null, employeeName, seconds: input.seconds, per: perTon ? ("ton" as const) : ("piece" as const) };
}

const jobText = (c: Pick<CycleTime, "department" | "operation" | "part" | "employeeName">) =>
  `${DEPT_LABEL[c.department]} · ${[c.operation || (c.department === "colour" ? "Any colour" : ""), c.part].filter(Boolean).join(" · ")}${c.employeeName ? ` (only ${c.employeeName})` : ""}`;

export async function addCycleTime(input: CycleInput, actor: Actor) {
  assertEnabled();
  const c = await col();
  const job = await checked(input);
  if (await c.findOne({ department: job.department, operation: job.operation, part: job.part, employeeId: job.employeeId })) throw new ApiError(409, `${jobText(job)} already has a cycle time. Change that one.`);
  const now = new Date();
  const doc: CycleTime = { ...job, createdBy: actor.email, createdAt: now, updatedAt: now };
  doc._id = (await c.insertOne(doc)).insertedId;
  await logChange(actor, { action: "cycle.add", entity: "cycle", entityId: String(doc._id), changes: { [jobText(doc)]: { from: null, to: cycleText(doc) } } });
  return cycleView(doc);
}

const oid = (id: string) => {
  if (!ObjectId.isValid(id)) throw notFound("Cycle time");
  return new ObjectId(id);
};

export async function updateCycleTime(id: string, seconds: number, actor: Actor) {
  assertEnabled();
  const c = await col();
  const s = cycleInput.shape.seconds.parse(seconds);
  const before = await c.findOne({ _id: oid(id) });
  if (!before) throw notFound("Cycle time");
  const after = await c.findOneAndUpdate({ _id: before._id }, { $set: { seconds: s, updatedAt: new Date(), updatedBy: actor.email } }, { returnDocument: "after" });
  await logChange(actor, { action: "cycle.update", entity: "cycle", entityId: id, changes: { [jobText(before)]: { from: cycleText(before), to: cycleText(after!) } } });
  return cycleView(after!);
}

export async function deleteCycleTime(id: string, actor: Actor) {
  assertEnabled();
  const c = await col();
  const before = await c.findOneAndDelete({ _id: oid(id) });
  if (!before) throw notFound("Cycle time");
  await logChange(actor, { action: "cycle.delete", entity: "cycle", entityId: id, changes: { [jobText(before)]: { from: cycleText(before), to: null } } });
  return { ok: true };
}
