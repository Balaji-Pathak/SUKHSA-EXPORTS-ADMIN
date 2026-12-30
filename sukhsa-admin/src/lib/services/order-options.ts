import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type OrderOption } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { CHOICE_FIELDS, MODEL_SPEC_KEYS, SPARE_OTHER, SPARE_PARTS, SPARE_STONE, applyExtraOptions, fieldOf, isBuiltInOption, sparePartTakesOptions, type ExtraOption, type OptionField } from "@/lib/orders/fields";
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
/** Spare parts (Spares and Replacements on orders): new parts, and options for Tapa and the added parts. */
export const SPARE_FIELDS: { field: OptionField; label: string; hint: string }[] = [
  { field: "sparePart", label: "Spare parts", hint: "A new part for Spares and Replacements, e.g. Faba. Add its options below if it has any." },
  { field: "spareOption", label: "Spare part options", hint: "" },
];
const FIELDS = [...OPTION_FIELDS, ...SPARE_FIELDS].map((f) => f.field) as [OptionField, ...OptionField[]];
const fieldName = (field: string, part?: string | null) =>
  field === "spareOption" ? `${SPARE_PARTS.find((p) => p.key === part)?.label ?? part} option` : field === "sparePart" ? "Spare part" : (OPTION_FIELDS.find((f) => f.field === field)?.label ?? field);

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

export const optionView = (o: OrderOption) => ({ id: String(o._id), field: o.field as OptionField, value: o.value, label: o.label ?? null, part: o.part ?? null, createdBy: o.createdBy, createdAt: o.createdAt.toISOString() });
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
      const list = (await (await col()).find({}, { projection: { field: 1, value: 1, label: 1, part: 1 } }).toArray()).map((o) => ({ field: o.field as OptionField, value: o.value, label: o.label ?? null, part: o.part ?? null }));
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
    /** spareOption only: which part */
    part: z.string().trim().max(40).nullable().optional(),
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
  await loadOrderOptions();
  const spare = input.field === "sparePart" || input.field === "spareOption";
  const part = input.field === "spareOption" ? SPARE_PARTS.find((p) => p.key === input.part) : undefined;
  if (input.field === "spareOption" && (!part || !sparePartTakesOptions(part.key))) throw new ApiError(400, "Choose Tapa or a spare part added here", [{ field: "part", message: "Choose the part" }]);
  const name = fieldName(input.field, part?.key);
  const same = (o: string) => o.toUpperCase() === value.toUpperCase();
  const existing =
    input.field === "variant"
      ? null
      : input.field === "sparePart"
        ? (SPARE_PARTS.find((p) => same(p.key) || same(p.label))?.label ?? ([SPARE_OTHER, SPARE_STONE].some(same) ? value : undefined))
        : input.field === "spareOption"
          ? part!.options.find(same)
          : fieldOf(input.field).options.find(same);
  if (existing || isBuiltInOption(input.field, value, part?.key)) throw new ApiError(409, `${name} "${existing ?? value}" is already in the list`, [{ field: "value", message: "Already in the list" }]);
  const doc: OrderOption = {
    field: input.field,
    value,
    key: part ? `${part.key.toUpperCase()}|${value.toUpperCase()}` : value.toUpperCase(),
    label: input.field === "variant" ? input.label || null : null,
    ...(spare ? { part: part?.key ?? null } : {}),
    createdBy: actor.email,
    createdAt: new Date(),
  };
  try {
    const r = await (await col()).insertOne(doc);
    doc._id = r.insertedId;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `${name} "${value}" is already in the list`, [{ field: "value", message: "Already in the list" }]);
    throw e;
  }
  cache = null;
  await logChange(actor, { action: "option.add", entity: "option", entityId: `${input.field}:${part ? `${part.key}:` : ""}${value}`, changes: { [name]: { from: null, to: doc.label ? `${value} · ${doc.label}` : value } } });
  return optionView(doc);
}

/** Remove an added choice. Not while a product model uses it (orders already placed keep their saved text). */
export async function removeOrderOption(id: string, actor: Actor) {
  if (!ObjectId.isValid(id)) throw notFound("Choice");
  const c = await col();
  const o = await c.findOne({ _id: new ObjectId(id) });
  if (!o) throw notFound("Choice");
  const name = fieldName(o.field, o.part);
  // A spare part with options: remove its options first
  if (o.field === "sparePart" && (await c.countDocuments({ field: "spareOption", part: o.value }))) throw new ApiError(409, `Spare part "${o.value}" still has options. Remove its options first.`);
  const models = (await getDb()).collection(COLLECTIONS.productModels);
  const where =
    o.field === "size" || o.field === "plate" || o.field === "variant"
      ? { [o.field]: o.value }
      : (MODEL_SPEC_KEYS as readonly string[]).includes(o.field)
        ? { [`specs.${o.field}`]: o.value }
        : o.field === "spareOption" && o.part === "tapa"
          ? { tapa: o.value }
          : null;
  if (where) {
    const used = await models.find(where, { projection: { code: 1 } }).limit(3).toArray();
    if (used.length) throw new ApiError(409, `${name} "${o.value}" is used by model ${used.map((m) => m.code).join(", ")}${used.length === 3 ? "…" : ""}. Change or delete those models first.`);
  }
  await c.deleteOne({ _id: o._id });
  cache = null;
  await logChange(actor, { action: "option.remove", entity: "option", entityId: `${o.field}:${o.part ? `${o.part}:` : ""}${o.value}`, changes: { [name]: { from: o.label ? `${o.value} · ${o.label}` : o.value, to: null } } });
}
