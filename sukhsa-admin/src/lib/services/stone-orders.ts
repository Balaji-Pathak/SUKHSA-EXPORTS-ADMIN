import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type OrderItem, type Product, type ProductCategory } from "@/lib/schema";
import { ApiError } from "@/lib/api/errors";
import { DATE_RE } from "@/lib/dates";
import { MAX_PRODUCTS, MAX_REPLACEMENTS, MAX_SPARES, QTY_MAX, REASON_MAX, SPARE_STONE, type Replacement, type Spare } from "@/lib/orders/fields";
import { NOT_STONE_CATEGORIES, pairId, pairName, pairOptions, pairWeight, stoneParts, stoneSizeLabel, type StoneLists, type StoneOption } from "@/lib/orders/stone";
import { getConfig } from "./settings";

/**
 * Stone orders (Sarvottam): the products that can be ordered and the checks on an order line.
 * See orders/stone.ts for what an order line holds.
 */

/**
 * Active stone products (every category except Semi-Finished and Raw Material), by type, size and variant,
 * with the Jaam + Runner pairs (Red, Black) where a size has both stones.
 */
/** Brand, Color and Packing choices for the order forms (Settings page). */
export async function stoneLists(): Promise<StoneLists> {
  const { lists } = await getConfig();
  return { brands: lists.stoneBrands, colors: lists.stoneColors, packing: lists.stonePacking };
}

export async function stoneCatalog(): Promise<StoneOption[]> {
  const db = await getDb();
  const [cats, products] = await Promise.all([
    db.collection<ProductCategory>(COLLECTIONS.productCategories).find({ active: true }).sort({ createdAt: 1 }).toArray(),
    db.collection<Product>(COLLECTIONS.products).find({ active: true }, { projection: { name: 1, categoryId: 1, weight: 1 } }).toArray(),
  ]);
  const stoneCats = cats.filter((c) => !NOT_STONE_CATEGORIES.includes(c.name.trim().toLowerCase()));
  const order = new Map(stoneCats.map((c, i) => [String(c._id), i]));
  const name = new Map(stoneCats.map((c) => [String(c._id), c.name]));
  const singles: StoneOption[] = products
    .filter((p) => order.has(String(p.categoryId)))
    .map((p) => ({ id: String(p._id), name: p.name, type: name.get(String(p.categoryId))!, ...stoneParts(p.name), weight: p.weight && p.weight > 0 ? p.weight : null }));
  return [...singles, ...pairOptions(singles)].sort(
      (a, b) =>
        order.get(idOfType(stoneCats, a.type))! - order.get(idOfType(stoneCats, b.type))! ||
        (Number(a.size) || 9999) - (Number(b.size) || 9999) ||
        a.variant.localeCompare(b.variant),
    );
}
const idOfType = (cats: ProductCategory[], type: string) => String(cats.find((c) => c.name === type)!._id);

/** Color / Packing: checked against the Settings page lists in stoneItems (a saved order keeps what it had). */
const choice = (label: string) => z.string({ message: `Choose ${label.toLowerCase()}` }).trim().min(1, `Choose ${label.toLowerCase()}`).max(60, `${label} is too long`);

/** A spare or replacement stone: which stone, its brand, color and packing (as on an order line), and how many. */
const stonePartShape = {
  productId: z.string({ message: "Choose the stone" }).trim().min(1, "Choose the stone").max(60),
  brand: z.string({ message: "Choose the brand" }).trim().min(1, "Choose the brand").max(80, "Brand is too long"),
  color: choice("Color"),
  packing: choice("Packing"),
  qty: z.coerce.number({ message: "Enter the quantity" }).int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(QTY_MAX, `Quantity can be at most ${QTY_MAX}`),
};

/** One order line as sent by the form. The product's name, type, size and variant are read from the inventory, never taken from the form. */
export const stoneProductInput = z.object({
  productId: z.string({ message: "Choose the product" }).trim().min(1, "Choose the product").max(60),
  quantity: z.coerce
    .number({ message: "Enter the quantity" })
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(QTY_MAX, `Quantity can be at most ${QTY_MAX}`),
  /** Listed brand, or any brand typed under "Other" */
  brand: z.string({ message: "Choose the brand" }).trim().min(1, "Choose the brand").max(80, "Brand is too long"),
  color: choice("Color"),
  packing: choice("Packing"),
  expectedDelivery: z.string().regex(DATE_RE, "Choose the expected delivery date"),
  note: z.string().trim().max(500, "Special note is too long").default(""),
  /** Loose stones wanted with this line: the same choices as an order line (stone, brand, color, packing) and a quantity */
  spares: z.array(z.object(stonePartShape)).max(MAX_SPARES, `At most ${MAX_SPARES} spares per product`).default([]),
  /** Stones sent to replace faulty ones (staff only): the same as a spare, plus an optional reason and photo */
  replacements: z
    .array(
      z.object({
        ...stonePartShape,
        reason: z.string().trim().max(REASON_MAX, `Reason can be at most ${REASON_MAX} characters`).default(""),
        photoId: z.string().regex(/^[0-9a-f]{24}$/, "The photo is missing. Please add it again.").nullable().default(null),
      }),
    )
    .max(MAX_REPLACEMENTS, `At most ${MAX_REPLACEMENTS} replacements per product`)
    .default([]),
});

export const stoneOrderInput = z.object({
  address: z.string({ message: "Enter the name and address" }).trim().min(2, "Enter the name and address").max(300, "Name & Address is too long"),
  email: z.string().trim().toLowerCase().max(120).refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address").default(""),
  items: z.array(stoneProductInput).min(1, "Add at least one product").max(MAX_PRODUCTS, `At most ${MAX_PRODUCTS} products in one order`),
});
export type StoneOrderInput = z.infer<typeof stoneOrderInput>;

/**
 * Order lines ready to save: each product must be an active stone product, or (editing) the same product the line
 * already had, even if it has since been switched off. Name, type, size and variant are copied from the product.
 */
export async function stoneItems(items: StoneOrderInput["items"], before: (OrderItem | null)[] = []) {
  const catalog = new Map((await stoneCatalog()).map((s) => [s.id, s]));
  const { lists } = await getConfig();
  // Color / Packing: from the Settings lists, or (editing) one this line already had, even if it has since been taken off a list
  const listed = (i: number, field: string, label: string, list: string[], v: string) => {
    const b = before[i];
    const had = b && [b.color, b.packing, ...[...(b.spares ?? []), ...(b.replacements ?? [])].flatMap((x) => [x.color, x.packing])].includes(v);
    if (!list.includes(v) && !had) throw new ApiError(400, `Product ${i + 1}: choose one of the listed ${label.toLowerCase()} options`, [{ field, message: `Choose one of the listed ${label.toLowerCase()} options` }]);
  };
  items.forEach((p, i) => {
    listed(i, `items.${i}.color`, "Color", lists.stoneColors, p.color);
    listed(i, `items.${i}.packing`, "Packing", lists.stonePacking, p.packing);
    for (const [kind, rows] of [["spares", p.spares ?? []], ["replacements", p.replacements ?? []]] as const)
      rows.forEach((r, j) => {
        listed(i, `items.${i}.${kind}.${j}.color`, "Color", lists.stoneColors, r.color);
        listed(i, `items.${i}.${kind}.${j}.packing`, "Packing", lists.stonePacking, r.packing);
      });
  });
  const savedId = (b: OrderItem | null | undefined) => (b?.productId ? (b.pairProductId ? pairId(b.productId, b.pairProductId) : b.productId) : null);
  const missing = items.filter((p, i) => !catalog.has(p.productId) && savedId(before[i]) === p.productId).map((p) => p.productId);
  // Stones kept from the saved order but no longer offered (switched off): read them as they are now.
  if (missing.length) {
    const db = await getDb();
    const ids = missing.flatMap((id) => id.split("+")).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    const kept = new Map((await db.collection<Product>(COLLECTIONS.products).find({ _id: { $in: ids } }, { projection: { name: 1, categoryName: 1, weight: 1 } }).toArray()).map((p) => [String(p._id), p]));
    for (const id of missing) {
      const [a, b] = id.split("+").map((x) => kept.get(x!));
      if (!a || (id.includes("+") && !b)) continue;
      const one: StoneOption = { id: String(a._id), name: a.name, type: a.categoryName, ...stoneParts(a.name), weight: a.weight && a.weight > 0 ? a.weight : null };
      catalog.set(id, b ? { ...one, id, name: pairName(a.name), variant: one.variant.replace(/^Jaam/, "Jaam + Runner Stone"), pair: [String(a._id), String(b._id)], weight: pairWeight(a.weight, b.weight) } : one);
    }
  }
  return items.map((p, i) => {
    const s = catalog.get(p.productId);
    if (!s) throw new ApiError(400, `Product ${i + 1}: choose a stone from the list`, [{ field: `items.${i}.productId`, message: "Choose a stone from the list" }]);
    // Spare and replacement stones: from the list, or (editing) one this line already had, even if it has since been switched off
    const stoneOf = (kind: "spare" | "replacement", productId: string, j: number) => {
      const stone = catalog.get(productId);
      const kept = [...(before[i]?.spares ?? []), ...(before[i]?.replacements ?? [])].find((x) => x.productId === productId);
      if (!stone && !kept) throw new ApiError(400, `Product ${i + 1}: ${kind} ${j + 1}: choose a stone from the list`, [{ field: `items.${i}.${kind === "spare" ? "spares" : "replacements"}.${j}.productId`, message: "Choose a stone from the list" }]);
      return stone?.name ?? kept!.value;
    };
    const part = (r: { productId: string; brand: string; color: string; packing: string; qty: number }, name: string): Spare => ({ part: SPARE_STONE, value: name, size: "", qty: r.qty, productId: r.productId, brand: r.brand, color: r.color, packing: r.packing });
    const spares = (p.spares ?? []).map((r, j) => part(r, stoneOf("spare", r.productId, j)));
    const replacements: Replacement[] = (p.replacements ?? []).map((r, j) => ({ ...part(r, stoneOf("replacement", r.productId, j)), reason: r.reason, photoId: r.photoId ?? null }));
    return {
      productId: s.pair ? s.pair[0] : s.id,
      pairProductId: s.pair ? s.pair[1] : null,
      productName: s.name,
      stoneType: s.type,
      size: stoneSizeLabel(s),
      variant: s.variant,
      quantity: p.quantity,
      brand: p.brand,
      color: p.color,
      packing: p.packing,
      // The weight saved with the line stays (editing the same stone); a new or changed stone takes the product's weight now.
      weightEach: savedId(before[i]) === p.productId && before[i]?.weightEach != null ? before[i]!.weightEach! : (s.weight ?? null),
      expectedDelivery: p.expectedDelivery,
      note: p.note ?? "",
      // (machine fields of the Sukhsa order form: not used for stones)
      plate: "",
      angle: "",
      khuta: "",
      pulley: "",
      belt: "",
      handi: "",
      hoper: "",
      shaft: "",
      stone: "",
      glass: null,
      modelCode: null,
      specialRequirements: null,
      spares,
      replacements,
    } satisfies Omit<OrderItem, "id" | "delivered" | "deliveredAt" | "deliveredBy">;
  });
}

/**
 * Lines saved before weights were kept: fill in weightEach from the products' weights now (a pair: Jaam + Runner),
 * for showing only (nothing is saved). Lines that have a weightEach (even null) keep it.
 */
export async function fillStoneWeights<T extends { items: OrderItem[] }>(orders: T[]): Promise<T[]> {
  const old = orders.flatMap((o) => o.items).filter((i) => i.productId && i.weightEach === undefined);
  if (!old.length) return orders;
  const ids = [...new Set(old.flatMap((i) => [i.productId!, i.pairProductId].filter(Boolean) as string[]))].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const db = await getDb();
  const w = new Map((await db.collection<Product>(COLLECTIONS.products).find({ _id: { $in: ids } }, { projection: { weight: 1 } }).toArray()).map((p) => [String(p._id), p.weight && p.weight > 0 ? p.weight : null]));
  for (const i of old) i.weightEach = i.pairProductId ? pairWeight(w.get(i.productId!), w.get(i.pairProductId)) : (w.get(i.productId!) ?? null);
  return orders;
}
