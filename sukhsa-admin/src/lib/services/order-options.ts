import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type OrderOption } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { CHOICE_FIELDS, MODEL_SPEC_KEYS, applyExtraOptions, fieldOf, isBuiltInOption, type ExtraOption, type OptionField } from "@/lib/orders/fields";
import { logChange } from "./audit";

/**
 * Product Master: choices added to the order form's lists (a new plate, shaft, pulley, brand, variant, …).
 * They are saved here and merged into the built-in lists (applyExtraOptions), on the server before every check and
 * in the browser through the pages that show the forms. Built-in choices can't be removed.
 */

export const OPTION_FIELDS: { field: OptionField; label: string; hint: string }[] = [
  { field: "size", label: "Size", hint: "Number + JT, BT, VT or RT, e.g. 20JT. BT sizes get Glass; JT, VT and RT get the JT parts." },
  { field: "variant", label: "Variant", hint: "A short code and a name, e.g. M · Medium." },
  ...CHOICE_FIELDS.filter((f) => f.key !== "size").map((f) => ({ field: f.key as OptionField, label: f.label, hint: f.key === "brand" ? "Customers can also type any brand." : "" })),
];
const FIELDS = OPTION_FIELDS.map((f) => f.field) as [OptionField, ...OptionField[]];

let ready: Promise<unknown> | null = null;
async function col() {
  const c = (await getDb()).collection<OrderOption>(COLLECTIONS.orderOptions);
  ready ??= Promise.all((INDEXES[COLLECTIONS.orderOptions] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[options] index setup failed:", e);
  });
  await ready;
  return c;
}

export const optionView = (o: OrderOption) => ({ id: String(o._id), field: o.field as OptionField, value: o.value, label: o.label ?? null, createdBy: o.createdBy, createdAt: o.createdAt.toISOString() });
export type OptionView = ReturnType<typeof optionView>;

export async function listOrderOptions() {
  return (await (await col()).find({}).sort({ field: 1, createdAt: 1 }).toArray()).map(optionView);
}

// Read at most every 20 seconds per server, so a choice added on one server shows up on the others quickly.
let cache: { at: number; list: ExtraOption[] } | null = null;
/** Merge the saved choices into the lists (before checking an order or a model, or showing a form). Returns them. */
export async function loadOrderOptions(): Promise<ExtraOption[]> {
  if (!cache || Date.now() - cache.at > 20_000) {
    try {
      const list = (await (await col()).find({}, { projection: { field: 1, value: 1, label: 1 } }).toArray()).map((o) => ({ field: o.field as OptionField, value: o.value, label: o.label ?? null }));
      cache = { at: Date.now(), list };
    } catch (e) {
      console.error("[options] could not read Product Master:", e);
      cache ??= { at: 0, list: [] };
    }
  }
  applyExtraOptions(cache.list);
  return cache.list;
}

const tidy = (v: string) => v.trim().replace(/\s+/g, " ");
export const optionInput = z
  .object({
    field: z.enum(FIELDS, { message: "Choose what the choice is for" }),
    value: z.string().transform(tidy).pipe(z.string().min(1, "Enter the choice").max(40, "At most 40 characters")),
    label: z.string().transform(tidy).pipe(z.string().max(40, "At most 40 characters")).nullable().optional(),
  })
  .superRefine((o, ctx) => {
    if (o.field === "size" && !/^\d{1,3}(JT|BT|VT|RT)$/i.test(o.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "A size is a number then JT, BT, VT or RT, e.g. 20JT" });
    if (o.field === "variant") {
      if (!/^[A-Z0-9]{1,4}$/i.test(o.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "A variant code is 1 to 4 letters or numbers, e.g. M" });
      if (!o.label) ctx.addIssue({ code: "custom", path: ["label"], message: "Enter the variant's name, e.g. Medium" });
    }
  });

export async function addOrderOption(input: z.infer<typeof optionInput>, actor: Actor) {
  // Sizes and variant codes are written in capitals like the built-in ones
  const value = input.field === "size" || input.field === "variant" ? input.value.toUpperCase().replace(/\s+/g, "") : input.value;
  const name = OPTION_FIELDS.find((f) => f.field === input.field)!.label;
  await loadOrderOptions();
  const existing = input.field === "variant" ? null : fieldOf(input.field).options.find((o) => o.toUpperCase() === value.toUpperCase());
  if (existing || isBuiltInOption(input.field, value)) throw new ApiError(409, `${name} "${existing ?? value}" is already in the list`, [{ field: "value", message: "Already in the list" }]);
  const doc: OrderOption = { field: input.field, value, key: value.toUpperCase(), label: input.field === "variant" ? input.label || null : null, createdBy: actor.email, createdAt: new Date() };
  try {
    const r = await (await col()).insertOne(doc);
    doc._id = r.insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `${name} "${value}" is already in the list`, [{ field: "value", message: "Already in the list" }]);
    throw e;
  }
  cache = null;
  await logChange(actor, { action: "option.add", entity: "option", entityId: `${input.field}:${value}`, changes: { [name]: { from: null, to: doc.label ? `${value} · ${doc.label}` : value } } });
  return optionView(doc);
}

/** Remove an added choice. Not while a product model uses it (orders already placed keep their saved text). */
export async function removeOrderOption(id: string, actor: Actor) {
  if (!ObjectId.isValid(id)) throw notFound("Choice");
  const c = await col();
  const o = await c.findOne({ _id: new ObjectId(id) });
  if (!o) throw notFound("Choice");
  const name = OPTION_FIELDS.find((f) => f.field === o.field)?.label ?? o.field;
  const models = (await getDb()).collection(COLLECTIONS.productModels);
  const where =
    o.field === "size" || o.field === "plate" || o.field === "variant"
      ? { [o.field]: o.value }
      : (MODEL_SPEC_KEYS as readonly string[]).includes(o.field)
        ? { [`specs.${o.field}`]: o.value }
        : null;
  if (where) {
    const used = await models.find(where, { projection: { code: 1 } }).limit(3).toArray();
    if (used.length) throw new ApiError(409, `${name} "${o.value}" is used by model ${used.map((m) => m.code).join(", ")}${used.length === 3 ? "…" : ""}. Change or delete those models first.`);
  }
  await c.deleteOne({ _id: o._id });
  cache = null;
  await logChange(actor, { action: "option.remove", entity: "option", entityId: `${o.field}:${o.value}`, changes: { [name]: { from: o.label ? `${o.value} · ${o.label}` : o.value, to: null } } });
}
