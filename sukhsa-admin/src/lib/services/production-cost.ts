import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type Product, type ProductCategory, type ProductionCost, type ProductionWorker } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, dayLabel, todayIST } from "@/lib/dates";
import { NOT_STONE_CATEGORIES } from "@/lib/orders/stone";
import { PARTS, PART_LABEL, PRODUCTION_COST, costFigures, fmtKg, labelKey, partsFor, stoneLabel, unitWeightFor, type CostGroup, type Part } from "@/lib/production-cost";
import { diff, logChange } from "./audit";

/**
 * Production cost (Sarvottam only): stones made on a day, their weight from the products' weights, and the workers'
 * hours x hourly rate. The rate and the weight of one piece are saved on the entry, so a later pay or weight change
 * never alters a saved entry (editing keeps them unless the stone, the part or the worker changes).
 */

const MAX_WORKERS = 30;

export function assertEnabled() {
  if (!PRODUCTION_COST) throw new ApiError(404, "Production cost is not used in this company");
}

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const costs = db.collection<ProductionCost>(COLLECTIONS.productionCosts);
  ready ??= Promise.all((INDEXES[COLLECTIONS.productionCosts] ?? []).map(([spec, opts]) => costs.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[production-cost] index setup failed:", e);
  });
  await ready;
  return { db, costs };
}

const groupKey = (category: string, label: string) => `${labelKey(category)}|${labelKey(label)}`;

/**
 * Every stone that can be picked, without Fix / Runner: "18 BT Red" holds the Fix and the Runner product.
 * Semi-Finished and Raw Material are left out. Switched-off products only when `keep` names them (editing an entry).
 */
export async function costCatalog(keep: string[] = []): Promise<CostGroup[]> {
  const db = await getDb();
  const [cats, products] = await Promise.all([
    db.collection<ProductCategory>(COLLECTIONS.productCategories).find({}).sort({ createdAt: 1 }).toArray(),
    db.collection<Product>(COLLECTIONS.products).find({}, { projection: { name: 1, categoryId: 1, weight: 1, active: 1 } }).toArray(),
  ]);
  const stoneCats = cats.filter((c) => !NOT_STONE_CATEGORIES.includes(c.name.trim().toLowerCase()));
  const order = new Map(stoneCats.map((c, i) => [String(c._id), i]));
  const catName = new Map(stoneCats.map((c) => [String(c._id), c.name]));
  const groups = new Map<string, CostGroup & { order: number }>();
  for (const p of products) {
    const id = String(p._id);
    if (!order.has(String(p.categoryId))) continue;
    if (p.active === false && !keep.includes(id)) continue;
    const category = catName.get(String(p.categoryId))!;
    const { label, part } = stoneLabel(p.name);
    const key = groupKey(category, label);
    const g = groups.get(key) ?? { key, category, label, fix: null, runner: null, piece: null, order: order.get(String(p.categoryId))! };
    g[part] = { id, name: p.name, weight: typeof p.weight === "number" ? p.weight : null };
    groups.set(key, g);
  }
  const size = (l: string) => Number(l.match(/^\d+/)?.[0] ?? 9999);
  return [...groups.values()]
    .sort((a, b) => a.order - b.order || size(a.label) - size(b.label) || a.label.localeCompare(b.label))
    .map(({ order: _o, ...g }) => g);
}

// ---------- input ----------

export const costInput = z.object({
  date: z.string().regex(DATE_RE, "Choose the production date"),
  /** CostGroup.key, e.g. "BT|18 BT RED" */
  product: z.string().min(1, "Choose the product"),
  part: z.enum(PARTS, { error: "Choose Fix, Runner or Pair" }),
  quantity: z.coerce.number({ error: "Enter the quantity" }).positive("Quantity must be more than 0").max(1_000_000, "Quantity is too large").transform((n) => Math.round(n * 100) / 100),
  workers: z
    .array(
      z.object({
        employeeId: z.string().min(1, "Choose the employee"),
        hours: z.coerce.number({ error: "Enter the hours worked" }).positive("Hours must be more than 0").max(24, "One employee can work at most 24 hours on one entry").transform((n) => Math.round(n * 100) / 100),
      }),
    )
    .min(1, "Add at least one employee")
    .max(MAX_WORKERS, `At most ${MAX_WORKERS} employees on one entry`),
  note: z.string().trim().max(300).nullable().optional(),
});
export type CostInput = z.infer<typeof costInput>;

/** Turn the form (or an import row) into a saved entry. `before`: the entry being edited. */
async function build(input: CostInput, before: ProductionCost | null): Promise<Omit<ProductionCost, "_id" | "createdBy" | "createdByName" | "createdAt" | "updatedAt">> {
  if (input.date > todayIST()) throw new ApiError(400, "Production can't be recorded for a future date");
  const keep = before ? [before.fixProductId, before.runnerProductId].filter((x): x is string => !!x) : [];
  const group = (await costCatalog(keep)).find((g) => g.key === input.product);
  if (!group) throw new ApiError(400, "Choose a product from the list");
  if (!partsFor(group).includes(input.part)) throw new ApiError(400, `${group.label} can't be made as ${PART_LABEL[input.part]}`);

  const sameStone = before && groupKey(before.category, before.label) === group.key && before.part === input.part;
  const unitWeight = sameStone ? before.unitWeight : unitWeightFor(group, input.part);
  if (!unitWeight) throw new ApiError(400, `${group.label} (${PART_LABEL[input.part]}) has no weight saved. Add its weight under Products first.`);

  const ids = input.workers.map((w) => w.employeeId);
  if (new Set(ids).size !== ids.length) throw new ApiError(400, "The same employee is listed twice. Add their hours together on one line.");
  const db = await getDb();
  const people = await db.collection<Employee>(COLLECTIONS.employees).find({ _id: { $in: ids } }, { projection: { empCode: 1, name: 1, hourlyRate: 1, active: 1 } }).toArray();
  const byId = new Map(people.map((p) => [p._id, p]));
  const saved = new Map((before?.workers ?? []).map((w) => [w.employeeId, w]));
  const rows = input.workers.map((w) => {
    const p = byId.get(w.employeeId);
    if (!p) throw new ApiError(400, "An employee in the list no longer exists");
    if (!p.active && !saved.has(p._id)) throw new ApiError(400, `${p.name} is no longer active`);
    return { employeeId: p._id, empCode: p.empCode, name: p.name, hourlyRate: saved.get(p._id)?.hourlyRate ?? p.hourlyRate ?? 0, hours: w.hours };
  });
  const f = costFigures(input.quantity, unitWeight, rows);
  const workers: ProductionWorker[] = rows.map((r, i) => ({ ...r, cost: f.costs[i]! }));
  const isPiece = input.part === "piece";
  return {
    date: input.date,
    month: input.date.slice(0, 7),
    category: group.category,
    label: group.label,
    part: input.part,
    fixProductId: isPiece ? group.piece!.id : input.part === "runner" ? null : group.fix!.id,
    runnerProductId: isPiece || input.part === "fix" ? null : group.runner!.id,
    quantity: input.quantity,
    unitWeight,
    totalWeight: f.totalWeight,
    workers,
    totalHours: f.totalHours,
    totalCost: f.totalCost,
    costPerKg: f.costPerKg,
    note: input.note || null,
  };
}

const auditView = (c: Partial<ProductionCost>) => ({
  date: c.date,
  product: c.label && c.part ? `${c.label} · ${PART_LABEL[c.part]}` : undefined,
  quantity: c.quantity,
  "total weight (kg)": c.totalWeight,
  workers: c.workers?.map((w) => `${w.name} ${w.hours}h × ₹${w.hourlyRate}`).join(", "),
  "total cost": c.totalCost,
  "cost per kg": c.costPerKg,
  note: c.note,
});

function oid(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Production entry");
  return new ObjectId(id);
}

export async function listCosts(f: { month?: string } = {}) {
  assertEnabled();
  const { costs } = await cols();
  return costs.find(f.month ? { month: f.month } : {}).sort({ date: -1, createdAt: -1 }).toArray();
}

export async function createCost(input: CostInput, actor: Actor) {
  assertEnabled();
  const { costs } = await cols();
  const now = new Date();
  const doc: ProductionCost = { ...(await build(input, null)), createdBy: actor.email, createdByName: actor.name || actor.email, createdAt: now, updatedAt: now };
  doc._id = (await costs.insertOne(doc)).insertedId;
  await logChange(actor, { action: "production.add", entity: "production", entityId: String(doc._id), changes: diff(null, auditView(doc)) });
  return doc;
}

export async function updateCost(id: string, input: CostInput, actor: Actor) {
  assertEnabled();
  const { costs } = await cols();
  const before = await costs.findOne({ _id: oid(id) });
  if (!before) throw notFound("Production entry");
  const next = await build(input, before);
  const after = await costs.findOneAndUpdate({ _id: before._id }, { $set: { ...next, updatedAt: new Date(), updatedBy: actor.email } }, { returnDocument: "after" });
  await logChange(actor, { action: "production.update", entity: "production", entityId: id, changes: diff(auditView(before), auditView(after!)) });
  return after!;
}

export async function deleteCost(id: string, actor: Actor) {
  assertEnabled();
  const { costs } = await cols();
  const before = await costs.findOneAndDelete({ _id: oid(id) });
  if (!before) throw notFound("Production entry");
  await logChange(actor, { action: "production.delete", entity: "production", entityId: id, changes: diff(auditView(before), null) });
  return { ok: true };
}

export function costView(c: ProductionCost) {
  return {
    id: String(c._id),
    date: c.date,
    month: c.month,
    category: c.category,
    label: c.label,
    product: groupKey(c.category, c.label),
    part: c.part,
    quantity: c.quantity,
    unitWeight: c.unitWeight,
    totalWeight: c.totalWeight,
    workers: c.workers.map((w) => ({ employeeId: w.employeeId, empCode: w.empCode, name: w.name, hourlyRate: w.hourlyRate, hours: w.hours, cost: w.cost })),
    totalHours: c.totalHours,
    totalCost: c.totalCost,
    costPerKg: c.costPerKg,
    note: c.note,
    createdByName: c.createdByName,
  };
}
export type CostView = ReturnType<typeof costView>;

/** Short text of an entry, for messages: "12 Dec · 18 BT Red · Pair × 20". */
export const costLine = (c: Pick<ProductionCost, "date" | "label" | "part" | "quantity" | "totalWeight">) =>
  `${dayLabel(c.date)} · ${c.label} · ${PART_LABEL[c.part as Part]} × ${c.quantity} (${fmtKg(c.totalWeight)})`;
