import "server-only";
import { ObjectId, type Collection, type Filter } from "mongodb";
import { z } from "zod";
import { getClient, getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Product, type ProductCategory, type StockMovement } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { logChange } from "./audit";
import { UOMS, categoryKey, cleanName, productKey, qtyProblem, roundQty, type MovementKind, type Uom } from "@/lib/inventory/catalog";

/**
 * Products & Inventory.
 *   Categories: the only grouping. Each says whether its products keep stock (goods) or not (services, charges).
 *   Products:   one per name (productKey), with category, unit and sale price.
 *   Stock:      only products whose category keeps stock. stockQty changes only together with a stock
 *               movement, in one database transaction, so the movements always add up to the stock.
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

export const productView = (p: Product) => ({
  _id: String(p._id),
  code: p.code,
  name: p.name,
  categoryId: String(p.categoryId),
  categoryName: p.categoryName,
  tracksStock: p.tracksStock,
  uom: p.uom,
  salePrice: p.salePrice,
  reorderLevel: p.reorderLevel ?? null,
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
  balance: m.balance,
  note: m.note ?? "",
  ref: m.ref ?? null,
  at: m.at.toISOString(),
  by: m.by.name || m.by.email,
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
        throw new ApiError(400, `${withStock.name} has ${withStock.stockQty} ${withStock.uom} in stock. Bring the stock of every product in "${before.name}" to 0 first.`);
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
  if (set.tracksStock !== undefined) Object.assign(sync, { tracksStock: set.tracksStock }, set.tracksStock ? {} : { reorderLevel: null });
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
export const productInput = z.object({
  name: z.string({ error: "Enter the product name" }).transform(cleanName).pipe(z.string().min(2, "Product name is too short").max(160, "Product name is too long")),
  categoryId: z.string({ error: "Choose a category" }).min(1, "Choose a category"),
  uom: z.enum(UOMS, { error: "Choose a unit" }),
  salePrice: price.default(0),
  reorderLevel: z.coerce.number().min(0, "Reorder level can't be negative").max(100_000_000).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
});
export const productPatch = productInput.partial().extend({ active: z.boolean().optional() });

export const STOCK_FILTERS = ["in", "zero", "low", "none"] as const;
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
  /** in = above 0, zero = 0, low = at or below reorder level, none = category keeps no stock */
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
          : { tracksStock: true, reorderLevel: { $ne: null }, $expr: { $lte: ["$stockQty", "$reorderLevel"] } },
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

const reorderFor = (tracksStock: boolean, v: number | null | undefined) => (tracksStock && v != null ? roundQty(v) : null);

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
    salePrice: input.salePrice,
    reorderLevel: reorderFor(cat.tracksStock, input.reorderLevel),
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
      throw new ApiError(400, `${before.name} has ${before.stockQty} ${before.uom} in stock, and "${cat.name}" keeps no stock. Bring the stock to 0 first.`);
    Object.assign(set, { categoryId: cat._id, categoryName: cat.name, tracksStock: cat.tracksStock });
  }
  const tracksStock = set.tracksStock ?? before.tracksStock;
  if (patch.uom !== undefined && patch.uom !== before.uom) {
    if (before.stockQty !== 0) throw new ApiError(400, `Change the unit only when the stock is 0 (now ${before.stockQty} ${before.uom}), or the quantities would mean something else.`);
    set.uom = patch.uom;
  }
  if (patch.salePrice !== undefined) set.salePrice = patch.salePrice;
  if (patch.reorderLevel !== undefined || set.tracksStock !== undefined) set.reorderLevel = reorderFor(tracksStock, patch.reorderLevel !== undefined ? patch.reorderLevel : before.reorderLevel);
  if (patch.description !== undefined) set.description = patch.description || null;
  if (patch.active !== undefined) set.active = patch.active;

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["name", "categoryName", "uom", "salePrice", "reorderLevel", "description", "active"] as const)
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

/** Delete a product added by mistake. Once it has stock history it can only be switched off. */
export async function deleteProduct(id: string, actor: Actor) {
  const { products, movements } = await cols();
  const p = await getProduct(id);
  if (await movements.countDocuments({ productId: p._id }, { limit: 1 }))
    throw new ApiError(400, `${p.name} has stock history, so it can't be deleted. Switch it off instead (it stays in past records).`);
  await products.deleteOne({ _id: p._id });
  await logChange(actor, { action: "product.delete", entity: "product", entityId: id, changes: { product: { from: `${p.code} ${p.name}`, to: null } } });
}

// ---------- stock ----------

export const stockInput = z.object({
  /** add = goods in, remove = goods out, count = set to the counted quantity, opening = first stock (only while there's no history) */
  mode: z.enum(["add", "remove", "count", "opening"]),
  qty: z.coerce.number({ error: "Enter the quantity" }).min(0, "Quantity can't be negative").max(100_000_000),
  note: z.string().trim().max(300).nullable().optional(),
});

/**
 * Change one product's stock: the product's quantity and its movement are saved together (one transaction).
 * Stock never goes below 0.
 */
export async function adjustStock(id: string, input: z.infer<typeof stockInput>, actor: Actor) {
  const { products, movements } = await cols();
  const p = await getProduct(id);
  if (!p.tracksStock) throw new ApiError(400, `${p.name} is in "${p.categoryName}", which keeps no stock.`);
  if (!p.active) throw new ApiError(400, `${p.name} is switched off. Switch it on to change its stock.`);
  const bad = qtyProblem(input.qty, p.uom);
  if (bad) throw new ApiError(400, `Quantity: ${bad}`);
  const note = input.note || null;
  if ((input.mode === "remove" || input.mode === "count") && !note) throw new ApiError(400, "Give a reason (e.g. damaged, used in job work, physical count)");

  const client = await getClient();
  const session = client.startSession();
  let saved: StockMovement | null = null;
  try {
    await session.withTransaction(async () => {
      const cur = await products.findOne({ _id: p._id }, { session });
      if (!cur) throw notFound("Product");
      let delta: number;
      let kind: MovementKind;
      if (input.mode === "opening") {
        if (await movements.countDocuments({ productId: p._id }, { session, limit: 1 })) throw new ApiError(400, "Opening stock can only be set once, before any other stock change. Use Add or Count instead.");
        delta = input.qty;
        kind = "opening";
      } else if (input.mode === "count") {
        delta = roundQty(input.qty - cur.stockQty);
        if (delta === 0) throw new ApiError(400, `Stock is already ${cur.stockQty} ${cur.uom}: nothing to change.`);
        kind = "count";
      } else {
        if (input.qty === 0) throw new ApiError(400, "Enter a quantity above 0");
        delta = input.mode === "add" ? input.qty : -input.qty;
        kind = input.mode === "add" ? "adjust_in" : "adjust_out";
      }
      const balance = roundQty(cur.stockQty + delta);
      if (balance < 0) throw new ApiError(400, `Only ${cur.stockQty} ${cur.uom} in stock: you can't remove ${input.qty}.`);
      const r = await products.updateOne({ _id: p._id, stockQty: cur.stockQty }, { $set: { stockQty: balance, updatedAt: new Date() } }, { session });
      if (!r.modifiedCount) throw new ApiError(409, "The stock changed while you were saving. Reload and try again.");
      saved = {
        productId: p._id!,
        productCode: p.code,
        productName: p.name,
        uom: p.uom,
        kind,
        qty: roundQty(delta),
        balance,
        note,
        ref: null,
        at: new Date(),
        by: { email: actor.email, name: actor.name ?? null },
      };
      saved._id = (await movements.insertOne(saved, { session })).insertedId;
    });
  } finally {
    await session.endSession();
  }
  const m = saved as StockMovement | null;
  if (!m) throw new ApiError(500, "The stock change wasn't saved. Try again.");
  await logChange(actor, { action: "stock.adjust", entity: "stock", entityId: id, reason: note ?? undefined, changes: { [`stock (${p.uom})`]: { from: roundQty(m.balance - m.qty), to: m.balance } } });
  return movementView(m);
}

export interface MovementQuery {
  productId?: string;
  kind?: MovementKind;
  q?: string;
  page?: number;
  perPage?: number;
}
export async function listMovements(q: MovementQuery) {
  const { movements } = await cols();
  const f: Filter<StockMovement> = {};
  if (q.productId && ObjectId.isValid(q.productId)) f.productId = new ObjectId(q.productId);
  if (q.kind) f.kind = q.kind;
  if (q.q?.trim()) {
    const rx = { $regex: escapeRx(q.q.trim()), $options: "i" };
    f.$or = [{ productName: rx }, { productCode: rx }, { note: rx }];
  }
  const perPage = Math.min(Math.max(q.perPage ?? 50, 10), 200);
  const page = Math.max(q.page ?? 1, 1);
  const [rows, total] = await Promise.all([movements.find(f).sort({ at: -1 }).skip((page - 1) * perPage).limit(perPage).toArray(), movements.countDocuments(f)]);
  return { rows: rows.map(movementView), total, page, pages: Math.max(1, Math.ceil(total / perPage)) };
}

/** Which of these products already have stock history (their first change may be "Opening stock" only if not). */
export async function productsWithHistory(ids: string[]) {
  const { movements } = await cols();
  const valid = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (!valid.length) return new Set<string>();
  return new Set((await movements.distinct("productId", { productId: { $in: valid } })).map(String));
}

/** Stock summary for the Stock page header (active products that keep stock). */
export async function stockSummary() {
  const { products } = await cols();
  const [r] = await products
    .aggregate<{ items: number; inStock: number; low: number; value: number }>([
      { $match: { tracksStock: true, active: true } },
      {
        $group: {
          _id: null,
          items: { $sum: 1 },
          inStock: { $sum: { $cond: [{ $gt: ["$stockQty", 0] }, 1, 0] } },
          low: { $sum: { $cond: [{ $and: [{ $isNumber: "$reorderLevel" }, { $lte: ["$stockQty", "$reorderLevel"] }] }, 1, 0] } },
          value: { $sum: { $multiply: ["$stockQty", "$salePrice"] } },
        },
      },
    ])
    .toArray();
  return r ?? { items: 0, inStock: 0, low: 0, value: 0 };
}

export type { Uom };
export type ProductsCollection = Collection<Product>;
