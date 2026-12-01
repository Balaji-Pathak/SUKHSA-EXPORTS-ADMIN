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
  { key: "size", label: "Size", options: ["14JT", "16JT", "18JT", "16BT", "18BT", "20BT", "24BT", "30BT"] },
  { key: "plate", label: "Plate", options: ["3 MM", "4 MM", "6 MM", "7 MM", "8 MM", "10 MM", "12 MM", "16 MM"] },
  { key: "angle", label: "Angle (Paya)", options: ["70-3 MM", "80-3 MM", "55-2 MM", "60-4 MM", "50-4 MM", "50-5 MM", "75-5 MM", "75-6 MM", "90-6 MM"] },
  { key: "color", label: "Color", options: ["DARK BLUE", "LIGHT BLUE", "ANTIQ SILVER", "GREY", "IVORY", "GREY DUAL", "WHITE/YELLOW", "BLUE /ORANGE", "LIGHT GREY"] },
  { key: "khuta", label: "Khuta", options: ["GOL", "SQUARE", "HEX"] },
  {
    key: "pulley",
    label: "Pulley",
    options: ['8" 2-1 L', '8" 2-1 H', '10" 2-1 H', '10" 2-1 L', '10" 2 B', '10" 2 C', '12" 2 B', '12" 2 C', '12" 3 C', '14" 3 C', '10" PATTA PULLEY', '12" PATTA PULLEY', '14" PATTA PULLEY'],
  },
  { key: "stone", label: "Stone", options: ["RED", "BLACK", "NONE"] },
  { key: "belt", label: "Belt", options: [...BELTS.map((n) => `B${n} TIGER`), ...BELTS.map((n) => `B${n} FENNER`)] },
  { key: "shaft", label: "Shaft", options: ["30MM", "35MM", "40MM", "45 MM", "60 MM"] },
  { key: "handi", label: "Handi", options: ["LIGHT", "HEAVY"] },
  { key: "hoper", label: "Hoper", options: ["NORMAL", "ANGLE", "WELDING"] },
  { key: "brand", label: "Brand", options: ["SARVOTTAM", "SUKHSA", "KUCHAMAN"], allowOther: true },
];

export const QTY_MAX = 100000;
/** Plenty for one order (the Google Form stopped at 5). */
export const MAX_PRODUCTS = 50;

/** One product as entered on the form. */
export type ProductInput = Record<ChoiceKey, string> & {
  quantity: number;
  /** "YYYY-MM-DD" */
  expectedDelivery: string;
  note: string;
};

/** "2026-12-06" -> "06/12/2026" (how the team reads dates). */
export const ddmmyyyy = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d);

/**
 * The order as one block of text, in the same layout as the "DESCRIPTION" column of the response sheet's
 * summary tab (so it can be copied into WhatsApp or the sheet).
 */
export function orderDescription(o: { vendorName?: string; address: string; email: string; items: ProductInput[] }) {
  const lines = ["★ 【 ORDER DETAILS 】 ★", ...(o.vendorName ? [`Vendor: ${o.vendorName}`] : []), `Address: ${o.address}`, `Email: ${o.email}`];
  o.items.forEach((p, i) => {
    lines.push(
      "",
      "",
      `★ 【 PRODUCT ${i + 1} 】 ★`,
      `Size: ${p.size}`,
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
      `Delivery Date: ${ddmmyyyy(p.expectedDelivery)}`,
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
