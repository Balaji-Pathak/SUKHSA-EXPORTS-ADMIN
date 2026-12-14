import "server-only";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Product, type ProductCategory } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { logChange } from "@/lib/services/audit";
import { readGrids, text, type Grid } from "@/lib/sheets/import";
import type { SheetTab, Workbook } from "@/lib/sheets/layout";
import { COMPANY } from "@/lib/company";
import { LEVEL_KEYS, NO_LEVELS, categoryKey, cleanName, levelsProblem, parseUom, productKey, roundQty, stockForCategoryName, type StockLevels, type Uom } from "./catalog";

/**
 * Product list import (Excel / CSV): the master product sheet, our own "Download list" export, or any sheet with a
 * "Product Name" column. Products are matched by Code (when the sheet has one) or by name (productKey: case, spaces
 * and "*" / "x" don't matter). New names are added; existing products get only the columns that are filled in.
 * A blank sale price never wipes a saved price (new products get 0). Nothing is deleted.
 *
 * Sarvottam (COMPANY.productSizeWeight) also reads "Size (MM)" and "Weight", and a new product may have no unit.
 * Like the price, a blank size or weight never wipes a saved one. Other companies ignore these columns.
 */
const SIZE_WEIGHT = !!COMPANY.productSizeWeight;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS = {
  name: ["productname", "itemname", "product", "name", "item"],
  code: ["code", "productcode", "itemcode", "sku"],
  category: ["mappedcategory", "category", "productcategory", "group"],
  uom: ["uom", "unit", "units", "unitofmeasurement", "unitofmeasure"],
  price: ["salepriceinr", "saleprice", "sellingprice", "price", "rate", "mrp"],
  minStock: ["minimumstock", "minimumstocklevel", "minstock", "reorderlevel"],
  maxStock: ["maximumstock", "maximumstocklevel", "maxstock"],
  criticalStock: ["criticalstock", "criticalstocklevel"],
  size: ["sizemm", "sizeinmm", "size"],
  weight: ["weight", "weightkg", "avgwtperpcinkg"],
  leadTimeDays: ["leadtimedays", "leadtime", "procurementleadtimedays", "averageprocurementleadtime", "averageprocurementleadtimedays"],
} as const;
type ColKey = keyof typeof COLS;

function findHeader(g: Grid) {
  for (let i = 0; i < Math.min(g.rows.length, 40); i++) {
    const cells = (g.rows[i] ?? []).map((c) => norm(text(c)));
    const at = (keys: readonly string[]) => cells.findIndex((c) => keys.includes(c));
    const name = at(COLS.name);
    if (name >= 0 && cells.some((c, j) => j !== name && c)) {
      return { index: i, cols: Object.fromEntries((Object.keys(COLS) as ColKey[]).map((k) => [k, at(COLS[k])])) as Record<ColKey, number> };
    }
  }
  return null;
}

const toPrice = (v: unknown): number | null | "bad" => {
  if (typeof v === "number") return v < 0 ? "bad" : Math.round(v * 100) / 100;
  const s = text(v).replace(/[₹,\s]|rs\.?|inr/gi, "");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : "bad";
};

/** A weight as written (up to 3 decimals: 93.55 ÷ 2 = 46.775). */
const toWeight = (v: unknown): number | null | "bad" => {
  if (typeof v === "number") return v < 0 ? "bad" : roundQty(v);
  const s = text(v).replace(/[,\s]|kgs?\.?$/gi, "");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? roundQty(n) : "bad";
};

const LEVEL_NAME: Record<keyof StockLevels, string> = { minStock: "Minimum stock", maxStock: "Maximum stock", criticalStock: "Critical stock", leadTimeDays: "Lead time (days)" };

export interface ImportChange {
  field: string;
  from: string | number | null;
  to: string | number;
}
export interface ImportRow {
  row: number;
  name: string;
  code: string | null;
  action: "new" | "update";
  category: string;
  tracksStock: boolean;
  uom: Uom | null;
  /** Sarvottam only (null elsewhere, or when blank) */
  size: string | null;
  weight: number | null;
  price: number;
  /** Stock levels filled in on the sheet */
  levels: Partial<StockLevels>;
  changes: ImportChange[];
}
export interface ProductImportPreview {
  file: string;
  sheet: string;
  rowsRead: number;
  rows: ImportRow[];
  unchanged: number;
  newCategories: { name: string; tracksStock: boolean }[];
  duplicates: { row: number; name: string; sameAs: string }[];
  issues: { row: number; name: string; message: string }[];
  /** New products per category name */
  counts: Record<string, number>;
}

interface Planned {
  row: ImportRow;
  existing: Product | null;
  categoryKey: string;
}

async function plan(buf: Buffer, file: string, updateExisting: boolean) {
  const grids = await readGrids(buf, file);
  let found: { grid: Grid; header: NonNullable<ReturnType<typeof findHeader>> } | null = null;
  for (const g of grids) {
    const h = findHeader(g);
    if (h) {
      found = { grid: g, header: h };
      break;
    }
  }
  if (!found) throw new ApiError(400, 'No "Product Name" column found. The sheet needs at least Product Name, and for new products Category and UOM.');
  const { grid, header } = found;
  const c = header.cols;

  const db = await getDb();
  const [products, categories] = await Promise.all([
    db.collection<Product>(COLLECTIONS.products).find({}).toArray(),
    db.collection<ProductCategory>(COLLECTIONS.productCategories).find({}).toArray(),
  ]);
  const byKey = new Map(products.map((p) => [p.nameKey, p]));
  const byCode = new Map(products.map((p) => [p.code.toUpperCase(), p]));
  const catByKey = new Map(categories.map((x) => [x.nameKey, x]));
  const newCats = new Map<string, { name: string; tracksStock: boolean }>();

  const out: Planned[] = [];
  const duplicates: ProductImportPreview["duplicates"] = [];
  const issues: ProductImportPreview["issues"] = [];
  const seen = new Map<string, { row: number; name: string }>();
  let unchanged = 0;
  let rowsRead = 0;

  for (let i = header.index + 1; i < grid.rows.length; i++) {
    const r = grid.rows[i] ?? [];
    const cell = (k: ColKey) => (c[k] >= 0 ? r[c[k]] : undefined);
    const name = cleanName(text(cell("name")));
    const rowNo = i + 1;
    if (!name) continue;
    const catText = cleanName(text(cell("category")));
    const uomText = text(cell("uom"));
    // Sheet totals ("Total · 344 Items", "Grand Total") have no category and no unit.
    if (!catText && !uomText && (/^(grand\s*)?total$/i.test(name) || /^\d+\s+items?$/i.test(name) || r.some((v) => /^(grand\s*)?total$/i.test(text(v))))) continue;
    rowsRead++;
    if (name.length > 160) {
      issues.push({ row: rowNo, name: name.slice(0, 60) + "…", message: "Name is longer than 160 characters" });
      continue;
    }

    const code = c.code >= 0 ? text(cell("code")).toUpperCase() || null : null;
    const key = productKey(name);
    const first = seen.get(key) ?? (code ? seen.get(`code:${code}`) : undefined);
    if (first) {
      duplicates.push({ row: rowNo, name, sameAs: `row ${first.row} (${first.name})` });
      continue;
    }
    seen.set(key, { row: rowNo, name });
    if (code) seen.set(`code:${code}`, { row: rowNo, name });

    // By our code first (renames keep working); otherwise by name.
    const existing = (code && byCode.get(code)) || byKey.get(key) || null;
    if (existing && !updateExisting) {
      unchanged++;
      continue;
    }
    // A renamed product (matched by code) must not take another product's name.
    if (existing && key !== existing.nameKey && byKey.get(key) && byKey.get(key)!._id!.toString() !== existing._id!.toString()) {
      issues.push({ row: rowNo, name, message: `Another product is already called "${byKey.get(key)!.name}"` });
      continue;
    }

    // Category: listed, or new (created on save; "Services & Non-Inventory"-like names keep no stock).
    let catName: string | null = null;
    let catStock: boolean | null = null;
    let catK = "";
    if (catText) {
      catK = categoryKey(catText);
      const known = catByKey.get(catK);
      if (known) {
        catName = known.name;
        catStock = known.tracksStock;
      } else {
        const planned = newCats.get(catK) ?? { name: catText, tracksStock: stockForCategoryName(catText) };
        newCats.set(catK, planned);
        catName = planned.name;
        catStock = planned.tracksStock;
      }
    }

    const uom = uomText ? parseUom(uomText) : null;
    if (uomText && !uom) {
      issues.push({ row: rowNo, name, message: `Unknown unit "${uomText}" (use PCS, KGS, PRS, UNITS, NOS, SET, MTR, LTR, BOX or ROLL)` });
      continue;
    }
    const size = SIZE_WEIGHT ? cleanName(text(cell("size"))) || null : null;
    const weight = SIZE_WEIGHT ? toWeight(cell("weight")) : null;
    if (weight === "bad") {
      issues.push({ row: rowNo, name, message: `Weight "${text(cell("weight"))}" is not a number` });
      continue;
    }
    if (size && size.length > 60) {
      issues.push({ row: rowNo, name, message: "Size is longer than 60 characters" });
      continue;
    }
    const price = toPrice(cell("price"));
    if (price === "bad") {
      issues.push({ row: rowNo, name, message: `Sale price "${text(cell("price"))}" is not a number` });
      continue;
    }

    // Stock levels: only for products that keep stock; a blank cell never clears a saved level.
    const levels: Partial<StockLevels> = {};
    let badLevel: string | null = null;
    if (catStock ?? existing?.tracksStock) {
      for (const k of LEVEL_KEYS) {
        const v = toPrice(cell(k));
        if (v === null) continue;
        if (v === "bad" || (k === "leadTimeDays" && (!Number.isInteger(v) || v > 730))) {
          badLevel = `${LEVEL_NAME[k]} "${text(cell(k))}" is not a valid number`;
          break;
        }
        levels[k] = v;
      }
      badLevel ??= levelsProblem({ ...NO_LEVELS, ...Object.fromEntries(LEVEL_KEYS.map((k) => [k, levels[k] ?? existing?.[k] ?? null])) });
    }
    if (badLevel) {
      issues.push({ row: rowNo, name, message: badLevel });
      continue;
    }

    if (!existing) {
      if (!catName || catStock === null) {
        issues.push({ row: rowNo, name, message: "New product without a category" });
        continue;
      }
      if (!uom && !SIZE_WEIGHT) {
        issues.push({ row: rowNo, name, message: "New product without a unit (UOM)" });
        continue;
      }
      out.push({ existing: null, categoryKey: catK, row: { row: rowNo, name, code: null, action: "new", category: catName, tracksStock: catStock, uom, size, weight, price: price ?? 0, levels, changes: [] } });
      continue;
    }

    const changes: ImportChange[] = [];
    if (name !== existing.name) changes.push({ field: "Name", from: existing.name, to: name });
    const tracksStock = catName ? catStock! : existing.tracksStock;
    if (catName && catK !== categoryKey(existing.categoryName)) {
      if (!tracksStock && existing.stockQty !== 0) {
        issues.push({ row: rowNo, name, message: `Has ${existing.stockQty} in stock, and "${catName}" keeps no stock: bring the stock to 0 first` });
        continue;
      }
      changes.push({ field: "Category", from: existing.categoryName, to: catName });
    }
    if (uom && uom !== existing.uom) changes.push({ field: "Unit", from: existing.uom, to: uom });
    if (size !== null && size !== (existing.size ?? null)) changes.push({ field: "Size", from: existing.size ?? null, to: size });
    if (weight !== null && weight !== (existing.weight ?? null)) changes.push({ field: "Weight", from: existing.weight ?? null, to: weight });
    if (price !== null && price !== existing.salePrice) changes.push({ field: "Sale price", from: existing.salePrice, to: price });
    for (const k of LEVEL_KEYS) if (levels[k] !== undefined && levels[k] !== (existing[k] ?? null)) changes.push({ field: LEVEL_NAME[k], from: existing[k] ?? null, to: levels[k]! });
    if (!changes.length) {
      unchanged++;
      continue;
    }
    out.push({
      existing,
      categoryKey: catName ? catK : categoryKey(existing.categoryName),
      row: { row: rowNo, name, code: existing.code, action: "update", category: catName ?? existing.categoryName, tracksStock, uom: uom ?? existing.uom, size: size ?? existing.size ?? null, weight: weight ?? existing.weight ?? null, price: price ?? existing.salePrice, levels, changes },
    });
  }

  const counts: Record<string, number> = {};
  for (const p of out) if (p.row.action === "new") counts[p.row.category] = (counts[p.row.category] ?? 0) + 1;
  const preview: ProductImportPreview = {
    file,
    sheet: grid.name,
    rowsRead,
    rows: out.map((p) => p.row),
    unchanged,
    newCategories: [...newCats.values()],
    duplicates,
    issues,
    counts,
  };
  return { preview, planned: out, catByKey };
}

export async function previewProductImport(buf: Buffer, file: string, updateExisting = true) {
  return (await plan(buf, file, updateExisting)).preview;
}

/** Save the import: new categories first, then new products (codes in sheet order), then updates. */
export async function applyProductImport(buf: Buffer, file: string, actor: Actor, updateExisting = true) {
  const { preview, planned, catByKey } = await plan(buf, file, updateExisting);
  const db = await getDb();
  const catsCol = db.collection<ProductCategory>(COLLECTIONS.productCategories);
  const productsCol = db.collection<Product>(COLLECTIONS.products);
  const now = new Date();

  for (const nc of preview.newCategories) {
    const k = categoryKey(nc.name);
    const doc: ProductCategory = { name: nc.name, nameKey: k, tracksStock: nc.tracksStock, description: null, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
    try {
      doc._id = (await catsCol.insertOne(doc)).insertedId;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
      // Added by someone else a moment ago: use theirs.
    }
    catByKey.set(k, (doc._id ? doc : await catsCol.findOne({ nameKey: k })) as (typeof catByKey extends Map<string, infer V> ? V : never));
  }

  const fresh = planned.filter((p) => !p.existing);
  let created = 0;
  let updated = 0;
  const failed: { row: number; name: string; message: string }[] = [];

  if (fresh.length) {
    const r = await db
      .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
      .findOneAndUpdate({ _id: "product_counter" }, { $inc: { seq: fresh.length } }, { upsert: true, returnDocument: "after" });
    let seq = (r?.seq ?? fresh.length) - fresh.length;
    const docs: Product[] = fresh.map((p) => {
      const cat = catByKey.get(p.categoryKey)!;
      seq++;
      return {
        code: `PRD-${String(seq).padStart(4, "0")}`,
        name: p.row.name,
        nameKey: productKey(p.row.name),
        categoryId: cat._id as ObjectId,
        categoryName: cat.name,
        tracksStock: cat.tracksStock,
        uom: p.row.uom,
        ...(SIZE_WEIGHT ? { size: p.row.size, weight: p.row.weight } : {}),
        salePrice: p.row.price,
        ...NO_LEVELS,
        ...p.row.levels,
        stockQty: 0,
        description: null,
        active: true,
        source: "import",
        createdBy: actor.email,
        createdAt: now,
        updatedAt: now,
      };
    });
    try {
      const res = await productsCol.insertMany(docs, { ordered: false });
      created = res.insertedCount;
    } catch (e) {
      const err = e as { insertedCount?: number; writeErrors?: { index?: number; err?: { index?: number } }[]; code?: number };
      if (err.insertedCount === undefined) throw e;
      created = err.insertedCount;
      for (const w of err.writeErrors ?? []) {
        const at = w.index ?? w.err?.index ?? -1;
        const p = fresh[at];
        if (p) failed.push({ row: p.row.row, name: p.row.name, message: "Already added (by someone else, a moment ago)" });
      }
    }
  }

  for (const p of planned.filter((x) => x.existing)) {
    const ex = p.existing!;
    const cat = catByKey.get(p.categoryKey);
    const set: Partial<Product> = { updatedAt: now };
    for (const ch of p.row.changes) {
      if (ch.field === "Name") Object.assign(set, { name: p.row.name, nameKey: productKey(p.row.name) });
      if (ch.field === "Category" && cat) Object.assign(set, { categoryId: cat._id, categoryName: cat.name, tracksStock: cat.tracksStock, ...(cat.tracksStock ? {} : NO_LEVELS) });
      if (ch.field === "Unit") set.uom = p.row.uom;
      if (ch.field === "Size") set.size = p.row.size;
      if (ch.field === "Weight") set.weight = p.row.weight;
      if (ch.field === "Sale price") set.salePrice = p.row.price;
    }
    Object.assign(set, p.row.levels);
    try {
      // Guard: stock-dependent changes only if the stock is still what the preview saw.
      const r = await productsCol.updateOne({ _id: ex._id, stockQty: ex.stockQty }, { $set: set });
      if (r.matchedCount) updated++;
      else failed.push({ row: p.row.row, name: p.row.name, message: "Its stock changed while importing: try again" });
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
      failed.push({ row: p.row.row, name: p.row.name, message: "Another product already has this name" });
    }
  }

  await logChange(actor, {
    action: "product.import",
    entity: "product",
    entityId: file,
    changes: {
      added: { from: null, to: created },
      updated: { from: null, to: updated },
      ...(preview.newCategories.length ? { "new categories": { from: null, to: preview.newCategories.map((c) => c.name).join(", ") } } : {}),
    },
  });
  return { created, updated, unchanged: preview.unchanged, newCategories: preview.newCategories.length, duplicates: preview.duplicates.length, skipped: preview.issues.length, failed };
}

/** The product list as an import-ready workbook (edit it and upload it again to update products). */
export async function productsWorkbook(): Promise<Workbook> {
  const db = await getDb();
  const products = await db.collection<Product>(COLLECTIONS.products).find({}).collation({ locale: "en", numericOrdering: true, strength: 2 }).sort({ categoryName: 1, name: 1 }).toArray();
  const tab: SheetTab = {
    name: "Products",
    title: [
      `${COMPANY.name} · Product list`,
      `${products.length} products · Edit any column except Available Stock and Status, and upload it again (Products → Import). Rows are matched by Code.`,
    ],
    columns: [
      { header: "Code", kind: "text", width: 11 },
      { header: "Product Name", kind: "text", width: 44 },
      { header: "Category", kind: "text", width: 24 },
      { header: "UOM", kind: "text", width: 8 },
      ...(SIZE_WEIGHT ? ([{ header: "Size (MM)", kind: "text", width: 18 }, { header: "Weight", kind: "qty", width: 10 }] as const) : []),
      { header: "Sale Price (INR)", kind: "money", width: 15 },
      { header: "Available Stock", kind: "qty", width: 13 },
      { header: "Minimum Stock", kind: "qty", width: 13 },
      { header: "Maximum Stock", kind: "qty", width: 13 },
      { header: "Critical Stock", kind: "qty", width: 13 },
      { header: "Lead Time (days)", kind: "int", width: 13 },
      { header: "Status", kind: "text", width: 10 },
    ],
    rows: products.map((p) => [
      p.code,
      p.name,
      p.categoryName,
      p.uom,
      ...(SIZE_WEIGHT ? [p.size ?? null, p.weight ?? null] : []),
      p.salePrice,
      p.tracksStock ? p.stockQty : null,
      p.minStock ?? null,
      p.maxStock ?? null,
      p.criticalStock ?? null,
      p.leadTimeDays ?? null,
      p.active ? "Active" : "Off",
    ]),
    footer: [],
  };
  return { title: `${COMPANY.shortName} Products`, tabs: [tab] };
}
