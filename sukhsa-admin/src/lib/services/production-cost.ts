import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, productionItems, type Employee, type Product, type ProductCategory, type ProductionCost, type ProductionItem, type ProductionTheka, type ProductionWorker, type ThekaEntry } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { NOT_STONE_CATEGORIES } from "@/lib/orders/stone";
import { PARTS, PART_LABEL, PRODUCTION_COST, costFigures, fmtKg, labelKey, partsFor, r2, stoneLabel, unitWeightFor, type CostGroup } from "@/lib/production-cost";
import { diff, logChange } from "./audit";

/**
 * Production cost (Sarvottam only): stones made on a day (one or more products), their weight from the products' weights, and the workers'
 * hours x hourly rate. The rate and the weight of one piece are saved on the entry, so a later pay or weight change
 * never alters a saved entry (editing keeps them unless the stone, the product or the worker changes).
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

const MAX_ITEMS = 30;

export const costInput = z.object({
  date: z.string().regex(DATE_RE, "Choose the production date"),
  items: z
    .array(
      z.object({
        /** CostGroup.key, e.g. "BT|18 BT RED" */
        product: z.string().min(1, "Choose the product"),
        part: z.enum(PARTS, { error: "Choose Fix, Runner or Pair" }),
        quantity: z.coerce.number({ error: "Enter the quantity" }).positive("Quantity must be more than 0").max(1_000_000, "Quantity is too large").transform((n) => Math.round(n * 100) / 100),
      }),
    )
    .min(1, "Add at least one product")
    .max(MAX_ITEMS, `At most ${MAX_ITEMS} products on one entry`),
  workers: z
    .array(
      z.object({
        employeeId: z.string().min(1, "Choose the employee"),
        hours: z.coerce.number({ error: "Enter the hours worked" }).positive("Hours must be more than 0").max(24, "One employee can work at most 24 hours on one entry").transform((n) => Math.round(n * 100) / 100),
      }),
    )
    .max(MAX_WORKERS, `At most ${MAX_WORKERS} employees on one entry`),
  /** Theka work entries (ids) of the same date counted in this production */
  theka: z.array(z.string().min(1)).max(100).default([]),
  note: z.string().trim().max(300).nullable().optional(),
}).refine((x) => x.workers.length > 0 || x.theka.length > 0, { message: "Add at least one employee or Theka work", path: ["workers"] });
export type CostInput = z.infer<typeof costInput>;

const itemKey = (i: Pick<ProductionItem, "category" | "label" | "part">) => `${groupKey(i.category, i.label)}#${i.part}`;

/** Turn the form (or an import entry) into a saved entry. `before`: the entry being edited. */
async function build(input: CostInput, before: ProductionCost | null) {
  if (input.date > todayIST()) throw new ApiError(400, "Production can't be recorded for a future date");
  const beforeItems = before ? productionItems(before) : [];
  const keep = beforeItems.flatMap((i) => [i.fixProductId, i.runnerProductId]).filter((x): x is string => !!x);
  const catalog = await costCatalog(keep);
  const savedWeight = new Map(beforeItems.map((i) => [itemKey(i), i.unitWeight]));

  const seen = new Set<string>();
  const items: ProductionItem[] = input.items.map((it, n) => {
    const at = input.items.length > 1 ? `Product ${n + 1}: ` : "";
    const group = catalog.find((g) => g.key === it.product);
    if (!group) throw new ApiError(400, `${at}choose a product from the list`);
    if (!partsFor(group).includes(it.part)) throw new ApiError(400, `${at}${group.label} can't be made as ${PART_LABEL[it.part]}`);
    const key = `${group.key}#${it.part}`;
    if (seen.has(key)) throw new ApiError(400, `${group.label} (${PART_LABEL[it.part]}) is listed twice. Add the quantities together on one line.`);
    seen.add(key);
    // Editing keeps the weight the entry was saved with; a new product takes today's weight.
    const unitWeight = savedWeight.get(key) ?? unitWeightFor(group, it.part);
    if (!unitWeight) throw new ApiError(400, `${group.label} (${PART_LABEL[it.part]}) has no weight saved. Add its weight under Products first.`);
    const isPiece = it.part === "piece";
    return {
      category: group.category,
      label: group.label,
      part: it.part,
      fixProductId: isPiece ? group.piece!.id : it.part === "runner" ? null : group.fix!.id,
      runnerProductId: isPiece || it.part === "fix" ? null : group.runner!.id,
      quantity: it.quantity,
      unitWeight,
      totalWeight: 0,
    };
  });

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
  const theka = await pickTheka(input, before);
  const f = costFigures(items, rows, theka);
  items.forEach((i, n) => (i.totalWeight = f.weights[n]!));
  const workers: ProductionWorker[] = rows.map((r, i) => ({ ...r, cost: f.costs[i]! }));
  return {
    date: input.date,
    month: input.date.slice(0, 7),
    items,
    totalWeight: f.totalWeight,
    workers,
    theka,
    thekaCost: f.thekaCost,
    totalHours: f.totalHours,
    totalCost: f.totalCost,
    costPerKg: f.costPerKg,
    note: input.note || null,
  };
}

/**
 * The Theka work entries picked for a production: same month, each used in one production only.
 * Entries already on the production being edited keep the amount they were saved with.
 */
async function pickTheka(input: CostInput, before: ProductionCost | null): Promise<ProductionTheka[]> {
  if (!input.theka.length) return [];
  if (new Set(input.theka).size !== input.theka.length) throw new ApiError(400, "The same Theka work is picked twice");
  const ids = input.theka.map((id) => {
    if (!ObjectId.isValid(id)) throw new ApiError(400, "A picked Theka work entry no longer exists");
    return new ObjectId(id);
  });
  const { db, costs } = await cols();
  const found = await db.collection<ThekaEntry>(COLLECTIONS.thekaEntries).find({ _id: { $in: ids } }).toArray();
  const byId = new Map(found.map((t) => [String(t._id), t]));
  const kept = new Map((before?.theka ?? []).map((t) => [t.entryId, t]));
  const used = await costs.find({ "theka.entryId": { $in: input.theka }, ...(before?._id ? { _id: { $ne: before._id } } : {}) }, { projection: { date: 1, theka: 1 } }).toArray();
  return input.theka.map((id) => {
    const t = byId.get(id);
    if (!t) {
      const k = kept.get(id);
      if (k) return k; // deleted from Theka work since: keep what was saved
      throw new ApiError(400, "A picked Theka work entry no longer exists");
    }
    if (t.month !== input.date.slice(0, 7)) throw new ApiError(400, `${t.employeeName} · ${t.operationName} is Theka work of ${t.date ?? t.month}, not of ${input.date.slice(0, 7)}`);
    const other = used.find((c) => c.theka?.some((x) => x.entryId === id));
    if (other) throw new ApiError(400, `${t.employeeName} · ${t.operationName} is already counted in another production entry of ${other.date}`);
    const k = kept.get(id);
    return k ?? { entryId: id, employeeId: t.employeeId, empCode: t.empCode, name: t.employeeName, operationName: t.operationName, pieces: t.pieces, rate: t.rate, amount: t.amount };
  });
}

/** Theka work saved in a month, for "Add from Theka work": `usedBy` = the date of another production entry already counting it. */
export async function thekaForMonth(month: string, exceptCostId?: string) {
  assertEnabled();
  const { db, costs } = await cols();
  const list = await db.collection<ThekaEntry>(COLLECTIONS.thekaEntries).find({ month }).sort({ date: 1, employeeName: 1, createdAt: 1 }).toArray();
  const ids = list.map((t) => String(t._id));
  const except = exceptCostId && ObjectId.isValid(exceptCostId) ? new ObjectId(exceptCostId) : null;
  const used = ids.length ? await costs.find({ "theka.entryId": { $in: ids }, ...(except ? { _id: { $ne: except } } : {}) }, { projection: { date: 1, theka: 1 } }).toArray() : [];
  return list.map((t) => {
    const id = String(t._id);
    return {
      id,
      /** null = whole-month Theka work */
      date: t.date ?? null,
      employeeId: t.employeeId,
      empCode: t.empCode,
      name: t.employeeName,
      operationName: t.operationName,
      pieces: t.pieces,
      rate: t.rate,
      amount: t.amount,
      usedBy: used.find((c) => c.theka?.some((x) => x.entryId === id))?.date ?? null,
    };
  });
}

const itemText = (i: ProductionItem) => `${i.label} · ${PART_LABEL[i.part]} × ${i.quantity} (${fmtKg(i.totalWeight)})`;
const auditView = (c: ProductionCost) => ({
  date: c.date,
  products: productionItems(c).map(itemText).join(", "),
  "total weight (kg)": c.totalWeight,
  workers: c.workers?.map((w) => `${w.name} ${w.hours}h × ₹${w.hourlyRate}`).join(", "),
  "theka work": (c.theka ?? []).map((t) => `${t.name} ${t.operationName} ${t.pieces} × ₹${t.rate}`).join(", ") || null,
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

/**
 * Average cost per kg till date: every entry up to today, each entry's cost per kg added up and divided by the
 * number of entries (entries with no weight are left out).
 */
export async function averageTillDate() {
  assertEnabled();
  const { costs } = await cols();
  const list = await costs.find({ date: { $lte: todayIST() }, costPerKg: { $ne: null } }, { projection: { costPerKg: 1, date: 1 } }).sort({ date: 1 }).toArray();
  const sum = list.reduce((s, c) => s + (c.costPerKg ?? 0), 0);
  return { average: list.length ? r2(sum / list.length) : null, entries: list.length, since: list[0]?.date ?? null };
}

/** One saved entry (for the edit page). */
export async function getCost(id: string) {
  assertEnabled();
  const { costs } = await cols();
  const c = await costs.findOne({ _id: oid(id) });
  if (!c) throw notFound("Production entry");
  return c;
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
  const after = await costs.findOneAndUpdate(
    { _id: before._id },
    // Old single-product fields move into `items`
    { $set: { ...next, updatedAt: new Date(), updatedBy: actor.email }, $unset: { category: "", label: "", part: "", fixProductId: "", runnerProductId: "", quantity: "", unitWeight: "" } },
    { returnDocument: "after" },
  );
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
    items: productionItems(c).map((i) => ({ category: i.category, label: i.label, product: groupKey(i.category, i.label), part: i.part, quantity: i.quantity, unitWeight: i.unitWeight, totalWeight: i.totalWeight })),
    totalWeight: c.totalWeight,
    workers: c.workers.map((w) => ({ employeeId: w.employeeId, empCode: w.empCode, name: w.name, hourlyRate: w.hourlyRate, hours: w.hours, cost: w.cost })),
    theka: (c.theka ?? []).map((t) => ({ entryId: t.entryId, empCode: t.empCode, name: t.name, operationName: t.operationName, pieces: t.pieces, rate: t.rate, amount: t.amount })),
    thekaCost: c.thekaCost ?? 0,
    totalHours: c.totalHours,
    totalCost: c.totalCost,
    costPerKg: c.costPerKg,
    note: c.note,
    createdByName: c.createdByName,
  };
}
export type CostView = ReturnType<typeof costView>;

/** Key of an entry's products and workers, to spot the same entry imported twice. */
export function costSignature(date: string, items: { product: string; part: string; quantity: number }[], workers: { employeeId: string; hours: number }[]) {
  return [date, ...items.map((i) => `${i.product}#${i.part}#${i.quantity}`).sort(), "|", ...workers.map((w) => `${w.employeeId}:${w.hours}`).sort()].join(";");
}
