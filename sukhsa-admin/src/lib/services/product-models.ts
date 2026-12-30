import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type ProductModel } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { GLASS_OPTIONS, MILL_SIZES, MODEL_SPEC_KEYS, NA, NA_FIELDS, SINGLE_VALUE_SPECS, TAPA_OPTIONS, codeOfModel, editableInOrder, isBT, isOpenVariant, isSimple, modelCode, naAllowed, pulleyPerOrder, VARIANT_CODES, fieldOf, type ModelSpecKey } from "@/lib/orders/fields";
import { SHEET_MODELS } from "@/lib/orders/sheet-models";
import { logChange } from "./audit";

/**
 * Product models (templates) for faster order entry. A model = Size + Plate + Variant plus the allowed values of
 * each spec. Quantity, Color and Brand are never stored here.
 * Anyone who sees orders (CEO, Admin, Supervisor) can save a model from the order form; Admin / CEO manage them.
 */

const optionOf = (key: "size" | "plate" | ModelSpecKey, label: string) =>
  z.string().trim().refine((v) => fieldOf(key).options.includes(v), `Choose one of the listed ${label} options`);

export const modelInput = z.object({
  size: optionOf("size", "size"),
  /** "" for Frame / Jugaad (plate chosen in each order) */
  plate: z.string().trim(),
  variant: z.string().trim().refine((v) => v === "" || VARIANT_CODES.includes(v), "Choose a listed variant").default(""),
  specs: z.object(
    Object.fromEntries(
      MODEL_SPEC_KEYS.map((k) => [
        k,
        z
          .array(optionOf(k, fieldOf(k).label.toLowerCase()))
          // (at least one value is checked below: BT models save no pulley)
          .max(SINGLE_VALUE_SPECS.includes(k) ? 1 : 30, `A model has one ${fieldOf(k).label.toLowerCase()}`),
      ]),
    ) as Record<ModelSpecKey, z.ZodArray<z.ZodString>>,
  ),
  note: z.string().trim().max(300).nullable().optional(),
  /** BT models only: 40MM / 60MM */
  glass: z.string().trim().nullable().optional(),
  /** The model's name, typed when saving. Empty = made from Size, Plate, Variant… ("14JT 3MM E - 30MM"). */
  name: z.string().trim().max(60, "A model name can be at most 60 characters").transform((v) => v.replace(/\s+/g, " ")).optional(),
  /** Optional Tapa options (any Tapa can still be chosen in the order) */
  tapa: z.array(z.string().trim().refine((v) => TAPA_OPTIONS.includes(v), "Choose a listed Tapa option")).max(20).default([]),
  /** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM */
  millSize: z.string().trim().refine((v) => v === "" || MILL_SIZES.includes(v), "Choose a listed size in MM").nullable().optional(),
}).superRefine((m, ctx) => {
  if (isSimple(m.size)) {
    // 3 Leg Mill / Fix Stone / Runner Stone: only the size in MM
    if (m.plate || m.variant || m.glass || m.tapa.length || MODEL_SPEC_KEYS.some((k) => m.specs[k].length)) ctx.addIssue({ code: "custom", path: ["size"], message: `${m.size} models have only a size in MM` });
    return;
  }
  if (m.millSize) ctx.addIssue({ code: "custom", path: ["millSize"], message: "Size in MM is only for 3 Leg Mill, Fix Stone and Runner Stone" });
  const open = !isBT(m.size) && isOpenVariant(m.variant);
  if (open ? m.plate !== "" : !fieldOf("plate").options.includes(m.plate)) ctx.addIssue({ code: "custom", path: ["plate"], message: open ? "Frame / Jugaad models have no fixed plate" : "Choose one of the listed plate options" });
  if (open && (m.specs.belt.length !== 1 || m.specs.belt[0] !== NA)) ctx.addIssue({ code: "custom", path: ["specs", "belt"], message: "No belt is given with Frame / Jugaad (Belt is N/A)" });
  if (isBT(m.size) && !GLASS_OPTIONS.includes(m.glass ?? "")) ctx.addIssue({ code: "custom", path: ["glass"], message: `Choose glass (${GLASS_OPTIONS.join(" or ")})` });
  if (!isBT(m.size) && m.glass) ctx.addIssue({ code: "custom", path: ["glass"], message: "Glass is only for BT sizes" });
  for (const k of MODEL_SPEC_KEYS) {
    const perOrder = k === "pulley" && pulleyPerOrder(m.size);
    if (perOrder && m.specs[k].length) ctx.addIssue({ code: "custom", path: ["specs", k], message: "BT models don't save a pulley: it is chosen in each order" });
    if (!perOrder && !m.specs[k].length) ctx.addIssue({ code: "custom", path: ["specs", k], message: `Choose at least one ${fieldOf(k).label.toLowerCase()}` });
  }
  // JT models have one fixed shaft: it is part of the model's name ("14JT 3MM E - 30MM")
  if (!isBT(m.size) && !open && m.specs.shaft.length > 1) ctx.addIssue({ code: "custom", path: ["specs", "shaft"], message: "A JT model has one shaft (it is part of the model's name)" });
  for (const k of NA_FIELDS as ModelSpecKey[]) if (!naAllowed(k, m.size, m.variant) && m.specs[k].includes(NA)) ctx.addIssue({ code: "custom", path: ["specs", k], message: "N/A is only for BT sizes" });
});
export type ModelInput = z.infer<typeof modelInput>;

let ready: Promise<unknown> | null = null;
async function col() {
  const c = (await getDb()).collection<ProductModel>(COLLECTIONS.productModels);
  ready ??= Promise.all((INDEXES[COLLECTIONS.productModels] ?? []).map(([spec, opts]) => c.createIndex(spec, opts)))
    .then(() => addShaftToJtNames(c))
    .catch((e) => {
    ready = null;
    console.error("[models] index setup failed:", e);
  });
  await ready;
  return c;
}

const ADMINS = new Set(["admin", "super_admin"]);

/**
 * JT model names now end with their shaft ("14JT 3MM E" -> "14JT 3MM E - 30MM"). Saved models with the older name are
 * renamed once, when the server starts (safe to run again: models already named right are left alone).
 * Past orders keep the name they were ordered with. A name already taken is skipped and reported in the log.
 */
async function addShaftToJtNames(c: import("mongodb").Collection<ProductModel>) {
  const jt = await c.find({ size: { $not: /BT$/i } }).toArray();
  const taken = new Set(jt.map((m) => m.code));
  const actor = { id: "system", email: "system", name: "Model names (shaft added)", role: "super_admin" } as unknown as Actor;
  for (const m of jt) {
    if (m.specs.shaft.length !== 1 || m.named || isSimple(m.size)) continue;
    // Only models still named the old way (no shaft); a name typed when saving is never changed
    if (m.code !== modelCode(m.size, m.plate, m.variant, null, null)) continue;
    const code = codeOfModel(m);
    if (code === m.code) continue;
    if (taken.has(code)) {
      console.warn(`[models] can't rename ${m.code} to ${code}: that name is already used`);
      continue;
    }
    const r = await c.updateOne({ _id: m._id, code: m.code }, { $set: { code, updatedAt: new Date() } });
    if (!r.modifiedCount) continue;
    taken.delete(m.code);
    taken.add(code);
    await logChange(actor, { action: "model.update", entity: "model", entityId: code, changes: { model: { from: m.code, to: code } } });
  }
}
const clean = (specs: ModelInput["specs"]) => Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, [...new Set(specs[k])]])) as ProductModel["specs"];
/** What makes two models the same: Size, Plate, Variant, Glass, size in MM, every specification and the Tapa options. */
const sameAs = (a: Pick<ProductModel, "size" | "plate" | "variant" | "glass" | "millSize" | "specs" | "tapa">, b: typeof a) => {
  const set = (x?: string[]) => [...new Set(x ?? [])].sort().join("|");
  return a.size === b.size && (a.plate || "") === (b.plate || "") && (a.variant || "") === (b.variant || "") && (a.glass || "") === (b.glass || "") && (a.millSize || "") === (b.millSize || "") && set(a.tapa) === set(b.tapa) && MODEL_SPEC_KEYS.every((k) => set(a.specs[k]) === set(b.specs[k]));
};
/** The saved fields of a model from the input (name aside). */
const fieldsOf = (input: ModelInput) => {
  const simple = isSimple(input.size);
  return {
    size: input.size,
    plate: simple ? "" : input.plate,
    variant: simple ? "" : input.variant,
    glass: !simple && isBT(input.size) ? input.glass || null : null,
    millSize: simple ? input.millSize || null : null,
    tapa: simple ? [] : [...new Set(input.tapa)],
    specs: clean(input.specs),
    note: input.note ?? null,
  };
};
/** Refuse a model that is exactly the same as another one (by its contents, whatever its name). */
async function refuseSame(c: import("mongodb").Collection<ProductModel>, m: ReturnType<typeof fieldsOf>, except?: import("mongodb").ObjectId) {
  const twin = (await c.find({ size: m.size }).toArray()).find((x) => (!except || !x._id!.equals(except)) && sameAs(x, m));
  if (twin) throw new ApiError(409, `This is the same as model ${twin.code}: pick it under "Select existing model", or change something.`);
}

/** All models, by size, then plate (numerically), then variant. */
export async function listModels() {
  const all = await (await col()).find({}).toArray();
  const mm = (p: string) => parseFloat(p) || 0;
  return all.sort((a, b) => a.size.localeCompare(b.size) || mm(a.plate) - mm(b.plate) || a.variant.localeCompare(b.variant));
}

export async function getModel(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Model");
  const m = await (await col()).findOne({ _id: new ObjectId(id) });
  if (!m) throw notFound("Model");
  return m;
}

/** Save a model. From the order form (source "order") or the Models page ("manual"). */
export async function createModel(input: ModelInput, actor: Actor, source: "order" | "manual" = "manual") {
  const made = codeOfModel(input);
  const code = (input.name || made).toUpperCase();
  const now = new Date();
  const c = await col();
  const f = fieldsOf(input);
  await refuseSame(c, f);
  const doc: ProductModel = { code, ...f, ...(code !== made ? { named: true } : {}), source, createdBy: actor.email, createdAt: now, updatedAt: now };
  try {
    const res = await c.insertOne(doc);
    doc._id = res.insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `The name ${code} is already used by another model. Type another name, e.g. ${code} (2).`, [{ field: "name", message: "Name already used" }]);
    throw e;
  }
  await logChange(actor, { action: "model.create", entity: "model", entityId: code, changes: { model: { from: null, to: code } } });
  return doc;
}

export async function updateModel(id: string, input: ModelInput, actor: Actor) {
  if (!ADMINS.has(actor.role)) throw new ApiError(403, "Only Admin or the CEO can change product models");
  const before = await getModel(id);
  const made = codeOfModel(input);
  const code = (input.name || made).toUpperCase();
  const c = await col();
  const f = fieldsOf(input);
  await refuseSame(c, f, before._id);
  const set = { code, ...f, named: code !== made, updatedAt: new Date() };
  try {
    await c.updateOne({ _id: before._id }, { $set: set });
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `The name ${code} is already used by another model. Type another name.`, [{ field: "name", message: "Name already used" }]);
    throw e;
  }
  await logChange(actor, { action: "model.update", entity: "model", entityId: code, changes: { model: { from: before.code, to: code } } });
  return { ...before, ...set };
}

/** Removing a model doesn't change past orders: they keep the model code and every spec they were ordered with. */
export async function deleteModel(id: string, actor: Actor) {
  if (!ADMINS.has(actor.role)) throw new ApiError(403, "Only Admin or the CEO can delete product models");
  const m = await getModel(id);
  await (await col()).deleteOne({ _id: m._id });
  await logChange(actor, { action: "model.delete", entity: "model", entityId: m.code, changes: { model: { from: m.code, to: null } } });
  return { deleted: true };
}

/** Add the product sheet's models that aren't saved yet (never overwrites a saved model). */
export async function importSheetModels(actor: Actor) {
  if (!ADMINS.has(actor.role)) throw new ApiError(403, "Only Admin or the CEO can import product models");
  const c = await col();
  const have = new Set((await c.find({}, { projection: { code: 1 } }).toArray()).map((m) => m.code));
  const now = new Date();
  const add = SHEET_MODELS.filter((s) => !have.has(codeOfModel(s))).map(
    (s): ProductModel => ({ code: codeOfModel(s), size: s.size, plate: s.plate, variant: s.variant, glass: s.glass ?? null, specs: s.specs, note: s.note ?? null, source: "sheet", createdBy: actor.email, createdAt: now, updatedAt: now }),
  );
  if (add.length) await c.insertMany(add);
  if (add.length) await logChange(actor, { action: "model.import", entity: "model", entityId: "product sheet", changes: { "models added": { from: null, to: add.length } } });
  return { added: add.length, skipped: SHEET_MODELS.length - add.length };
}

/**
 * An order item made from a model must match it: same Size, Plate, Variant, and each spec one of the model's values.
 * Returns the model's code (stored on the item), or throws a field error.
 */
export async function checkAgainstModel(i: number, item: Record<string, unknown>, modelId: string) {
  const m = await getModel(modelId).catch(() => null);
  if (!m) throw new ApiError(400, `Product ${i + 1}: the chosen model no longer exists. Choose another or fill it in yourself.`, [{ field: `items.${i}.modelId`, message: "Model not found" }]);
  const wrong: { field: string; message: string }[] = [];
  if (item.size !== m.size) wrong.push({ field: `items.${i}.size`, message: `Model ${m.code} is size ${m.size}` });
  // 3 Leg Mill / Fix Stone / Runner Stone: the size and its MM size (when the model fixes one)
  if (isSimple(m.size)) {
    if (m.millSize && item.millSize !== m.millSize) wrong.push({ field: `items.${i}.millSize`, message: `Model ${m.code} is ${m.millSize}` });
    if (wrong.length) throw new ApiError(400, `Product ${i + 1} doesn't match model ${m.code}`, wrong);
    return m.code;
  }
  if (m.plate && item.plate !== m.plate) wrong.push({ field: `items.${i}.plate`, message: `Model ${m.code} has plate ${m.plate}` });
  if ((item.glass || "") !== (m.glass || "")) wrong.push({ field: `items.${i}.glass`, message: `Model ${m.code} has glass ${m.glass || "none"}` });
  if ((item.variant ?? "") !== m.variant) wrong.push({ field: `items.${i}.variant`, message: `Model ${m.code} is variant ${m.variant || "none"}` });
  // BT (chakki) models: Size, Plate and Glass come from the model; every other specification is chosen in the
  // order from the full option lists (checked by the order's own rules).
  if (isBT(m.size)) {
    if (wrong.length) throw new ApiError(400, `Product ${i + 1} doesn't match model ${m.code}`, wrong);
    return m.code;
  }
  // Frame / Jugaad: no belt is given
  if (isOpenVariant(m.variant) && item.belt !== NA) wrong.push({ field: `items.${i}.belt`, message: `No belt is given with ${m.code}` });
  // Belt and pulley (JT models) come from the model but the customer may change them (any listed value is accepted).
  for (const k of MODEL_SPEC_KEYS)
    if (!editableInOrder(k, m.size) && !(k === "pulley" && pulleyPerOrder(m.size)) && !m.specs[k].includes(String(item[k]))) wrong.push({ field: `items.${i}.${k}`, message: `For ${m.code}: ${m.specs[k].join(" or ")}` });
  if (wrong.length) throw new ApiError(400, `Product ${i + 1} doesn't match model ${m.code}`, wrong);
  return m.code;
}

/** Plain JSON for the browser (and the public order form). */
export const modelView = (m: ProductModel) => ({ id: String(m._id), code: m.code, size: m.size, plate: m.plate, variant: m.variant, glass: m.glass ?? null, specs: m.specs, tapa: m.tapa ?? [], millSize: m.millSize ?? null, named: !!m.named, note: m.note ?? null, source: m.source });
export type ModelView = ReturnType<typeof modelView>;
