import "server-only";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Bom, type BomPart, type Product } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { BOM_LIMITS, bomKey, bomWeight, parseBomRows, tidyText, type BomSheet } from "@/lib/bom";
import { readGrids } from "@/lib/sheets/import";
import type { Workbook } from "@/lib/sheets/layout";
import { diff, logChange } from "./audit";

let ready: Promise<unknown> | null = null;
async function col() {
  const db = await getDb();
  const c = db.collection<Bom>(COLLECTIONS.boms);
  ready ??= Promise.all((INDEXES[COLLECTIONS.boms] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[boms] index setup failed:", e);
  });
  await ready;
  return { db, c };
}

const oid = (id: string) => {
  if (!ObjectId.isValid(id)) throw notFound("BOM");
  return new ObjectId(id);
};
const newPartId = () => randomUUID().replace(/-/g, "").slice(0, 10);

async function nextCode(db: Awaited<ReturnType<typeof getDb>>) {
  const r = await db
    .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
    .findOneAndUpdate({ _id: "bom_counter" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `BOM-${String(r?.seq ?? 1).padStart(3, "0")}`;
}

// ---------- input ----------

const text = (max: number, msg: string) => z.string().transform(tidyText).pipe(z.string().max(max, msg));
const optText = (max: number, msg: string) =>
  z.preprocess((v) => (v == null ? "" : v), text(max, msg)).transform((s) => s || null);
const optNum = (what: string, max: number) =>
  z.preprocess(
    (v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v) : v),
    z.number({ message: `${what} must be a number` }).min(0, `${what} can't be below 0`).max(max, `${what} is too big`).nullable(),
  );
const productId = z
  .string()
  .nullable()
  .optional()
  .transform((s) => s || null)
  .refine((s) => s == null || ObjectId.isValid(s), "Choose the product from the list");

export const partInput = z.object({
  name: text(BOM_LIMITS.name, `At most ${BOM_LIMITS.name} characters`).pipe(z.string().min(1, "Write the part name")),
  size: optText(BOM_LIMITS.size, `At most ${BOM_LIMITS.size} characters`),
  qty: optNum("Qty", 100000),
  weight: optNum("Weight", 100000),
  status: z.enum(["active", "old"]).default("active"),
  note: optText(BOM_LIMITS.note, `At most ${BOM_LIMITS.note} characters`),
  productId,
});
export type PartInput = z.infer<typeof partInput>;

export const bomInput = z.object({
  no: z.preprocess((v) => (v === "" || v == null ? null : typeof v === "string" ? Number(v) : v), z.number({ message: "No. must be a number" }).int("No. is a whole number").min(1, "No. starts at 1").max(9999).nullable()),
  name: text(BOM_LIMITS.name, `At most ${BOM_LIMITS.name} characters`).pipe(z.string().min(2, "Write the BOM name")),
  note: optText(BOM_LIMITS.note, `At most ${BOM_LIMITS.note} characters`),
  productId,
  /** Only when making a new BOM: its parts */
  parts: z.array(partInput).max(BOM_LIMITS.parts, `At most ${BOM_LIMITS.parts} parts`).optional(),
});
export type BomInput = z.infer<typeof bomInput>;

// ---------- products ----------

type ProductLite = { id: string; code: string; name: string; uom: string | null; category: string; stock: number; tracksStock: boolean; active: boolean };

async function productMap(ids: (string | null | undefined)[]) {
  const want = [...new Set(ids.filter((s): s is string => !!s && ObjectId.isValid(s)))];
  const map = new Map<string, ProductLite>();
  if (!want.length) return map;
  const db = await getDb();
  const list = await db
    .collection<Product>(COLLECTIONS.products)
    .find({ _id: { $in: want.map((s) => new ObjectId(s)) } }, { projection: { code: 1, name: 1, uom: 1, categoryName: 1, stockQty: 1, tracksStock: 1, active: 1 } })
    .toArray();
  for (const p of list) map.set(String(p._id), { id: String(p._id), code: p.code, name: p.name, uom: p.uom ?? null, category: p.categoryName, stock: p.stockQty ?? 0, tracksStock: p.tracksStock, active: p.active });
  return map;
}

async function checkProducts(ids: (string | null)[]) {
  const want = ids.filter((s): s is string => !!s);
  if (!want.length) return;
  const map = await productMap(want);
  const missing = want.find((id) => !map.has(id));
  if (missing) throw new ApiError(400, "A linked product was not found in Inventory. Choose it again from the list.");
}

// ---------- views ----------

const partView = (p: BomPart, products: Map<string, ProductLite>) => ({
  id: p.id,
  name: p.name,
  size: p.size,
  qty: p.qty,
  weight: p.weight,
  status: p.status,
  note: p.note,
  product: p.productId ? (products.get(p.productId) ?? null) : null,
});
export type BomPartView = ReturnType<typeof partView>;

const bomView = (b: Bom, products: Map<string, ProductLite>) => {
  const parts = b.parts.map((p) => partView(p, products));
  return {
    id: String(b._id),
    code: b.code,
    no: b.no,
    name: b.name,
    note: b.note,
    product: b.productId ? (products.get(b.productId) ?? null) : null,
    parts,
    counts: { active: b.parts.filter((p) => p.status === "active").length, old: b.parts.filter((p) => p.status === "old").length, linked: b.parts.filter((p) => p.productId).length },
    weight: bomWeight(b.parts),
    source: b.source,
    updatedBy: b.updatedBy,
    updatedAt: b.updatedAt.toISOString(),
  };
};
export type BomView = ReturnType<typeof bomView>;

const order = { no: 1, name: 1 } as const;

export async function listBoms() {
  const { c } = await col();
  const list = await c.find({}).sort(order).collation({ locale: "en", numericOrdering: true }).toArray();
  const products = await productMap(list.flatMap((b) => [b.productId, ...b.parts.map((p) => p.productId)]));
  return list.map((b) => bomView(b, products));
}

export async function getBom(id: string) {
  const { c } = await col();
  const b = await c.findOne({ _id: oid(id) });
  if (!b) throw notFound("BOM");
  const products = await productMap([b.productId, ...b.parts.map((p) => p.productId)]);
  // The BOMs before and after it in the list, for ‹ › buttons
  const all = await c.find({}, { projection: { name: 1, no: 1 } }).sort(order).collation({ locale: "en", numericOrdering: true }).toArray();
  const at = all.findIndex((x) => String(x._id) === id);
  const near = (x: (typeof all)[number] | undefined) => (x ? { id: String(x._id), name: x.name, no: x.no } : null);
  return { bom: bomView(b, products), prev: near(all[at - 1]), next: near(all[at + 1]) };
}

// ---------- audit ----------

const partAudit = (p: Pick<BomPart, "name" | "size" | "qty" | "weight" | "status" | "note" | "productId">) => ({
  Part: p.name,
  Size: p.size,
  Qty: p.qty,
  "Weight (kg)": p.weight,
  Status: p.status === "old" ? "Old" : "Active",
  Note: p.note,
  "Inventory product": p.productId,
});
const bomAudit = (b: Pick<Bom, "no" | "name" | "note" | "productId">) => ({ "No.": b.no, BOM: b.name, Note: b.note, "Inventory product": b.productId });

async function nameTaken(c: Awaited<ReturnType<typeof col>>["c"], name: string, exceptId?: ObjectId) {
  const other = await c.findOne({ nameKey: bomKey(name), ...(exceptId ? { _id: { $ne: exceptId } } : {}) }, { projection: { code: 1, name: 1 } });
  if (other) throw new ApiError(409, `A BOM named "${other.name}" already exists (${other.code})`, [{ field: "name", message: "Already used" }]);
}
const dup = (e: unknown, name: string) => {
  if ((e as { code?: number }).code === 11000) throw new ApiError(409, `A BOM named "${name}" already exists`, [{ field: "name", message: "Already used" }]);
  throw e;
};

// ---------- BOMs ----------

export async function createBom(input: BomInput, actor: Actor) {
  const { db, c } = await col();
  await nameTaken(c, input.name);
  const parts: BomPart[] = (input.parts ?? []).map((p) => ({ id: newPartId(), ...p }));
  await checkProducts([input.productId, ...parts.map((p) => p.productId)]);
  const now = new Date();
  const doc: Bom = {
    code: await nextCode(db),
    no: input.no,
    name: input.name,
    nameKey: bomKey(input.name),
    note: input.note,
    productId: input.productId,
    parts,
    source: "manual",
    createdBy: actor.email,
    createdAt: now,
    updatedBy: actor.email,
    updatedAt: now,
  };
  try {
    doc._id = (await c.insertOne(doc)).insertedId;
  } catch (e) {
    dup(e, input.name);
  }
  await logChange(actor, { action: "bom.create", entity: "bom", entityId: doc.code, changes: diff(null, { ...bomAudit(doc), Parts: parts.length }) });
  return { id: String(doc._id), code: doc.code };
}

export async function updateBom(id: string, input: Omit<BomInput, "parts">, actor: Actor) {
  const { c } = await col();
  const _id = oid(id);
  const before = await c.findOne({ _id });
  if (!before) throw notFound("BOM");
  await nameTaken(c, input.name, _id);
  await checkProducts([input.productId]);
  const set = { no: input.no, name: input.name, nameKey: bomKey(input.name), note: input.note, productId: input.productId, updatedBy: actor.email, updatedAt: new Date() };
  try {
    await c.updateOne({ _id }, { $set: set });
  } catch (e) {
    dup(e, input.name);
  }
  await logChange(actor, { action: "bom.update", entity: "bom", entityId: before.code, changes: diff(bomAudit(before), bomAudit(set)) });
  return { id, code: before.code };
}

export async function deleteBom(id: string, actor: Actor) {
  const { c } = await col();
  const _id = oid(id);
  const before = await c.findOne({ _id });
  if (!before) throw notFound("BOM");
  await c.deleteOne({ _id });
  await logChange(actor, { action: "bom.delete", entity: "bom", entityId: before.code, changes: diff({ ...bomAudit(before), Parts: before.parts.map((p) => p.name).join(", ") }, null) });
  return { deleted: before.code };
}

// ---------- parts ----------

export async function addPart(id: string, input: PartInput, actor: Actor) {
  const { c } = await col();
  const _id = oid(id);
  const b = await c.findOne({ _id }, { projection: { code: 1, parts: 1 } });
  if (!b) throw notFound("BOM");
  if (b.parts.length >= BOM_LIMITS.parts) throw new ApiError(400, `A BOM has at most ${BOM_LIMITS.parts} parts`);
  await checkProducts([input.productId]);
  const part: BomPart = { id: newPartId(), ...input };
  await c.updateOne({ _id }, { $push: { parts: part }, $set: { updatedBy: actor.email, updatedAt: new Date() } });
  await logChange(actor, { action: "bom.part_add", entity: "bom", entityId: b.code, changes: diff(null, partAudit(part)) });
  return { id: part.id };
}

export async function updatePart(id: string, partId: string, input: PartInput, actor: Actor) {
  const { c } = await col();
  const _id = oid(id);
  const b = await c.findOne({ _id, "parts.id": partId }, { projection: { code: 1, parts: 1 } });
  if (!b) throw notFound("Part");
  const before = b.parts.find((p) => p.id === partId)!;
  await checkProducts([input.productId]);
  const after: BomPart = { id: partId, ...input };
  await c.updateOne({ _id, "parts.id": partId }, { $set: { "parts.$": after, updatedBy: actor.email, updatedAt: new Date() } });
  await logChange(actor, { action: "bom.part_update", entity: "bom", entityId: b.code, changes: diff(partAudit(before), partAudit(after)) });
  return { id: partId };
}

export async function removePart(id: string, partId: string, actor: Actor) {
  const { c } = await col();
  const _id = oid(id);
  const b = await c.findOne({ _id, "parts.id": partId }, { projection: { code: 1, parts: 1 } });
  if (!b) throw notFound("Part");
  const before = b.parts.find((p) => p.id === partId)!;
  await c.updateOne({ _id }, { $pull: { parts: { id: partId } }, $set: { updatedBy: actor.email, updatedAt: new Date() } });
  await logChange(actor, { action: "bom.part_remove", entity: "bom", entityId: b.code, changes: diff(partAudit(before), null) });
  return { removed: partId };
}

// ---------- import (the BOM sheet) ----------

async function readSheet(buf: Buffer, file: string): Promise<BomSheet> {
  const grids = await readGrids(buf, file);
  // The first tab that has a "Part's Name" + "Size" header
  for (const g of grids) {
    const r = parseBomRows(g.rows, g.name);
    if (r.boms.length) return r;
  }
  throw new ApiError(400, `No BOM found. The sheet needs a header row with "Part's Name" and "Size" (also Sr.No., Qty per piece, Weight).`);
}

async function plan(buf: Buffer, file: string) {
  const sheet = await readSheet(buf, file);
  const { c, db } = await col();
  const existing = await c.find({}, { projection: { nameKey: 1, code: 1, name: 1 } }).toArray();
  const byKey = new Map(existing.map((b) => [b.nameKey, b]));
  // Inventory codes written in the sheet (our own Excel download has them)
  const codes = [...new Set(sheet.boms.flatMap((b) => b.parts.map((p) => p.productCode)).filter((s): s is string => !!s))];
  const products = codes.length ? await db.collection<Product>(COLLECTIONS.products).find({ code: { $in: codes } }, { projection: { code: 1 } }).toArray() : [];
  const byCode = new Map(products.map((p) => [p.code, String(p._id)]));
  const warnings = [...sheet.warnings];
  const boms = sheet.boms.map((b) => {
    const saved = byKey.get(bomKey(b.name));
    const parts = b.parts.map((p) => {
      const pid = p.productCode ? (byCode.get(p.productCode) ?? null) : null;
      if (p.productCode && !pid) warnings.push(`Row ${p.row} ${p.name}: Inventory code ${p.productCode} not found, saved without a link`);
      return { ...p, productId: pid };
    });
    return { ...b, parts, saved: saved ? saved.code : null, weight: bomWeight(parts) };
  });
  return { sheet: sheet.sheet, boms, warnings };
}

/** Preview: what the sheet holds, and which BOMs are already saved (same name). Saves nothing. */
export async function previewBomImport(buf: Buffer, file: string) {
  const p = await plan(buf, file);
  return {
    file,
    sheet: p.sheet,
    warnings: p.warnings,
    counts: { new: p.boms.filter((b) => !b.saved).length, saved: p.boms.filter((b) => b.saved).length, parts: p.boms.filter((b) => !b.saved).reduce((s, b) => s + b.parts.length, 0) },
    boms: p.boms.map((b) => ({
      row: b.row,
      no: b.no,
      name: b.name,
      note: b.note,
      saved: b.saved,
      weight: b.weight,
      old: b.parts.filter((x) => x.status === "old").length,
      parts: b.parts.map((x) => ({ row: x.row, name: x.name, size: x.size, qty: x.qty, weight: x.weight, status: x.status, linked: !!x.productId })),
    })),
  };
}
export type BomImportPreview = Awaited<ReturnType<typeof previewBomImport>>;

/** Save the BOMs that aren't saved yet. Never changes or deletes a saved BOM. */
export async function applyBomImport(buf: Buffer, file: string, actor: Actor) {
  const p = await plan(buf, file);
  const { db, c } = await col();
  const created: string[] = [];
  let parts = 0;
  for (const b of p.boms) {
    if (b.saved) continue;
    const now = new Date();
    const doc: Bom = {
      code: await nextCode(db),
      no: b.no != null && Number.isInteger(b.no) ? b.no : null,
      name: b.name,
      nameKey: bomKey(b.name),
      note: b.note,
      productId: null,
      parts: b.parts.map((x) => ({ id: newPartId(), name: x.name, size: x.size, qty: x.qty, weight: x.weight, status: x.status, note: x.note, productId: x.productId })),
      source: "import",
      createdBy: actor.email,
      createdAt: now,
      updatedBy: actor.email,
      updatedAt: now,
    };
    try {
      await c.insertOne(doc);
    } catch (e) {
      if ((e as { code?: number }).code === 11000) continue; // saved by someone else meanwhile
      throw e;
    }
    created.push(doc.code);
    parts += doc.parts.length;
  }
  if (created.length)
    await logChange(actor, { action: "bom.import", entity: "bom", entityId: created.length === 1 ? created[0] : `${created[0]}…${created[created.length - 1]}`, changes: { File: { from: null, to: file }, BOMs: { from: null, to: created.length }, Parts: { from: null, to: parts } } });
  return { created: created.length, parts, skipped: p.boms.length - created.length };
}

// ---------- Excel download ----------

/** Every BOM in the same layout as the BOM sheet (heading row, then its parts), so it can be imported back. */
export async function bomWorkbook(): Promise<Workbook> {
  const boms = await listBoms();
  const rows: (string | number | null)[][] = [];
  for (const b of boms) {
    rows.push([b.no ?? null, b.name, b.note, null, null, null, b.product?.code ?? null, null]);
    for (const p of b.parts) rows.push([b.no ?? null, p.name, p.size, p.qty, p.weight, p.status === "old" ? "Old" : "Active", p.product?.code ?? null, p.note]);
  }
  return {
    title: "BOM",
    tabs: [
      {
        name: "BOM",
        title: ["BILL OF MATERIALS (BOM)", `${boms.length} BOMs · ${boms.reduce((s, b) => s + b.parts.length, 0)} parts · each BOM's heading row, then its parts. Weight in kg as written.`],
        columns: [
          { header: "Sr.No.", kind: "int", width: 8 },
          { header: "Part's Name", kind: "text", width: 36 },
          { header: "Size", kind: "text", width: 24 },
          { header: "Qty per piece", kind: "qty", width: 12 },
          { header: "Weight", kind: "qty", width: 10 },
          { header: "Status", kind: "text", width: 9 },
          { header: "Inventory code", kind: "text", width: 14 },
          { header: "Comments", kind: "text", width: 30 },
        ],
        rows,
        footer: [],
      },
    ],
  };
}
