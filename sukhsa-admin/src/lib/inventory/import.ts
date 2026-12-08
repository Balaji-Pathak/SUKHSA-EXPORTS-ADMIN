import "server-only";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Product, type ProductCategory } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { logChange } from "@/lib/services/audit";
import { readGrids, text, type Grid } from "@/lib/sheets/import";
import type { SheetTab, Workbook } from "@/lib/sheets/layout";
import { COMPANY } from "@/lib/company";
import {
  PRODUCT_TYPES,
  TYPE_LABEL,
  categoryKey,
  cleanName,
  isStocked,
  parseUom,
  productKey,
  typeForCategoryName,
  typeForProduct,
  type ProductType,
  type Uom,
} from "./catalog";

/**
 * Product list import (Excel / CSV): the master product sheet, our own "Download list" export, or any sheet with a
 * "Product Name" column. Products are matched by Code (when the sheet has one) or by name (productKey: case, spaces
 * and "*" / "x" don't matter). New names are added; existing products get only the columns that are filled in.
 * A blank sale price never wipes a saved price (new products get 0). Nothing is deleted.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS = {
  name: ["productname", "itemname", "product", "name", "item"],
  code: ["code", "productcode", "itemcode", "sku"],
  category: ["mappedcategory", "category", "productcategory", "group"],
  type: ["type", "producttype", "itemtype"],
  uom: ["uom", "unit", "units", "unitofmeasurement", "unitofmeasure"],
  price: ["salepriceinr", "saleprice", "sellingprice", "price", "rate", "mrp"],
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

const typeFromText = (s: string): ProductType | null => {
  const k = norm(s);
  if (!k) return null;
  for (const t of PRODUCT_TYPES) if (norm(TYPE_LABEL[t]) === k || norm(t) === k) return t;
  if (k.startsWith("raw")) return "raw_material";
  if (k.startsWith("semi")) return "semi_finished";
  if (k.startsWith("finished")) return "finished_good";
  if (k.startsWith("service")) return "service";
  if (k.startsWith("noninventory") || k.startsWith("nonstock")) return "non_inventory";
  return null;
};

const toPrice = (v: unknown): number | null | "bad" => {
  if (typeof v === "number") return v < 0 ? "bad" : Math.round(v * 100) / 100;
  const s = text(v).replace(/[₹,\s]|rs\.?|inr/gi, "");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : "bad";
};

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
  type: ProductType;
  uom: Uom;
  price: number;
  changes: ImportChange[];
}
export interface ProductImportPreview {
  file: string;
  sheet: string;
  rowsRead: number;
  rows: ImportRow[];
  unchanged: number;
  newCategories: { name: string; type: ProductType }[];
  duplicates: { row: number; name: string; sameAs: string }[];
  issues: { row: number; name: string; message: string }[];
  counts: Record<ProductType, number>;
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
  const newCats = new Map<string, { name: string; type: ProductType }>();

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

    // Category: listed, or new (created on save with a type from its name).
    let catName: string | null = null;
    let catType: ProductType | null = null;
    let catK = "";
    if (catText) {
      catK = categoryKey(catText);
      const known = catByKey.get(catK);
      if (known) {
        catName = known.name;
        catType = known.defaultType;
      } else {
        const planned = newCats.get(catK) ?? { name: catText, type: typeForCategoryName(catText) };
        newCats.set(catK, planned);
        catName = planned.name;
        catType = planned.type;
      }
    }

    const uom = uomText ? parseUom(uomText) : null;
    if (uomText && !uom) {
      issues.push({ row: rowNo, name, message: `Unknown unit "${uomText}" (use PCS, KGS, PRS, UNITS, NOS, SET, MTR, LTR, BOX or ROLL)` });
      continue;
    }
    const price = toPrice(cell("price"));
    if (price === "bad") {
      issues.push({ row: rowNo, name, message: `Sale price "${text(cell("price"))}" is not a number` });
      continue;
    }
    const typeText = c.type >= 0 ? text(cell("type")) : "";
    const typeGiven = typeFromText(typeText);
    if (typeText && !typeGiven) {
      issues.push({ row: rowNo, name, message: `Unknown type "${typeText}" (use ${PRODUCT_TYPES.map((t) => TYPE_LABEL[t]).join(", ")})` });
      continue;
    }

    if (!existing) {
      if (!catName || !catType) {
        issues.push({ row: rowNo, name, message: "New product without a category" });
        continue;
      }
      if (!uom) {
        issues.push({ row: rowNo, name, message: "New product without a unit (UOM)" });
        continue;
      }
      const type = typeGiven ?? typeForProduct(catType, name);
      out.push({ existing: null, categoryKey: catK, row: { row: rowNo, name, code: null, action: "new", category: catName, type, uom, price: price ?? 0, changes: [] } });
      continue;
    }

    const changes: ImportChange[] = [];
    if (name !== existing.name) changes.push({ field: "Name", from: existing.name, to: name });
    if (catName && catK !== categoryKey(existing.categoryName)) changes.push({ field: "Category", from: existing.categoryName, to: catName });
    const type = typeGiven ?? existing.type;
    if (type !== existing.type) {
      if (!isStocked(type) && existing.stockQty !== 0) {
        issues.push({ row: rowNo, name, message: `Has ${existing.stockQty} ${existing.uom} in stock: can't become ${TYPE_LABEL[type]} until the stock is 0` });
        continue;
      }
      changes.push({ field: "Type", from: TYPE_LABEL[existing.type], to: TYPE_LABEL[type] });
    }
    if (uom && uom !== existing.uom) {
      if (existing.stockQty !== 0) {
        issues.push({ row: rowNo, name, message: `Unit can change only when the stock is 0 (now ${existing.stockQty} ${existing.uom})` });
        continue;
      }
      changes.push({ field: "Unit", from: existing.uom, to: uom });
    }
    if (price !== null && price !== existing.salePrice) changes.push({ field: "Sale price", from: existing.salePrice, to: price });
    if (!changes.length) {
      unchanged++;
      continue;
    }
    out.push({
      existing,
      categoryKey: catName ? catK : categoryKey(existing.categoryName),
      row: { row: rowNo, name, code: existing.code, action: "update", category: catName ?? existing.categoryName, type, uom: uom ?? existing.uom, price: price ?? existing.salePrice, changes },
    });
  }

  const counts = Object.fromEntries(PRODUCT_TYPES.map((t) => [t, out.filter((p) => p.row.action === "new" && p.row.type === t).length])) as Record<ProductType, number>;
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
    const doc: ProductCategory = { name: nc.name, nameKey: k, defaultType: nc.type, description: null, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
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
        type: p.row.type,
        categoryId: cat._id as ObjectId,
        categoryName: cat.name,
        uom: p.row.uom,
        salePrice: p.row.price,
        reorderLevel: null,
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
      if (ch.field === "Category" && cat) Object.assign(set, { categoryId: cat._id, categoryName: cat.name });
      if (ch.field === "Type") Object.assign(set, { type: p.row.type, ...(isStocked(p.row.type) ? {} : { reorderLevel: null }) });
      if (ch.field === "Unit") set.uom = p.row.uom;
      if (ch.field === "Sale price") set.salePrice = p.row.price;
    }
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
      `${products.length} products · Edit Product Name, Category, Type, UOM or Sale Price and upload it again (Products → Import). Rows are matched by Code.`,
    ],
    columns: [
      { header: "Code", kind: "text", width: 11 },
      { header: "Product Name", kind: "text", width: 44 },
      { header: "Category", kind: "text", width: 24 },
      { header: "Type", kind: "text", width: 16 },
      { header: "UOM", kind: "text", width: 8 },
      { header: "Sale Price (INR)", kind: "money", width: 15 },
      { header: "Stock", kind: "rate", width: 11 },
      { header: "Reorder Level", kind: "rate", width: 13 },
      { header: "Status", kind: "text", width: 10 },
    ],
    rows: products.map((p) => [
      p.code,
      p.name,
      p.categoryName,
      TYPE_LABEL[p.type],
      p.uom,
      p.salePrice,
      isStocked(p.type) ? p.stockQty : null,
      p.reorderLevel ?? null,
      p.active ? "Active" : "Off",
    ]),
    footer: [],
  };
  return { title: `${COMPANY.shortName} Products`, tabs: [tab] };
}
