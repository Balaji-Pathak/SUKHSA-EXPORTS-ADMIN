/**
 * The order form, defined once and used by the form, the server validation and every display.
 * Source: the Google Form "Order Form" (its 5 product sections were identical copies; here a product
 * can be added any number of times instead).
 *   Order:   ADDRESS, Email Address (the form collected the email automatically)
 *   Product: SIZE, QUANTITY, PLATE, ANGLE(PAYA), COLOR, KHUTA, PULLEY, STONE, BELT, SHAFT, HANDI, HOPER,
 *            BRAND (+ "Other"), NOTE, EXPECTED DELIVERY DATE
 * Spelling differences between the copied sections are evened out ("16 BT" -> "16BT", "90--6 MM" -> "90-6 MM").
 * To add or change a choice, edit the list here; nothing else needs to change.
 */

export type ChoiceKey = "size" | "plate" | "angle" | "color" | "khuta" | "pulley" | "stone" | "belt" | "shaft" | "handi" | "hoper" | "brand";

export interface ChoiceField {
  key: ChoiceKey;
  label: string;
  options: string[];
  /** Brand only: "Other" lets the vendor type a brand that isn't listed. */
  allowOther?: boolean;
}

const BELTS = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50];

/** Product choice fields, in the form's order (Quantity is asked right after Size). */
export const CHOICE_FIELDS: ChoiceField[] = [
  { key: "size", label: "Size", options: ["10JT", "12JT", "14JT", "16JT", "18JT", "16BT", "18BT", "20BT", "24BT", "27BT", "30BT", "8VT", "10VT", "12VT", "14VT", "16VT", "18VT", "20VT", "14RT", "16RT", "18RT", "20RT", "24RT", "3 LEG MILL", "FIX STONE", "RUNNER STONE"] },
  { key: "plate", label: "Plate", options: ["3 MM", "4 MM", "5 MM", "6 MM", "7 MM", "8 MM", "10 MM", "12 MM", "14 MM", "16 MM"] },
  { key: "angle", label: "Angle (Paya)", options: ["70-3 MM", "80-3 MM", "55-2 MM", "55-14 G", "60-4 MM", "50-4 MM", "50-5 MM", "75-5 MM", "75-6 MM", "90-6 MM", "N/A"] },
  { key: "color", label: "Color", options: ["DARK BLUE", "LIGHT BLUE", "ANTIQ SILVER", "GREY", "IVORY", "GREY DUAL", "WHITE/YELLOW", "BLUE /ORANGE", "LIGHT GREY", "BROWN"] },
  { key: "khuta", label: "Khuta", options: ["GOL", "SQUARE", "HEX", "N/A"] },
  {
    key: "pulley",
    label: "Pulley",
    options: ['8" 2-1 L', '8" 2-1 H', '9" L', '9" H', '10" 2-1 H', '10" 2-1 L', '10" 2 B', '10" 2 C', '12" 2 B', '12" 2 C', '12" 3 C', '14" 3 C', '10" PATTA PULLEY', '12" PATTA PULLEY', '14" PATTA PULLEY'],
  },
  { key: "stone", label: "Stone", options: ["RED", "BLACK", "NONE"] },
  { key: "belt", label: "Belt", options: [...BELTS.map((n) => `B${n} TIGER`), ...BELTS.map((n) => `B${n} FENNER`), "N/A"] },
  { key: "shaft", label: "Shaft", options: ["30MM", "35MM", "40MM", "45 MM", "60 MM"] },
  { key: "handi", label: "Handi", options: ["LIGHT", "HEAVY", "40MM HANDI", "45MM", "60MM"] },
  { key: "hoper", label: "Hoper", options: ["NORMAL", "ANGLE", "WELDING"] },
  { key: "brand", label: "Brand", options: ["SARVOTTAM", "SUKHSA", "KUCHAMAN"], allowOther: true },
];

/**
 * Product models (see the product sheet): a model is identified by Size + Plate + Variant, and
 *   JT models also by their shaft (one fixed shaft per model), e.g. "14JT 3MM E - 30MM";
 *   BT models also by Glass, e.g. "16BT 8MM GLASS 45MM".
 * Variant codes from the sheet: E = Economic, L = Light, H = Heavy, R = Regular.
 */
/**
 * Frame and Jugaad (14JT, 16JT): "open" models. Only Size and Variant are fixed: Plate, Shaft and every other
 * specification are chosen in each order, and no belt is given (Belt is N/A). Named e.g. "14JT FRAME 42 INCH".
 */
export const OPEN_VARIANTS: { code: string; label: string }[] = [
  { code: "F42", label: "Frame 42 inch" },
  { code: "F48", label: "Frame 48 inch" },
  { code: "J55", label: "Jugaad 55 inch" },
  { code: "J65", label: "Jugaad 65 inch" },
];
export const isOpenVariant = (v?: string | null) => !!v && OPEN_VARIANTS.some((o) => o.code === v);

/**
 * Product types that aren't chakkis (same level as JT / BT in Size): no Plate, Variant, Glass or specifications.
 * Only an optional size in MM, then Quantity, Color, Brand, date and note as usual.
 */
export const SIMPLE_SIZES = ["3 LEG MILL", "FIX STONE", "RUNNER STONE"];
export const isSimple = (size?: string | null) => !!size && SIMPLE_SIZES.includes(size.trim().toUpperCase());
export const MILL_SIZES = ["500 MM", "600 MM", "700 MM", "800 MM", "900 MM"];

/** Tapa (side cover): optional on chakki products and models, and a spare part. Thickness: Light 0.3, Regular 0.4, Heavy 0.5 MM. */
export const TAPA_OPTIONS = ["Light Color 0.3MM", "Light without color 0.3MM", "Regular Color 0.4MM", "Regular without color 0.4MM", "Heavy Color 0.5MM", "Heavy without color 0.5MM", "SS with Chamak", "SS original"];
/** Tapa names saved before the thickness was added (still accepted on old orders, not offered). */
export const OLD_TAPA = ["Light Color", "Light without color", "Heavy Color", "Heavy without color"];
const BASE_TAPA = [...TAPA_OPTIONS];
export const tapaOk = (v: string) => v === "" || TAPA_OPTIONS.includes(v) || OLD_TAPA.includes(v);

export const VARIANTS: { code: string; label: string }[] = [
  { code: "E", label: "E · Economic" },
  { code: "L", label: "L · Light" },
  { code: "H", label: "H · Heavy" },
  { code: "R", label: "R · Regular" },
  ...OPEN_VARIANTS,
];
export const VARIANT_CODES = VARIANTS.map((v) => v.code);
export const variantLabel = (code?: string | null) => (code ? (VARIANTS.find((v) => v.code === code)?.label ?? code) : "");

/** What a model fixes. Quantity, Color and Brand are never part of a model: chosen for every order item. */
export const MODEL_SPEC_KEYS = ["angle", "khuta", "pulley", "stone", "belt", "shaft", "handi", "hoper"] as const;
export type ModelSpecKey = (typeof MODEL_SPEC_KEYS)[number];
export const fieldOf = (k: ChoiceKey) => CHOICE_FIELDS.find((f) => f.key === k)!;
/** Specs a model saves as exactly one value. */
export const SINGLE_VALUE_SPECS: ModelSpecKey[] = ["belt"];
/** Specs prefilled from the model but still changeable in each order (any listed value). */
export const EDITABLE_MODEL_SPECS: ModelSpecKey[] = ["belt"];
/** JT models (14JT, 16JT, 18JT): the model's pulley is filled in, but any pulley can be chosen in the order (by staff or the vendor). */
export const pulleyAnyInOrder = (size?: string | null) => !!size?.trim() && !isBT(size);
/** One value per model: Belt always; Shaft for JT models (it is part of the model's name), except Frame / Jugaad. */
export const singleValueSpec = (k: ModelSpecKey, size?: string | null, variant?: string | null) =>
  SINGLE_VALUE_SPECS.includes(k) || (k === "shaft" && !!size && !isBT(size) && !isOpenVariant(variant));
/** Prefilled from the model but changeable in each order to any listed value. */
export const editableInOrder = (k: ModelSpecKey, size?: string | null) => EDITABLE_MODEL_SPECS.includes(k) || (k === "pulley" && pulleyAnyInOrder(size));

/**
 * The model's name (the sheet's MODEL NO., plus the shaft for JT models):
 *   "14JT" + "3 MM" + "E" + shaft "30MM"  -> "14JT 3MM E - 30MM"
 *   "16BT" + "8 MM" + glass "45MM"        -> "16BT 8MM GLASS 45MM"  (BT: no shaft in the name)
 */
export const modelCode = (size: string, plate: string, variant?: string | null, glass?: string | null, shaft?: string | null, millSize?: string | null) => {
  // 3 Leg Mill, Fix Stone, Runner Stone: the type and its size in MM ("FIX STONE 600 MM")
  if (isSimple(size)) return [size.trim(), millSize?.trim()].filter(Boolean).join(" ").toUpperCase();
  // Frame / Jugaad: no plate or shaft in the name ("14JT FRAME 42 INCH")
  if (isOpenVariant(variant)) return `${size.trim()} ${OPEN_VARIANTS.find((o) => o.code === variant)!.label}`.toUpperCase();
  const name = [size.trim(), plate.replace(/\s+/g, ""), variant?.trim(), glass ? `GLASS ${glass.replace(/\s+/g, "")}` : ""].filter(Boolean).join(" ");
  return (shaft && !isBT(size) ? `${name} - ${shaft.replace(/\s+/g, "")}` : name).toUpperCase();
};
/** A model's name from its parts (JT: its one shaft). */
export const codeOfModel = (m: { size: string; plate: string; variant?: string | null; glass?: string | null; specs?: { shaft?: string[] } | null; shaft?: string | null; millSize?: string | null }) =>
  modelCode(m.size, m.plate, m.variant, isBT(m.size) ? m.glass : null, isBT(m.size) ? null : (m.shaft ?? (m.specs?.shaft?.length === 1 ? m.specs.shaft[0] : null)), m.millSize);

/** "Not applicable": Angle, Khuta and Belt on BT (chakki) products. Offered only for BT sizes. */
export const NA = "N/A";
export const NA_FIELDS: ChoiceKey[] = ["angle", "khuta", "belt"];
/** BT sizes (16BT, 18BT, 20BT, 24BT, …): Glass applies and Angle / Khuta / Belt may be N/A. */
export const isBT = (size?: string | null) => !!size && /BT$/i.test(size.trim());
/** Glass: BT products only, a fixed part of the product (not a per-order choice like Brand or Color). */
export const GLASS_OPTIONS = ["45MM", "60MM"];
/** BT pulleys (product sheet): Patta for every BT size; V-belt pulleys only for 16BT and 18BT. */
export const BT_PATTA_PULLEYS = ['10" PATTA PULLEY', '12" PATTA PULLEY', '14" PATTA PULLEY'];
export const BT_VBELT_PULLEYS = ['10" 2 B', '10" 2 C', '12" 2 B', '12" 3 C'];
export const btPulleys = (size?: string | null) => (["16BT", "18BT"].includes((size ?? "").trim().toUpperCase()) ? [...BT_PATTA_PULLEYS, ...BT_VBELT_PULLEYS] : BT_PATTA_PULLEYS);

/**
 * A field's options for a size: N/A only for BT. Pulley: the full list for every size (same as a fresh product).
 * Frame / Jugaad (with `variant`): Belt is only N/A (no belt is given).
 */
export const optionsFor = (k: ChoiceKey, size?: string | null, variant?: string | null) =>
  k === "belt" && isOpenVariant(variant) ? [NA] : NA_FIELDS.includes(k) && !isBT(size) ? fieldOf(k).options.filter((o) => o !== NA) : fieldOf(k).options;
/** N/A is allowed: Angle, Khuta and Belt on BT; Belt on Frame / Jugaad. */
export const naAllowed = (k: ChoiceKey, size?: string | null, variant?: string | null) => isBT(size) || (k === "belt" && isOpenVariant(variant));
/** A Frame / Jugaad model's specifications: every option (Belt: N/A only). */
export const openSpecs = (size: string) =>
  Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, k === "belt" ? [NA] : optionsFor(k, size).filter((o) => o !== NA)])) as Record<ModelSpecKey, string[]>;
/** BT models don't save a pulley: it is picked in each order from the size's pulleys. */
export const pulleyPerOrder = (size?: string | null) => isBT(size);

/**
 * Spares: loose parts the customer wants along with a product (not fitted on it), e.g. 2 extra pulleys.
 * Each spare is one part + one of that part's options + the machine size it is for (any size, e.g. a 16JT pulley in a
 * 14JT order; blank when it doesn't matter) + a quantity. "Other" is anything else, typed in.
 */
export interface Spare {
  /** A SPARE_PARTS key, or "other" */
  part: string;
  value: string;
  /** Machine size it is for (a Size option, e.g. "16JT"), or "" / missing when it doesn't matter */
  size?: string;
  qty: number;
  /** Stone orders (Sarvottam, part "stone"): the inventory product (or "<jaam>+<runner>" pair), and the same Brand, Color and Packing as an order line */
  productId?: string | null;
  brand?: string;
  color?: string;
  packing?: string;
}
export const SPARE_OTHER = "other";
/** A stone order's replacement (Sarvottam): value is the stone product's name, productId the product (or "<jaam>+<runner>" pair) */
export const SPARE_STONE = "stone";
/** "30 BT Jaam, Red · Sarvottam · Blue · Loose" */
const stoneSpareLabel = (s: Spare) => [s.value, s.brand, s.color, s.packing].filter(Boolean).join(" · ");
const realOptions = (k: ChoiceKey) => fieldOf(k).options.filter((o) => o !== NA && o !== "NONE");
export const SPARE_PARTS: { key: string; label: string; options: string[] }[] = [
  ...(["plate", "angle", "khuta", "pulley", "stone", "belt", "shaft", "handi", "hoper"] as ChoiceKey[]).map((k) => ({ key: k, label: fieldOf(k).label, options: realOptions(k) })),
  { key: "glass", label: "Glass", options: GLASS_OPTIONS },
  { key: "tapa", label: "Tapa", options: TAPA_OPTIONS },
];
/** Spare parts that come with the app (parts added in Product Master come after them). */
const BASE_SPARE_KEYS = SPARE_PARTS.map((p) => p.key);
export const isBuiltInSparePart = (name: string) => SPARE_PARTS.some((p) => BASE_SPARE_KEYS.includes(p.key) && (p.key.toUpperCase() === name.trim().toUpperCase() || p.label.toUpperCase() === name.trim().toUpperCase()));
/** A spare line's option: a listed one, an old Tapa name, or nothing for a part that has no options. */
export const spareOptionOk = (s: { part: string; value: string }) => {
  if (s.part === SPARE_OTHER) return s.value.trim() !== "";
  const p = SPARE_PARTS.find((x) => x.key === s.part);
  if (!p) return false;
  if (!p.options.length) return s.value === "";
  return p.options.includes(s.value) || (s.part === "tapa" && OLD_TAPA.includes(s.value));
};
export const SPARE_SIZES = () => fieldOf("size").options;
export const spareLabel = (s: Spare): string =>
  s.part === SPARE_STONE ? stoneSpareLabel(s) : `${s.part === SPARE_OTHER ? s.value : [SPARE_PARTS.find((p) => p.key === s.part)?.label ?? s.part, s.value].filter(Boolean).join(" ")}${s.size ? ` (${s.size})` : ""}`;
/** "Pulley 10" 2 B × 2, Shaft 40MM × 1" */
export const sparesText = (list?: Spare[] | null) => (list ?? []).map((s) => `${spareLabel(s)} × ${s.qty}`).join(", ");
export const MAX_SPARES = 30;

/**
 * Replacements: parts sent to replace faulty ones the customer has (same fields as a spare), with an optional reason
 * and an optional photo of the faulty part (an id in order_photos).
 */
export interface Replacement extends Spare {
  reason?: string;
  photoId?: string | null;
}
export const MAX_REPLACEMENTS = 30;
export const REASON_MAX = 300;
/** "Shaft 1" (14JT) × 1 (bent shaft) [photo]" */
export const replacementsText = (list?: Replacement[] | null) =>
  (list ?? []).map((r) => `${spareLabel(r)} × ${r.qty}${r.reason ? ` (${r.reason})` : ""}${r.photoId ? " [photo]" : ""}`).join(", ");

export const QTY_MAX = 100000;
/** Plenty for one order (the Google Form stopped at 5). */
export const MAX_PRODUCTS = 50;

/** One product as entered on the form. */
export type ProductInput = Record<ChoiceKey, string> & {
  /** E / L / H / R, or "" when not given */
  variant?: string;
  /** BT products only: 40MM / 60MM */
  glass?: string | null;
  /** Optional Tapa (chakki products) */
  tapa?: string | null;
  /** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM */
  millSize?: string | null;
  /** The saved model this product was made from, if any */
  modelCode?: string | null;
  /** Changes to the chosen model, in the customer's words (e.g. "B46 FENNER instead of B41 TIGER") */
  specialRequirements?: string | null;
  quantity: number;
  /** "YYYY-MM-DD" */
  expectedDelivery: string;
  note: string;
  /** Loose parts wanted with this product */
  spares?: Spare[];
  /** Parts sent to replace faulty ones */
  replacements?: Replacement[];
  /** Stone orders (Sarvottam): the product's name, its type and the packing */
  productName?: string | null;
  pairProductId?: string | null;
  stoneType?: string | null;
  packing?: string | null;
};

/** "2026-12-06" -> "06/12/2026" (how the team reads dates). */
export const ddmmyyyy = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);

/**
 * The order as one block of text, in the same layout as the "DESCRIPTION" column of the response sheet's
 * summary tab (so it can be copied into WhatsApp or the sheet).
 */
export function orderDescription(o: { address: string; email?: string | null; items: ProductInput[] }) {
  const lines = ["★ 【 ORDER DETAILS 】 ★", `Name & Address: ${o.address}`, ...(o.email ? [`Email: ${o.email}`] : [])];
  o.items.forEach((p, i) => {
    if (p.productName) {
      // Stone order line (Sarvottam)
      lines.push(
        "",
        "",
        `★ 【 PRODUCT ${i + 1} 】 ★`,
        `Product: ${p.productName}`,
        `Type: ${p.stoneType ?? ""}`,
        `Size: ${p.size}`,
        `Variant: ${p.variant ?? ""}`,
        `Brand: ${p.brand}`,
        `Color: ${p.color}`,
        `Packing: ${p.packing ?? ""}`,
        p.pairProductId ? `Qty: ${p.quantity} pairs (${p.quantity} Jaam + ${p.quantity} Runner)` : `Qty: ${p.quantity}`,
        `Delivery Date: ${ddmmyyyy(p.expectedDelivery)}`,
        ...(p.spares?.length ? [`Spares: ${sparesText(p.spares)}`] : []),
        ...(p.replacements?.length ? [`Replacements: ${replacementsText(p.replacements)}`] : []),
        `Special note: ${p.note || "No note"}`,
      );
      return;
    }
    lines.push(
      "",
      "",
      `★ 【 PRODUCT ${i + 1} 】 ★`,
      ...(p.modelCode ? [`Model: ${p.modelCode}`] : []),
      `Size: ${p.size}${p.variant ? ` (${p.variant})` : ""}`,
    );
    if (isSimple(p.size)) {
      lines.push(
        ...(p.millSize ? [`Size in MM: ${p.millSize}`] : []),
        `Qty: ${p.quantity}`,
        `Brand: ${p.brand}`,
        `Color: ${p.color}`,
        `Delivery Date: ${ddmmyyyy(p.expectedDelivery)}`,
        ...(p.specialRequirements ? [`Special requirements: ${p.specialRequirements}`] : []),
        ...(p.spares?.length ? [`Spares: ${sparesText(p.spares)}`] : []),
        ...(p.replacements?.length ? [`Replacements: ${replacementsText(p.replacements)}`] : []),
        `Note: ${p.note || "No note"}`,
      );
      return;
    }
    lines.push(
      ...(p.glass ? [`Glass: ${p.glass}`] : []),
      `Qty: ${p.quantity}`,
      `Brand: ${p.brand}`,
      `Plate: ${p.plate}`,
      `Angle(Paya): ${p.angle}`,
      `Color: ${p.color}`,
      `Khuta: ${p.khuta}`,
      `Pulley: ${p.pulley}`,
      `Belt: ${p.belt}`,
      `Handi: ${p.handi}`,
      `Hoper: ${p.hoper}`,
      `Shaft: ${p.shaft}`,
      `Stone: ${p.stone}`,
      ...(p.tapa ? [`Tapa: ${p.tapa}`] : []),
      `Delivery Date: ${ddmmyyyy(p.expectedDelivery)}`,
      ...(p.specialRequirements ? [`Special requirements: ${p.specialRequirements}`] : []),
      ...(p.spares?.length ? [`Spares: ${sparesText(p.spares)}`] : []),
      ...(p.replacements?.length ? [`Replacements: ${replacementsText(p.replacements)}`] : []),
      `Note: ${p.note || "No note"}`,
    );
  });
  return lines.join("\n");
}

/** Overdue / due today / due soon (within 7 days) / upcoming, from the expected delivery date. */
export const DUE_SOON_DAYS = 7;
export type DueState = "delivered" | "overdue" | "due_today" | "due_soon" | "upcoming";
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
export function dueState(expected: string, today: string, delivered = false): DueState {
  if (delivered) return "delivered";
  if (expected < today) return "overdue";
  if (expected === today) return "due_today";
  return daysBetween(today, expected) <= DUE_SOON_DAYS ? "due_soon" : "upcoming";
}

/**
 * Product Master: choices added on the Product Master page (saved in the database) on top of the lists above, e.g. a
 * new plate, shaft, pulley or brand. They are merged into the same arrays (changed in place, so every list that
 * points at them sees the new values): the order form, product models, spares, Daily Production colours and the
 * server's checks. Built-in choices always stay. Call it again with the full saved list whenever it may have changed.
 */
/** "sparePart": a new spare part (its name); "spareOption": an option of Tapa or of an added spare part (`part`). */
export type OptionField = ChoiceKey | "variant" | "sparePart" | "spareOption";
export interface ExtraOption {
  field: OptionField;
  /** The choice as shown (for a variant: its short code, e.g. "M") */
  value: string;
  /** Variants only: the name, e.g. "Medium" */
  label?: string | null;
  /** spareOption only: the spare part's key ("tapa" or an added part's name) */
  part?: string | null;
}
/** Spare parts whose options can be added in Product Master: Tapa and the parts added there. */
export const sparePartTakesOptions = (key: string) => key === "tapa" || !BASE_SPARE_KEYS.includes(key);
const BASE_OPTIONS = Object.fromEntries(CHOICE_FIELDS.map((f) => [f.key, [...f.options]])) as Record<ChoiceKey, string[]>;
const BASE_VARIANTS = VARIANTS.map((v) => ({ ...v }));
/** A choice that comes with the app (can't be removed). */
export const isBuiltInOption = (field: OptionField, value: string, part?: string | null) =>
  field === "variant"
    ? BASE_VARIANTS.some((v) => v.code.toUpperCase() === value.toUpperCase())
    : field === "sparePart"
      ? isBuiltInSparePart(value)
      : field === "spareOption"
        ? part === "tapa" && BASE_TAPA.some((o) => o.toUpperCase() === value.toUpperCase())
        : BASE_OPTIONS[field].some((o) => o.toUpperCase() === value.toUpperCase());
/** "Not a real choice" values stay at the end of their list (N/A, NONE). */
const LAST = new Set([NA, "NONE"]);
export function applyExtraOptions(extra: ExtraOption[] | null | undefined) {
  const list = extra ?? [];
  for (const f of CHOICE_FIELDS) {
    const base = BASE_OPTIONS[f.key];
    const added = list.filter((x) => x.field === f.key && !base.includes(x.value)).map((x) => x.value);
    const next = [...base.filter((o) => !LAST.has(o)), ...new Set(added), ...base.filter((o) => LAST.has(o))];
    f.options.splice(0, f.options.length, ...next);
  }
  const variants = [...BASE_VARIANTS, ...list.filter((x) => x.field === "variant" && !BASE_VARIANTS.some((v) => v.code === x.value)).map((x) => ({ code: x.value, label: x.label ? `${x.value} · ${x.label}` : x.value }))];
  VARIANTS.splice(0, VARIANTS.length, ...variants);
  VARIANT_CODES.splice(0, VARIANT_CODES.length, ...variants.map((v) => v.code));
  for (const s of SPARE_PARTS) if (CHOICE_FIELDS.some((f) => f.key === s.key)) s.options.splice(0, s.options.length, ...realOptions(s.key as ChoiceKey));
  // Spare parts: Tapa's added options, then the parts added in Product Master (each with its own options)
  const optionsOf = (part: string) => [...new Set(list.filter((x) => x.field === "spareOption" && x.part === part).map((x) => x.value))];
  TAPA_OPTIONS.splice(0, TAPA_OPTIONS.length, ...BASE_TAPA, ...optionsOf("tapa").filter((o) => !BASE_TAPA.includes(o)));
  const base = SPARE_PARTS.filter((p) => BASE_SPARE_KEYS.includes(p.key));
  const added = [...new Set(list.filter((x) => x.field === "sparePart").map((x) => x.value))].filter((v) => !isBuiltInSparePart(v)).map((v) => ({ key: v, label: v, options: optionsOf(v) }));
  SPARE_PARTS.splice(0, SPARE_PARTS.length, ...base, ...added);
}
