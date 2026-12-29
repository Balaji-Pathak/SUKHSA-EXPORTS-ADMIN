import "server-only";
import { ObjectId, type Collection, type Filter } from "mongodb";
import { z } from "zod";
import { getClient, getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Product, type ProductCategory, type StockMovement } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { logChange } from "./audit";
import { IDLE_DAYS, INSUFFICIENT, LEVEL_KEYS, NO_LEVELS, UOMS, categoryKey, cleanName, fmtQty, levelsProblem, movementLabel, productKey, qtyProblem, roundQty, stockEffect, stockStatus, type MovementKind, type StockDirection, type StockLevels, type Uom } from "@/lib/inventory/catalog";
import { ABOVE_MAX, BELOW_MIN, CRITICAL } from "@/lib/inventory/stock-filters";
import { suggestedOrder } from "@/lib/inventory/planning";
import { cleanVehicle, readDispatch, type Dispatch } from "@/lib/inventory/dispatch";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { COMPANY } from "@/lib/company";
import { DATE_RE, currentMonthIST, istMoment, monthLabel, shiftDate, shiftMonth, todayIST } from "@/lib/dates";
import type { ClientSession } from "mongodb";

/**
 * Products & Inventory.
 *   Categories: the only grouping. Each says whether its products keep stock (goods) or not (services, charges).
 *   Products:   one per name (productKey), with category, unit and sale price.
 *   Stock:      only products whose category keeps stock. IN / OUT / REJECTED entries; product.stockQty is the
 *               available (usable) stock and changes in the same transaction as every entry (create, edit, cancel),
 *               so the entries always add up to the stock. Stock never goes below 0 (checked by the database).
 *               Rejected goods are never part of it. Entries are cancelled, never deleted.
 *   Levels:     minimum / maximum / critical stock and the procurement lead time, per product.
 */

// ---------- collections ----------

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const categories = db.collection<ProductCategory>(COLLECTIONS.productCategories);
  const products = db.collection<Product>(COLLECTIONS.products);
  const movements = db.collection<StockMovement>(COLLECTIONS.stockMovements);
  ready ??= Promise.all(
    [COLLECTIONS.productCategories, COLLECTIONS.products, COLLECTIONS.stockMovements].flatMap((name) =>
      (INDEXES[name] ?? []).map(([spec, opts]) => db.collection(name).createIndex(spec, opts)),
    ),
  ).catch((e) => {
    ready = null;
    console.error("[inventory] index setup failed:", e);
  });
  await ready;
  return { db, categories, products, movements };
}

const oid = (id: string, what: string) => {
  if (!ObjectId.isValid(id)) throw notFound(what);
  return new ObjectId(id);
};
const dup = (e: unknown) => (e as { code?: number }).code === 11000;
const money = (n: number) => Math.round(n * 100) / 100;

/** Next product codes, "PRD-0001" … (never reused). `count` > 1 reserves a block (imports). */
async function nextCodes(count = 1) {
  const db = await getDb();
  const r = await db
    .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
    .findOneAndUpdate({ _id: "product_counter" }, { $inc: { seq: count } }, { upsert: true, returnDocument: "after" });
  const last = r?.seq ?? count;
  return Array.from({ length: count }, (_, i) => `PRD-${String(last - count + 1 + i).padStart(4, "0")}`);
}

// ---------- views (what pages and the API send to the browser) ----------

export const categoryView = (c: ProductCategory) => ({
  _id: String(c._id),
  name: c.name,
  tracksStock: c.tracksStock,
  description: c.description ?? "",
  active: c.active,
});
export type CategoryView = ReturnType<typeof categoryView>;

/** A product's stock levels, with null for anything not set. */
export const levelsOf = (p: Partial<StockLevels>): StockLevels => ({ minStock: p.minStock ?? null, maxStock: p.maxStock ?? null, criticalStock: p.criticalStock ?? null, leadTimeDays: p.leadTimeDays ?? null });

export const productView = (p: Product) => ({
  _id: String(p._id),
  code: p.code,
  name: p.name,
  categoryId: String(p.categoryId),
  categoryName: p.categoryName,
  tracksStock: p.tracksStock,
  uom: p.uom,
  size: p.size ?? null,
  weight: p.weight ?? null,
  salePrice: p.salePrice,
  ...levelsOf(p),
  stockQty: p.stockQty,
  description: p.description ?? "",
  active: p.active,
  source: p.source,
  updatedAt: p.updatedAt.toISOString(),
});
export type ProductView = ReturnType<typeof productView>;

export const movementView = (m: StockMovement) => ({
  _id: String(m._id),
  productId: String(m.productId),
  productCode: m.productCode,
  productName: m.productName,
  uom: m.uom,
  kind: m.kind,
  qty: m.qty,
  effect: stockEffect(m),
  direction: m.direction ?? null,
  reason: m.reason ?? null,
  remarks: m.remarks ?? null,
  date: m.date ?? null,
  dispatch: m.kind !== "rejected" ? (m.dispatch ?? null) : null,
  orderNo: m.order?.orderNo ?? null,
  /** Made by receiving goods on a PO: "PO-0005 · Receipt 1" */
  poRef: m.po ? `${m.po.poNo} · Receipt ${m.po.receiptNo}` : null,
  at: m.at.toISOString(),
  by: m.by.name || m.by.email.replace(/^guard:/, ""),
  byRole: m.by.role,
  cancelled: m.voided ? { at: m.voided.at.toISOString(), by: m.voided.by.name || m.voided.by.email, reason: m.voided.reason } : null,
  edited: m.updatedAt ? { at: m.updatedAt.toISOString(), by: m.updatedBy?.name || m.updatedBy?.email || "" } : null,
});
export type MovementView = ReturnType<typeof movementView>;

// ---------- categories ----------

export const categoryInput = z.object({
  name: z.string({ error: "Enter a category name" }).transform(cleanName).pipe(z.string().min(2, "Category name is too short").max(80, "Category name is too long")),
  tracksStock: z.boolean({ error: "Say whether this category keeps stock" }),
  description: z.string().trim().max(300).nullable().optional(),
});
export const categoryPatch = categoryInput.partial().extend({ active: z.boolean().optional() });

/** Every category with how many products it holds (all / active). */
export async function listCategories() {
  const { categories, products } = await cols();
  const [cats, counts] = await Promise.all([
    categories.find({}).sort({ name: 1 }).toArray(),
    products.aggregate<{ _id: ObjectId; total: number; active: number }>([{ $group: { _id: "$categoryId", total: { $sum: 1 }, active: { $sum: { $cond: ["$active", 1, 0] } } } }]).toArray(),
  ]);
  const by = new Map(counts.map((c) => [String(c._id), c]));
  return cats.map((c) => ({ ...categoryView(c), products: by.get(String(c._id))?.total ?? 0, activeProducts: by.get(String(c._id))?.active ?? 0 }));
}

export async function createCategory(input: z.infer<typeof categoryInput>, actor: Actor) {
  const { categories } = await cols();
  const now = new Date();
  const doc: ProductCategory = { name: input.name, nameKey: categoryKey(input.name), tracksStock: input.tracksStock, description: input.description || null, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
  try {
    doc._id = (await categories.insertOne(doc)).insertedId;
  } catch (e) {
    if (dup(e)) throw new ApiError(409, `A category named "${input.name}" already exists`);
    throw e;
  }
  await logChange(actor, { action: "category.create", entity: "category", entityId: String(doc._id), changes: { category: { from: null, to: doc.name } } });
  return categoryView(doc);
}

export async function updateCategory(id: string, patch: z.infer<typeof categoryPatch>, actor: Actor) {
  const { categories, products } = await cols();
  const _id = oid(id, "Category");
  const before = await categories.findOne({ _id });
  if (!before) throw notFound("Category");
  const set: Partial<ProductCategory> = { updatedAt: new Date() };
  if (patch.name !== undefined) Object.assign(set, { name: patch.name, nameKey: categoryKey(patch.name) });
  if (patch.tracksStock !== undefined && patch.tracksStock !== before.tracksStock) {
    if (!patch.tracksStock) {
      const withStock = await products.findOne({ categoryId: _id, stockQty: { $ne: 0 } });
      if (withStock)
        throw new ApiError(400, `${withStock.name} has ${withStock.stockQty} in stock. Bring the stock of every product in "${before.name}" to 0 first.`);
    }
    set.tracksStock = patch.tracksStock;
  }
  if (patch.description !== undefined) set.description = patch.description || null;
  if (patch.active !== undefined) set.active = patch.active;
  try {
    await categories.updateOne({ _id }, { $set: set });
  } catch (e) {
    if (dup(e)) throw new ApiError(409, `A category named "${patch.name}" already exists`);
    throw e;
  }
  const sync: Partial<Product> = {};
  if (set.name && set.name !== before.name) sync.categoryName = set.name;
  if (set.tracksStock !== undefined) Object.assign(sync, { tracksStock: set.tracksStock }, set.tracksStock ? {} : NO_LEVELS);
  if (Object.keys(sync).length) await products.updateMany({ categoryId: _id }, { $set: sync });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["name", "tracksStock", "description", "active"] as const) if (set[k] !== undefined && set[k] !== before[k]) changes[k] = { from: before[k] ?? null, to: set[k] };
  if (Object.keys(changes).length) await logChange(actor, { action: "category.update", entity: "category", entityId: id, changes });
  return categoryView({ ...before, ...set });
}

/** Only an empty category can be deleted (otherwise switch it off). */
export async function deleteCategory(id: string, actor: Actor) {
  const { categories, products } = await cols();
  const _id = oid(id, "Category");
  const c = await categories.findOne({ _id });
  if (!c) throw notFound("Category");
  const n = await products.countDocuments({ categoryId: _id });
  if (n) throw new ApiError(400, `"${c.name}" still has ${n} product(s). Move them to another category first, or switch the category off.`);
  await categories.deleteOne({ _id });
  await logChange(actor, { action: "category.delete", entity: "category", entityId: id, changes: { category: { from: c.name, to: null } } });
}

// ---------- products ----------

const price = z.coerce.number({ error: "Enter the sale price" }).min(0, "Sale price can't be negative").max(100_000_000).transform(money);
const level = (what: string) => z.coerce.number({ error: `Enter the ${what.toLowerCase()}` }).min(0, `${what} can't be negative`).max(100_000_000, `${what} is too large`).transform(roundQty).nullable().optional();
export const productInput = z.object({
  name: z.string({ error: "Enter the product name" }).transform(cleanName).pipe(z.string().min(2, "Product name is too short").max(160, "Product name is too long")),
  categoryId: z.string({ error: "Choose a category" }).min(1, "Choose a category"),
  // A blank unit is allowed only where products have Size and Weight (Sarvottam).
  uom: z
    .preprocess((v) => (v === "" ? null : v), z.enum(UOMS, { error: "Choose a unit" }).nullable())
    .refine((v) => v !== null || !!COMPANY.productSizeWeight, "Choose a unit"),
  // Sarvottam only (saved only when COMPANY.productSizeWeight); blank = not known.
  size: z.preprocess((v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() || null : v), z.string().max(60, "Size is too long").nullable()).optional(),
  weight: z.preprocess((v) => (v === "" ? null : v), z.coerce.number({ error: "Weight must be a number" }).min(0, "Weight can't be negative").max(1_000_000, "Weight is too large").transform(roundQty).nullable()).optional(),
  salePrice: price.default(0),
  minStock: level("Minimum stock level"),
  maxStock: level("Maximum stock level"),
  criticalStock: level("Critical stock level"),
  leadTimeDays: z.coerce.number({ error: "Enter the lead time in days" }).int("Lead time must be whole days").min(0, "Lead time can't be negative").max(730, "Lead time can be at most 730 days").nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});
export const productPatch = productInput.partial().extend({ active: z.boolean().optional() });

export const STOCK_FILTERS = ["in", "zero", "critical", "low", "over", "none"] as const;
export const PRICE_FILTERS = ["set", "unset"] as const;
export const STATUS_FILTERS = ["active", "inactive"] as const;

/** Column filters: each list = "any of these" (ticked values); different columns apply together. */
export interface ProductQuery {
  /** Search box: words in any order across name, code and category */
  q?: string;
  code?: string;
  name?: string;
  categoryIds?: string[];
  uoms?: string[];
  /** set = has a sale price, unset = ₹0 */
  prices?: (typeof PRICE_FILTERS)[number][];
  priceMin?: number;
  priceMax?: number;
  /** in = above 0, zero = 0, critical / low / over = against the product's stock levels, none = category keeps no stock */
  stocks?: (typeof STOCK_FILTERS)[number][];
  /** Only products that keep stock (Stock Levels page) */
  stocked?: boolean;
  /** Default: active only. Both = everything. */
  statuses?: (typeof STATUS_FILTERS)[number][];
  sort?: "name" | "code" | "category" | "uom" | "price" | "stock" | "updated";
  dir?: "asc" | "desc";
  page?: number;
  perPage?: number;
}

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "*" / "×" typed as "x" (and the other way round) match too. */
const looseRx = (w: string) => escapeRx(w.replace(/[×*]/g, "x")).replace(/x/gi, "[x×*]");

function productFilter(q: ProductQuery): Filter<Product> {
  const and: Filter<Product>[] = [];
  if (q.stocked) and.push({ tracksStock: true });
  const cats = (q.categoryIds ?? []).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (cats.length) and.push({ categoryId: { $in: cats } });
  const statuses = q.statuses?.length ? q.statuses : ["active"];
  if (statuses.length === 1) and.push({ active: statuses[0] === "active" });
  if (q.code?.trim()) and.push({ code: { $regex: escapeRx(q.code.trim()), $options: "i" } });
  if (q.name?.trim()) for (const w of q.name.trim().split(/\s+/)) and.push({ name: { $regex: looseRx(w), $options: "i" } });
  const uoms = (q.uoms ?? []).filter((u) => (UOMS as readonly string[]).includes(u)) as Uom[];
  if (uoms.length) and.push({ uom: { $in: uoms } });
  const prices = new Set(q.prices ?? []);
  if (prices.size === 1) and.push(prices.has("set") ? { salePrice: { $gt: 0 } } : { salePrice: 0 });
  if (q.priceMin != null && Number.isFinite(q.priceMin)) and.push({ salePrice: { $gte: q.priceMin } });
  if (q.priceMax != null && Number.isFinite(q.priceMax)) and.push({ salePrice: { $lte: q.priceMax } });
  const stockOr: Filter<Product>[] = (q.stocks ?? []).map((k) =>
    k === "in"
      ? { tracksStock: true, stockQty: { $gt: 0 } }
      : k === "zero"
        ? { tracksStock: true, stockQty: 0 }
        : k === "none"
          ? { tracksStock: false }
          : k === "critical"
            ? CRITICAL
            : k === "over"
              ? ABOVE_MAX
              : BELOW_MIN,
  );
  if (stockOr.length) and.push(stockOr.length === 1 ? stockOr[0]! : { $or: stockOr });
  const text = q.q?.trim();
  if (text)
    for (const w of text.split(/\s+/).map(looseRx))
      and.push({ $or: [{ name: { $regex: w, $options: "i" } }, { code: { $regex: w, $options: "i" } }, { categoryName: { $regex: w, $options: "i" } }] });
  return and.length ? { $and: and } : {};
}

/** URL parameters (page and API) -> a product query. Unknown values are ignored. */
export function productQueryFrom(p: Record<string, string | undefined>): ProductQuery {
  const num = (v?: string) => (v != null && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
  const pick = <T extends string>(v: string | undefined, ok: readonly T[]) => (ok.includes(v as T) ? (v as T) : undefined);
  const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const listOf = <T extends string>(v: string | undefined, ok: readonly T[]) => list(v).filter((x): x is T => ok.includes(x as T));
  return {
    q: p.q,
    code: p.code,
    name: p.name,
    categoryIds: list(p.category ?? p.categoryId),
    uoms: list(p.uom).map((u) => u.toUpperCase()),
    prices: listOf(p.price, PRICE_FILTERS),
    priceMin: num(p.priceMin),
    priceMax: num(p.priceMax),
    stocks: listOf(p.stock, STOCK_FILTERS),
    statuses: p.status === "all" ? ["active", "inactive"] : listOf(p.status, STATUS_FILTERS),
    sort: pick(p.sort, ["name", "code", "category", "uom", "price", "stock", "updated"] as const) ?? "name",
    dir: p.dir === "desc" ? "desc" : "asc",
    page: Number(p.page) || 1,
  };
}

const SORTS: Record<NonNullable<ProductQuery["sort"]>, string> = { name: "name", code: "code", category: "categoryName", uom: "uom", price: "salePrice", stock: "stockQty", updated: "updatedAt" };

/** One page of products, plus counts per category for the tabs (same search and column filters, any category). */
export async function listProducts(q: ProductQuery) {
  const { products } = await cols();
  const perPage = Math.min(Math.max(q.perPage ?? 50, 10), 200);
  const page = Math.max(q.page ?? 1, 1);
  const sortKey = SORTS[q.sort ?? "name"] ?? "name";
  const dir = q.dir === "desc" ? -1 : 1;
  const filter = productFilter(q);
  const [rows, total, byCat] = await Promise.all([
    products
      .find(filter)
      .sort({ [sortKey]: dir, name: 1 })
      .collation({ locale: "en", numericOrdering: true, strength: 2 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .toArray(),
    products.countDocuments(filter),
    products.aggregate<{ _id: ObjectId; n: number }>([{ $match: productFilter({ ...q, categoryIds: undefined }) }, { $group: { _id: "$categoryId", n: { $sum: 1 } } }]).toArray(),
  ]);
  const counts = Object.fromEntries(byCat.map((b) => [String(b._id), b.n])) as Record<string, number>;
  return { rows: rows.map(productView), total, page, pages: Math.max(1, Math.ceil(total / perPage)), counts, all: byCat.reduce((s, b) => s + b.n, 0) };
}

export async function getProduct(id: string) {
  const { products } = await cols();
  const p = await products.findOne({ _id: oid(id, "Product") });
  if (!p) throw notFound("Product");
  return p;
}

async function categoryFor(id: string) {
  const { categories } = await cols();
  const c = await categories.findOne({ _id: oid(id, "Category") });
  if (!c) throw new ApiError(400, "That category no longer exists. Pick another one.");
  return c;
}

async function assertNameFree(name: string, exceptId?: ObjectId) {
  const { products } = await cols();
  const other = await products.findOne({ nameKey: productKey(name), ...(exceptId ? { _id: { $ne: exceptId } } : {}) });
  if (other) throw new ApiError(409, `"${other.name}" (${other.code}) already exists. Edit that product instead of adding it again.`);
}

/** The levels to save: none for products that keep no stock; otherwise they must make sense together. */
function checkedLevels(tracksStock: boolean, v: Partial<StockLevels>): StockLevels {
  if (!tracksStock) return NO_LEVELS;
  const l = levelsOf(v);
  const bad = levelsProblem(l);
  if (bad) throw new ApiError(400, bad);
  return l;
}

export async function createProduct(input: z.infer<typeof productInput>, actor: Actor) {
  const { products } = await cols();
  const cat = await categoryFor(input.categoryId);
  if (!cat.active) throw new ApiError(400, `Category "${cat.name}" is switched off. Switch it on, or pick another category.`);
  await assertNameFree(input.name);
  const [code] = await nextCodes();
  const now = new Date();
  const doc: Product = {
    code: code!,
    name: input.name,
    nameKey: productKey(input.name),
    categoryId: cat._id!,
    categoryName: cat.name,
    tracksStock: cat.tracksStock,
    uom: input.uom,
    ...(COMPANY.productSizeWeight ? { size: input.size ?? null, weight: input.weight ?? null } : {}),
    salePrice: input.salePrice,
    ...checkedLevels(cat.tracksStock, input),
    stockQty: 0,
    description: input.description || null,
    active: true,
    source: "manual",
    createdBy: actor.email,
    createdAt: now,
    updatedAt: now,
  };
  try {
    doc._id = (await products.insertOne(doc)).insertedId;
  } catch (e) {
    if (dup(e)) throw new ApiError(409, `A product named "${input.name}" already exists`);
    throw e;
  }
  await logChange(actor, { action: "product.create", entity: "product", entityId: String(doc._id), changes: { product: { from: null, to: `${doc.code} ${doc.name}` } } });
  return productView(doc);
}

export async function updateProduct(id: string, patch: z.infer<typeof productPatch>, actor: Actor) {
  const { products } = await cols();
  const before = await getProduct(id);
  const set: Partial<Product> = {};
  if (patch.name !== undefined && patch.name !== before.name) {
    await assertNameFree(patch.name, before._id);
    Object.assign(set, { name: patch.name, nameKey: productKey(patch.name) });
  }
  if (patch.categoryId !== undefined && patch.categoryId !== String(before.categoryId)) {
    const cat = await categoryFor(patch.categoryId);
    if (!cat.tracksStock && before.stockQty !== 0)
      throw new ApiError(400, `${before.name} has ${before.stockQty} in stock, and "${cat.name}" keeps no stock. Bring the stock to 0 first.`);
    Object.assign(set, { categoryId: cat._id, categoryName: cat.name, tracksStock: cat.tracksStock });
  }
  const tracksStock = set.tracksStock ?? before.tracksStock;
  if (patch.uom !== undefined && patch.uom !== before.uom) set.uom = patch.uom;
  if (COMPANY.productSizeWeight) {
    if (patch.size !== undefined) set.size = patch.size;
    if (patch.weight !== undefined) set.weight = patch.weight;
  }
  if (patch.salePrice !== undefined) set.salePrice = patch.salePrice;
  if (set.tracksStock !== undefined || LEVEL_KEYS.some((k) => patch[k] !== undefined)) {
    const next = levelsOf(before);
    for (const k of LEVEL_KEYS) if (patch[k] !== undefined) next[k] = patch[k];
    Object.assign(set, checkedLevels(tracksStock, next));
  }
  if (patch.description !== undefined) set.description = patch.description || null;
  if (patch.active !== undefined) set.active = patch.active;

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["name", "categoryName", "uom", "size", "weight", "salePrice", ...LEVEL_KEYS, "description", "active"] as const)
    if (k in set && (set[k] ?? null) !== (before[k] ?? null)) changes[k] = { from: before[k] ?? null, to: set[k] ?? null };
  if (!Object.keys(changes).length) return productView(before);
  set.updatedAt = new Date();
  try {
    await products.updateOne({ _id: before._id }, { $set: set });
  } catch (e) {
    if (dup(e)) throw new ApiError(409, `A product named "${patch.name}" already exists`);
    throw e;
  }
  await logChange(actor, { action: "product.update", entity: "product", entityId: id, changes });
  return productView({ ...before, ...set });
}

/** Delete a product added by mistake. Once it has stock history it can only be made inactive. */
export async function deleteProduct(id: string, actor: Actor) {
  const { products, movements } = await cols();
  const p = await getProduct(id);
  if (await movements.countDocuments({ productId: p._id }, { limit: 1 }))
    throw new ApiError(400, `${p.name} has stock history, so it can't be deleted. Make it inactive instead (it stays in past records).`);
  await products.deleteOne({ _id: p._id });
  await logChange(actor, { action: "product.delete", entity: "product", entityId: id, changes: { product: { from: `${p.code} ${p.name}`, to: null } } });
}

// ---------- stock: IN / OUT / REJECTED ----------

const qtyField = z.coerce
  .number({ error: "Enter the quantity" })
  .max(100_000_000, "Quantity is too large")
  .superRefine((n, ctx) => {
    const bad = qtyProblem(n);
    if (bad) ctx.addIssue({ code: "custom", message: bad });
  });
const productField = z.string({ error: "Choose a product" }).min(1, "Choose a product");
const IN_OUT = ["in", "out"] as const;
const typed = z.string().max(200, "Too long").nullable().optional();
/** IN and OUT need the vehicle and the driver's mobile (Inward / Dispatch details); ID proof and the rest are optional (see lib/inventory/dispatch). */
export const dispatchField = z
  .object({ vehicleNo: typed, driverMobile: typed, driverName: typed, idType: typed, idNumber: typed, sentTo: typed }, { error: "Enter the vehicle number and the driver's mobile number" })
  .transform((d, ctx) => {
    const { value, errors } = readDispatch(d);
    for (const [k, message] of Object.entries(errors)) ctx.addIssue({ code: "custom", message, path: [k] });
    return value;
  });
export const movementInput = z.discriminatedUnion(
  "kind",
  [
    z.object({ kind: z.literal("in"), productId: productField, qty: qtyField, dispatch: dispatchField }),
    z.object({ kind: z.literal("out"), productId: productField, qty: qtyField, dispatch: dispatchField }),
    z.object({
      kind: z.literal("rejected"),
      productId: productField,
      qty: qtyField,
      direction: z.enum(IN_OUT, { error: "Choose Defect from the Supplier or In Factory" }),
      reason: z.string({ error: "Give the rejection reason" }).transform(cleanName).pipe(z.string().min(3, "Give the rejection reason").max(120, "Reason is too long")),
      date: z
        .string({ error: "Choose the date" })
        .refine((d) => DATE_RE.test(d) && shiftDate(d, 0) === d, "Choose a valid date")
        .refine((d) => d <= todayIST(), "The date can't be in the future"),
      /** Older entries had separate remarks; new ones put everything in the reason. */
      remarks: z.string().trim().max(500, "Remarks are too long").nullable().optional(),
    }),
  ],
  { error: "Choose IN, OUT or Rejected" },
);
/** IN or OUT for many products at once (Record Stock page): one quantity per product. */
export const MAX_BULK = 300;
const bulkItems = z
  .array(z.object({ productId: productField, qty: qtyField }))
  .min(1, "Enter a quantity for at least one product")
  .max(MAX_BULK, `At most ${MAX_BULK} products at a time`);
export const bulkMovementInput = z.discriminatedUnion(
  "kind",
  [z.object({ kind: z.literal("in"), items: bulkItems, dispatch: dispatchField }), z.object({ kind: z.literal("out"), items: bulkItems, dispatch: dispatchField })],
  { error: "Choose IN or OUT" },
);
export const movementPatch = z.object({ kind: z.enum(IN_OUT).optional(), qty: qtyField.optional() });
/** Cancelling needs no reason (a reason is kept only if an API caller sends one). */
export const cancelInput = z.object({ reason: z.string().trim().max(300, "Reason is too long").nullable().optional() });

/**
 * Add `delta` to a product's stock inside the transaction. A decrease only matches while the stock is at least
 * that much, so the check and the change are one atomic database step (two OUTs at the same moment can't both pass).
 */
export async function moveStock(productId: ObjectId, delta: number, session: ClientSession, what: "out" | "edit") {
  const { products } = await cols();
  if (delta === 0) return;
  const r = await products.updateOne(
    { _id: productId, tracksStock: true, ...(delta < 0 ? { stockQty: { $gte: roundQty(-delta) } } : {}) },
    [{ $set: { stockQty: { $round: [{ $add: ["$stockQty", roundQty(delta)] }, 3] }, updatedAt: "$$NOW" } }],
    { session },
  );
  if (r.matchedCount) return;
  const p = await products.findOne({ _id: productId }, { session });
  if (!p) throw notFound("Product");
  if (!p.tracksStock) throw new ApiError(400, `${p.name} is in "${p.categoryName}", which keeps no stock.`);
  const have = `Available stock: ${fmtQty(p.stockQty)}.`;
  if (what === "out") throw new ApiError(409, `${INSUFFICIENT} ${have}`);
  throw new ApiError(409, `Not enough stock: this change would take ${p.name} below 0. Stock now: ${fmtQty(p.stockQty)}.`);
}

/** Run `fn` in one database transaction (retried by the driver on a write conflict). */
export async function inTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = (await getClient()).startSession();
  try {
    let out: T | undefined;
    await session.withTransaction(async () => {
      out = await fn(session);
    });
    return out as T;
  } finally {
    await session.endSession();
  }
}

const entryText = (m: Pick<StockMovement, "kind" | "direction" | "qty">) => `${movementLabel(m)} ${fmtQty(m.qty)}`;
/** The vehicle in the activity log (never the driver's ID). */
const vehicleChange = (d?: Dispatch): Record<string, { from: null; to: string }> => (d ? { Vehicle: { from: null, to: d.vehicleNo } } : {});
export const person = (a: Actor) => ({ id: a.id, email: a.email, name: a.name ?? null });

/** Record IN, OUT or REJECTED for one product: the entry and the new stock are saved together. */
export async function recordMovement(input: z.infer<typeof movementInput>, actor: Actor) {
  const { movements } = await cols();
  const p = await getProduct(input.productId);
  if (!p.tracksStock) throw new ApiError(400, `${p.name} is in "${p.categoryName}", which keeps no stock.`);
  if (!p.active) throw new ApiError(400, `${p.name} is inactive. Activate it to record stock.`);
  const qty = roundQty(input.qty);
  const doc: StockMovement = {
    productId: p._id!,
    productCode: p.code,
    productName: p.name,
    uom: p.uom ?? "",
    kind: input.kind,
    qty,
    ...(input.kind === "rejected" ? { direction: input.direction, reason: input.reason, remarks: input.remarks || null, date: input.date } : {}),
    ...(input.kind !== "rejected" ? { dispatch: input.dispatch } : {}),
    at: new Date(),
    by: { ...person(actor), role: actor.role },
  };
  const effect = stockEffect(doc);
  await inTransaction(async (session) => {
    await moveStock(p._id!, effect, session, effect < 0 ? "out" : "edit");
    doc._id = (await movements.insertOne({ ...doc }, { session })).insertedId;
  });
  await logChange(actor, {
    action: input.kind === "rejected" ? "stock.reject" : `stock.${input.kind}`,
    entity: "stock",
    entityId: String(p._id),
    changes: { [`${p.code} ${p.name}`]: { from: null, to: entryText(doc) }, ...vehicleChange(doc.dispatch) },
    ...(doc.reason ? { reason: doc.reason } : {}),
  });
  return movementView(doc);
}

/**
 * Record IN or OUT for many products together. All or nothing: if one product can't take it (not enough stock for
 * OUT, inactive, stock not tracked), nothing is saved and the error names that product.
 */
export async function recordMovements(input: z.infer<typeof bulkMovementInput>, actor: Actor) {
  const { products, movements } = await cols();
  const ids = input.items.map((i) => oid(i.productId, "Product"));
  if (new Set(ids.map(String)).size !== ids.length) throw new ApiError(400, "The same product is listed twice. Enter each product once.");
  const found = new Map((await products.find({ _id: { $in: ids } }).toArray()).map((p) => [String(p._id), p]));
  const at = new Date();
  const by = { ...person(actor), role: actor.role };
  const docs: StockMovement[] = input.items.map((it, i) => {
    const p = found.get(String(ids[i]));
    if (!p) throw notFound("Product");
    if (!p.tracksStock) throw new ApiError(400, `${p.name} is in "${p.categoryName}", which keeps no stock.`);
    if (!p.active) throw new ApiError(400, `${p.name} is inactive. Activate it to record stock.`);
    return { productId: p._id!, productCode: p.code, productName: p.name, uom: p.uom ?? "", kind: input.kind, qty: roundQty(it.qty), dispatch: input.dispatch, at, by };
  });
  await inTransaction(async (session) => {
    for (const d of docs) {
      try {
        await moveStock(d.productId, stockEffect(d), session, input.kind === "out" ? "out" : "edit");
      } catch (e) {
        // Say which product: "14JT HANDI: Not enough stock. Available stock: 3."
        if (e instanceof ApiError && e.status === 409) throw new ApiError(409, `${d.productName}: ${e.message}`);
        throw e;
      }
    }
    const r = await movements.insertMany(docs.map((d) => ({ ...d })), { session });
    docs.forEach((d, i) => (d._id = r.insertedIds[i]));
  });
  await logChange(actor, {
    action: `stock.${input.kind}`,
    entity: "stock",
    entityId: `bulk:${docs.length}`,
    changes: { ...Object.fromEntries(docs.map((d) => [`${d.productCode} ${d.productName}`, { from: null, to: entryText(d) }])), ...vehicleChange(docs[0]?.dispatch) },
  });
  return { saved: docs.length, totalQty: roundQty(docs.reduce((s, d) => s + d.qty, 0)), movements: docs.map(movementView) };
}

/** Correct an IN / OUT entry; the product's stock moves by the difference. Rejections are cancelled and recorded again. */
export async function updateMovement(id: string, patch: z.infer<typeof movementPatch>, actor: Actor) {
  const { movements } = await cols();
  const _id = oid(id, "Stock movement");
  let before: StockMovement | null = null;
  let after: StockMovement | null = null;
  await inTransaction(async (session) => {
    const m = await movements.findOne({ _id }, { session });
    if (!m) throw notFound("Stock movement");
    if (m.voided) throw new ApiError(409, "This entry was cancelled, so it can't be changed.");
    if (m.kind === "rejected") throw new ApiError(400, "A rejection can't be edited. Cancel it and record it again.");
    if (m.order) throw new ApiError(400, `This OUT belongs to ${m.order.orderNo}. Cancel it and send the right quantity again.`);
    if (m.po) throw new ApiError(400, `This entry belongs to ${m.po.poNo} receipt ${m.po.receiptNo}. Cancel that receipt on the PO and receive it again.`);
    before = m;
    const kind = patch.kind ?? m.kind;
    const qty = patch.qty !== undefined ? roundQty(patch.qty) : m.qty;
    if (kind === m.kind && qty === m.qty) {
      after = m;
      return;
    }
    const delta = roundQty(stockEffect({ kind, qty }) - stockEffect(m));
    await moveStock(m.productId, delta, session, "edit");
    const set = { kind, qty, updatedAt: new Date(), updatedBy: person(actor) };
    const r = await movements.updateOne(
      { _id, kind: m.kind, qty: m.qty, voided: null },
      { $set: set, $push: { revisions: { kind: m.kind, qty: m.qty, at: set.updatedAt, by: set.updatedBy } } },
      { session },
    );
    if (!r.matchedCount) throw new ApiError(409, "This entry was changed by someone else just now. Reload and try again.");
    after = { ...m, ...set };
  });
  const b = before as StockMovement | null;
  const a = after as StockMovement | null;
  if (!b || !a) throw notFound("Stock movement");
  if (a !== b)
    await logChange(actor, {
      action: "stock.update",
      entity: "stock",
      entityId: String(b.productId),
      changes: { [`${b.productCode} ${b.productName}`]: { from: entryText(b), to: entryText(a) } },
    });
  return movementView(a);
}

/**
 * Cancel a wrong entry: its effect on the stock is undone and it stays in the history, marked cancelled
 * (an IN can't be cancelled if that stock is already gone). Rejections: Admin / Super Admin only, with a reason.
 */
export async function cancelMovement(id: string, input: z.infer<typeof cancelInput>, actor: Actor) {
  const { movements } = await cols();
  const _id = oid(id, "Stock entry");
  const reason = input.reason || null;
  // An OUT made from an order: the order gets its due back, and both stones of a pair are cancelled together.
  const linked = await movements.findOne({ _id }, { projection: { order: 1, voided: 1 } });
  if (linked?.order && !linked.voided) {
    const { undoDispatch } = await import("./order-dispatch");
    await undoDispatch(linked.order.id, linked.order.dispatchId, linked.order.itemId, actor, reason);
    return;
  }
  let done: StockMovement | null = null;
  await inTransaction(async (session) => {
    const m = await movements.findOne({ _id }, { session });
    if (!m) throw notFound("Stock entry");
    if (m.voided) throw new ApiError(409, "This entry is already cancelled.");
    if (m.po) throw new ApiError(400, `This entry belongs to ${m.po.poNo} receipt ${m.po.receiptNo}. Cancel that receipt on the PO.`);
    if (m.kind === "rejected") {
      if (!INVENTORY_MANAGE_ROLES.includes(actor.role)) throw new ApiError(403, "Only Admin or the Super Admin can cancel a rejection");
    }
    await moveStock(m.productId, roundQty(-stockEffect(m)), session, "edit");
    const r = await movements.updateOne({ _id, kind: m.kind, qty: m.qty, voided: null }, { $set: { voided: { at: new Date(), by: person(actor), reason } } }, { session });
    if (!r.matchedCount) throw new ApiError(409, "This entry was changed by someone else just now. Reload and try again.");
    done = m;
  });
  const m = done as StockMovement | null;
  if (!m) throw notFound("Stock entry");
  await logChange(actor, {
    action: "stock.cancel",
    entity: "stock",
    entityId: String(m.productId),
    changes: { [`${m.productCode} ${m.productName}`]: { from: entryText(m), to: "Cancelled" } },
    ...(reason ? { reason } : {}),
  });
}

export interface MovementQuery {
  productId?: string;
  kind?: MovementKind;
  /** Rejected entries: defect from the supplier (in) or in factory (out) */
  direction?: StockDirection;
  q?: string;
  /** Only entries made by this person (the guard's own list) */
  byId?: string;
  /** Recorded on or after / on or before these days (YYYY-MM-DD, India time) */
  from?: string;
  to?: string;
  page?: number;
  perPage?: number;
}
/** Start of a day in India time. */
const istDayStart = (d: string) => new Date(`${d}T00:00:00+05:30`);
function movementFilter(q: MovementQuery): Filter<StockMovement> {
  const f: Filter<StockMovement> = {};
  if (q.from && DATE_RE.test(q.from)) f.at = { ...(f.at as object), $gte: istDayStart(q.from) };
  if (q.to && DATE_RE.test(q.to)) f.at = { ...(f.at as object), $lt: new Date(istDayStart(q.to).getTime() + 86400000) };
  if (q.productId && ObjectId.isValid(q.productId)) f.productId = new ObjectId(q.productId);
  if (q.kind) f.kind = q.kind;
  if (q.direction) f.direction = q.direction;
  if (q.byId) f["by.id"] = q.byId;
  if (q.q?.trim()) {
    const rx = { $regex: looseRx(q.q.trim()), $options: "i" };
    const text = { $regex: q.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const plate = cleanVehicle(q.q);
    f.$or = [{ productName: rx }, { productCode: rx }, { "dispatch.sentTo": text }, { "order.orderNo": text }, ...(plate.length >= 4 ? [{ "dispatch.vehicleNo": { $regex: plate } }] : [])];
  }
  return f;
}
export async function listMovements(q: MovementQuery) {
  const { movements } = await cols();
  const f = movementFilter(q);
  const perPage = Math.min(Math.max(q.perPage ?? 50, 5), 200);
  const page = Math.max(q.page ?? 1, 1);
  const [rows, total] = await Promise.all([movements.find(f).sort({ at: -1, _id: -1 }).skip((page - 1) * perPage).limit(perPage).toArray(), movements.countDocuments(f)]);
  return { rows: rows.map(movementView), total, page, pages: Math.max(1, Math.ceil(total / perPage)) };
}

/** Totals of the entries matching a filter (cancelled entries left out): IN, OUT and rejected. Units are added as they are. */
export async function movementTotals(q: MovementQuery) {
  const { movements } = await cols();
  const rows = await movements.aggregate<{ _id: MovementKind; qty: number; n: number }>([{ $match: { ...movementFilter(q), voided: null } }, { $group: { _id: "$kind", qty: { $sum: "$qty" }, n: { $sum: 1 } } }]).toArray();
  const get = (k: MovementKind) => rows.find((r) => r._id === k);
  return { in: roundQty(get("in")?.qty ?? 0), out: roundQty(get("out")?.qty ?? 0), rejected: roundQty(get("rejected")?.qty ?? 0), entries: rows.reduce((s, r) => s + r.n, 0) };
}

/**
 * Stock movement month by month (India time), oldest first, cancelled entries left out: IN, OUT and rejected
 * (defect from the supplier / in factory). Every unit is added as it is (pieces and kg together).
 */
export async function monthlyMovements(months = 6) {
  const { movements } = await cols();
  const last = currentMonthIST();
  const first = shiftMonth(last, -(months - 1));
  const rows = await movements
    .aggregate<{ _id: { m: string; k: MovementKind; d: StockDirection | null }; qty: number }>([
      { $match: { voided: null, at: { $gte: istDayStart(`${first}-01`) } } },
      { $group: { _id: { m: { $dateToString: { format: "%Y-%m", date: "$at", timezone: "Asia/Kolkata" } }, k: "$kind", d: { $ifNull: ["$direction", null] } }, qty: { $sum: "$qty" } } },
    ])
    .toArray();
  return Array.from({ length: months }, (_, i) => {
    const m = shiftMonth(first, i);
    const sum = (k: MovementKind, d?: StockDirection) => roundQty(rows.filter((r) => r._id.m === m && r._id.k === k && (!d || r._id.d === d)).reduce((s, r) => s + r.qty, 0));
    return { month: m, label: monthLabel(m), in: sum("in"), out: sum("out"), rejectedSupplier: sum("rejected", "in"), rejectedFactory: sum("rejected", "out") };
  });
}

/** All pieces of one product ever rejected (IN + OUT, without cancelled entries). */
export async function rejectedTotal(productId: string) {
  const { movements } = await cols();
  const [r] = await movements.aggregate<{ qty: number }>([{ $match: { productId: oid(productId, "Product"), kind: "rejected", voided: null } }, { $group: { _id: null, qty: { $sum: "$qty" } } }]).toArray();
  return roundQty(r?.qty ?? 0);
}

/** Products you can record IN / OUT for (active, in a category that keeps stock): for the product picker. */
export async function stockProducts() {
  const { products } = await cols();
  const rows = await products
    .find({ tracksStock: true, active: true }, { projection: { code: 1, name: 1, uom: 1, stockQty: 1, categoryName: 1 } })
    .collation({ locale: "en", numericOrdering: true, strength: 2 })
    .sort({ name: 1 })
    .toArray();
  return rows.map((p) => ({ _id: String(p._id), code: p.code, name: p.name, uom: p.uom, stockQty: p.stockQty, categoryName: p.categoryName }));
}
export type StockProduct = Awaited<ReturnType<typeof stockProducts>>[number];

const STOCKED: Filter<Product> = { tracksStock: true, active: true };

/** Stock counts for the Stock Levels page (active products that keep stock). A critical product counts as below minimum too. */
export async function stockSummary() {
  const { products } = await cols();
  const n = (f: Filter<Product>) => products.countDocuments(f);
  const [items, out, critical, low, over, unset] = await Promise.all([
    n(STOCKED),
    n({ ...STOCKED, stockQty: { $lte: 0 } }),
    n(CRITICAL),
    n(BELOW_MIN),
    n(ABOVE_MAX),
    n({ ...STOCKED, minStock: null }),
  ]);
  return { items, out, critical, low, over, unset };
}

/** Needs attention: how many products are below their critical level, and the emptiest few. */
export async function criticalStock(limit = 5) {
  const { products } = await cols();
  const [count, rows] = await Promise.all([
    products.countDocuments(CRITICAL),
    products.find(CRITICAL, { projection: { name: 1, stockQty: 1, criticalStock: 1 } }).sort({ stockQty: 1, name: 1 }).limit(limit).toArray(),
  ]);
  return { count, items: rows.map((p) => ({ _id: String(p._id), name: p.name, stockQty: p.stockQty, criticalStock: p.criticalStock ?? 0 })) };
}

/** Products below their minimum, with how much to order and when it would arrive if ordered today. Most urgent first. */
export async function reorderList() {
  const { products } = await cols();
  const today = todayIST();
  const rows = await products.find(BELOW_MIN).collation({ locale: "en", numericOrdering: true }).sort({ name: 1 }).toArray();
  return rows
    .map((p) => {
      const v = productView(p);
      return { ...v, status: stockStatus(v), toOrder: suggestedOrder(v), arrival: v.leadTimeDays === null ? null : shiftDate(today, v.leadTimeDays) };
    })
    .sort((a, b) => Number(b.status === "critical") - Number(a.status === "critical") || a.stockQty / (a.minStock || 1) - b.stockQty / (b.minStock || 1));
}
export type ReorderRow = Awaited<ReturnType<typeof reorderList>>[number];

/**
 * Products with no IN or OUT in the last IDLE_DAYS days: "idle" moved before that, "never" has no IN / OUT at all.
 * Rejections and cancelled entries don't count as movement.
 */
export async function idleProducts({ view, q, page: pageNo = 1, perPage = 50 }: { view: "idle" | "never"; q?: string; page?: number; perPage?: number }) {
  const { products } = await cols();
  const today = todayIST();
  const page = Math.max(1, pageNo);
  const cutoff = istMoment(shiftDate(today, -(IDLE_DAYS - 1)), "00:00");
  const match = productFilter({ q, stocked: true });
  const [r] = await products
    .aggregate<{ idle: { n: number }[]; never: { n: number }[]; rows: (Product & { lastAt?: Date })[] }>([
      { $match: match },
      {
        $lookup: {
          from: COLLECTIONS.stockMovements,
          localField: "_id",
          foreignField: "productId",
          pipeline: [{ $match: { kind: { $in: ["in", "out"] }, voided: null } }, { $sort: { at: -1 } }, { $limit: 1 }, { $project: { at: 1 } }],
          as: "last",
        },
      },
      { $set: { lastAt: { $first: "$last.at" } } },
      { $unset: "last" },
      {
        $facet: {
          idle: [{ $match: { lastAt: { $ne: null, $lt: cutoff } } }, { $count: "n" }],
          never: [{ $match: { lastAt: null } }, { $count: "n" }],
          rows: [
            { $match: view === "never" ? { lastAt: null } : { lastAt: { $ne: null, $lt: cutoff } } },
            { $sort: view === "never" ? { stockQty: -1, name: 1 } : { lastAt: 1, name: 1 } },
            { $skip: (page - 1) * perPage },
            { $limit: perPage },
          ],
        },
      },
    ])
    .toArray();
  const counts = { idle: r?.idle[0]?.n ?? 0, never: r?.never[0]?.n ?? 0 };
  const daysBetween = (from: string) => Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000);
  const rows = (r?.rows ?? []).map((p) => {
    const v = productView(p);
    return { ...v, status: stockStatus(v), lastMoved: p.lastAt ? todayIST(p.lastAt) : null, idleDays: p.lastAt ? daysBetween(todayIST(p.lastAt)) : null, addedOn: todayIST(p.createdAt) };
  });
  return { rows, counts, page, pages: Math.max(1, Math.ceil(counts[view] / perPage)) };
}

export type { Uom };
export type ProductsCollection = Collection<Product>;
