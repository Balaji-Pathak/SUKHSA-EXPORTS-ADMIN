import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Order, type OrderItem, type OrderPerson, type User } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { CHOICE_FIELDS, GLASS_OPTIONS, MAX_PRODUCTS, MAX_REPLACEMENTS, MAX_SPARES, MILL_SIZES, MODEL_SPEC_KEYS, NA, REASON_MAX, NA_FIELDS, QTY_MAX, SPARE_OTHER, SPARE_PARTS, VARIANT_CODES, isBT, isOpenVariant, isSimple, naAllowed, replacementsText, spareOptionOk, sparesText, tapaOk, type ChoiceKey } from "@/lib/orders/fields";
import { logChange } from "./audit";
import { checkPhotos, dropUnusedPhotos, photoIdsOf } from "./order-photos";
import { checkAgainstModel } from "./product-models";
import { notifyRoles, notifyUser } from "./notifications";
import { APPROVER_ROLES, ROLE_LABEL, preparedLabel } from "@/lib/orders/approval";

/** The staff member as saved on an order (name, or their email when they have no name). */
const personOf = (a: Actor): OrderPerson => ({ id: a.id, name: a.name?.trim() || a.email, email: a.email, role: a.role });
import { itemSent, productName } from "@/lib/orders/order-stats";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { fillStoneWeights, stoneItems, stoneOrderInput, type StoneOrderInput } from "./stone-orders";

/**
 * Orders from the vendor order form. One document per order; products are an array of items.
 * Staff (CEO, Admin, Supervisor) see all orders and the delivery summary, and mark products delivered.
 * Admin / CEO can delete an order. Guards have no access.
 */

/**
 * Fixed choices accept only the listed values; Brand also accepts a typed "Other". Each is required (checked below),
 * except the chakki fields of 3 Leg Mill / Fix Stone / Runner Stone, which have none ("").
 */
const choiceShape = Object.fromEntries(
  CHOICE_FIELDS.map((f) => {
    const base = z.string().trim().max(80, `${f.label} is too long`).default("");
    return [f.key, f.allowOther ? base : base.refine((v) => v === "" || f.options.includes(v), `Choose one of the listed ${f.label.toLowerCase()} options`)];
  }),
) as unknown as Record<ChoiceKey, z.ZodString>;
/** The chakki-only fields (not on 3 Leg Mill / Fix Stone / Runner Stone). */
const CHAKKI_FIELDS: ChoiceKey[] = ["plate", ...MODEL_SPEC_KEYS];

/** One spare line: a listed part and option (or "Other", typed), the machine size it is for, and a quantity. */
const spareShape = {
  part: z.string().refine((v) => v === SPARE_OTHER || SPARE_PARTS.some((p) => p.key === v), "Choose a listed part"),
  /** "" only for a part that has no options */
  value: z.string().trim().max(80, "Spare is too long"),
  size: z.string().trim().refine((v) => v === "" || CHOICE_FIELDS.find((f) => f.key === "size")!.options.includes(v), "Choose a listed size").default(""),
  qty: z.coerce.number({ message: "Enter the spare quantity" }).int("Spare quantity must be a whole number").min(1, "Spare quantity must be at least 1").max(QTY_MAX, `Spare quantity can be at most ${QTY_MAX}`),
};
const listedOption = spareOptionOk;

export const productInput = z.object({
  ...choiceShape,
  /** E / L / H / R, or "" */
  variant: z.string().trim().refine((v) => v === "" || VARIANT_CODES.includes(v), "Choose a listed variant").default(""),
  /** Set when the product was picked from a saved model */
  modelId: z.string().max(40).nullable().optional(),
  /** Only for a chosen model: changes to it in the customer's words */
  specialRequirements: z.string().trim().max(500, "Special requirements are too long").nullable().optional(),
  quantity: z.coerce
    .number({ message: "Enter the quantity" })
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(QTY_MAX, `Quantity can be at most ${QTY_MAX}`),
  expectedDelivery: z.string().regex(DATE_RE, "Choose the expected delivery date"),
  note: z.string().trim().max(500, "Note is too long").default(""),
  /** Loose parts wanted with this product: a listed part and option (or "Other", typed) and a quantity */
  spares: z
    .array(
      z.object(spareShape).refine(listedOption, { message: "Choose one of the listed options", path: ["value"] }),
    )
    .max(MAX_SPARES, `At most ${MAX_SPARES} spares per product`)
    .default([]),
  /** Parts sent to replace faulty ones: the same as a spare, plus an optional reason and photo (staff only) */
  replacements: z
    .array(
      z
        .object({
          ...spareShape,
          reason: z.string().trim().max(REASON_MAX, `Reason can be at most ${REASON_MAX} characters`).default(""),
          photoId: z.string().regex(/^[0-9a-f]{24}$/, "The photo is missing. Please add it again.").nullable().default(null),
        })
        .refine(listedOption, { message: "Choose one of the listed options", path: ["value"] }),
    )
    .max(MAX_REPLACEMENTS, `At most ${MAX_REPLACEMENTS} replacements per product`)
    .default([]),
  /** BT sizes only */
  glass: z.string().trim().nullable().optional(),
  /** Optional Tapa (chakki products) */
  tapa: z.string().trim().nullable().default("").transform((v) => v ?? "").refine(tapaOk, "Choose one of the listed Tapa options"),
  /** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM */
  millSize: z.string().trim().nullable().default("").transform((v) => v ?? "").refine((v) => v === "" || MILL_SIZES.includes(v), "Choose a listed size in MM"),
}).superRefine((p, ctx) => {
  for (const f of CHOICE_FIELDS) if (!p[f.key] && !(isSimple(p.size) && CHAKKI_FIELDS.includes(f.key))) ctx.addIssue({ code: "custom", path: [f.key], message: `Choose ${f.label.toLowerCase()}` });
  if (isSimple(p.size)) {
    // 3 Leg Mill / Fix Stone / Runner Stone: no plate, variant, glass, specifications or Tapa
    for (const k of CHAKKI_FIELDS) if (p[k]) ctx.addIssue({ code: "custom", path: [k], message: `${p.size} has no ${k}` });
    if (p.variant) ctx.addIssue({ code: "custom", path: ["variant"], message: `${p.size} has no variant` });
    if (p.glass) ctx.addIssue({ code: "custom", path: ["glass"], message: `${p.size} has no glass` });
    if (p.tapa) ctx.addIssue({ code: "custom", path: ["tapa"], message: `${p.size} has no Tapa` });
    return;
  }
  if (p.millSize) ctx.addIssue({ code: "custom", path: ["millSize"], message: "Size in MM is only for 3 Leg Mill, Fix Stone and Runner Stone" });
  // BT products need Glass (40MM / 60MM); others have none. "N/A" (Angle, Khuta, Belt) is only for BT.
  if (isBT(p.size) && !GLASS_OPTIONS.includes(p.glass ?? "")) ctx.addIssue({ code: "custom", path: ["glass"], message: `Choose glass (${GLASS_OPTIONS.join(" or ")})` });
  if (!isBT(p.size) && p.glass) ctx.addIssue({ code: "custom", path: ["glass"], message: "Glass is only for BT sizes" });
  for (const k of NA_FIELDS) if (!naAllowed(k, p.size, p.variant) && p[k] === NA) ctx.addIssue({ code: "custom", path: [k], message: "N/A is only for BT sizes" });
  // Frame / Jugaad: no belt is given
  if (!isBT(p.size) && isOpenVariant(p.variant) && p.belt !== NA) ctx.addIssue({ code: "custom", path: ["belt"], message: "No belt is given with Frame / Jugaad" });
});

/** Sukhsa's machine order (models, specs, spares). */
export const machineOrderInput = z.object({
  address: z.string({ message: "Enter the name and address" }).trim().min(2, "Enter the name and address").max(300, "Name & Address is too long"),
  /** Optional; checked only when given */
  email: z.string().trim().toLowerCase().max(120).refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address").default(""),
  items: z.array(productInput).min(1, "Add at least one product").max(MAX_PRODUCTS, `At most ${MAX_PRODUCTS} products in one order`),
});
type MachineOrderInput = z.infer<typeof machineOrderInput>;
/** A machine order (Sukhsa) or a stone order (Sarvottam), whichever this deployment takes (COMPANY.stoneOrders). */
export type OrderInput = MachineOrderInput | StoneOrderInput;
export const orderInput = (STONE_ORDERS ? stoneOrderInput : machineOrderInput) as unknown as z.ZodType<OrderInput>;

type BuiltItem = Omit<OrderItem, "id" | "sent" | "delivered" | "deliveredAt" | "deliveredBy">;
/**
 * The order's products ready to save (without id and delivery status). Stones: read from the inventory.
 * Machines: products picked from a saved model must match it (and keep its code).
 */
async function buildItems(input: OrderInput, before: (OrderItem | null)[]): Promise<BuiltItem[]> {
  await checkPhotos(input.items.flatMap((p) => (p.replacements ?? []).map((r) => r.photoId ?? "").filter(Boolean)));
  if (STONE_ORDERS) return stoneItems((input as StoneOrderInput).items, before);
  const m = input as MachineOrderInput;
  const codes = await Promise.all(m.items.map((p, i) => (p.modelId ? checkAgainstModel(i, p, p.modelId) : Promise.resolve(null))));
  return m.items.map(({ modelId: _m, specialRequirements, ...p }, i) => ({
    ...p,
    modelCode: codes[i],
    // Special requirements belong to a chosen model; a product made from scratch is already exactly as wanted.
    specialRequirements: codes[i] ? specialRequirements || null : null,
    glass: isBT(p.size) ? p.glass || null : null,
    tapa: p.tapa || null,
    millSize: p.millSize || null,
    note: p.note ?? "",
  }));
}

let ready: Promise<unknown> | null = null;
async function col() {
  const c = (await getDb()).collection<Order>(COLLECTIONS.orders);
  ready ??= Promise.all((INDEXES[COLLECTIONS.orders] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[orders] index setup failed:", e);
  });
  await ready;
  return c;
}

/** "ORD-0001", "ORD-0002", … from a counter (never reused, even if an order is deleted). */
async function nextOrderNo() {
  const db = await getDb();
  const r = await db
    .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
    .findOneAndUpdate({ _id: "order_counter" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `ORD-${String(r?.seq ?? 1).padStart(4, "0")}`;
}

export const nextDelivery = (items: OrderItem[]) => items.filter((i) => !i.delivered).map((i) => i.expectedDelivery).sort()[0] ?? null;

/** Hash of the sender's IP (with the app secret), only to limit spam on the public link. */
export const hashIp = (ip: string) => createHash("sha256").update(`${process.env.AUTH_SECRET ?? ""}:${ip}`).digest("hex").slice(0, 32);

/**
 * Save an order. `by` is the staff member (panel) or null (public link).
 * New orders: expected delivery dates can't be in the past.
 */
export async function createOrder(input: OrderInput, by: Actor | null, ipHash: string | null = null) {
  const today = todayIST();
  input.items.forEach((p, i) => {
    if (p.expectedDelivery < today)
      throw new ApiError(400, `Product ${i + 1}: the expected delivery date can't be in the past`, [{ field: `items.${i}.expectedDelivery`, message: "Can't be in the past" }]);
  });
  const c = await col();
  if (ipHash) {
    const recent = await c.countDocuments({ ipHash, createdAt: { $gt: new Date(Date.now() - 10 * 60_000) } });
    if (recent >= 5) throw new ApiError(429, "Too many orders from this connection. Please wait a few minutes and try again.");
  }
  // Replacements (with their photos) are entered by staff only, never on the public link.
  if (!by) for (const p of input.items) p.replacements = [];
  const now = new Date();
  const items: OrderItem[] = (await buildItems(input, [])).map((p) => ({ id: randomBytes(4).toString("hex"), ...p, delivered: false, deliveredAt: null }));
  // Admin / CEO orders are approved by whoever entered them; Supervisor and vendor-link orders wait for approval.
  const me = by ? personOf(by) : null;
  const selfApproved = !!by && APPROVER_ROLES.includes(by.role);
  const doc: Order = {
    orderNo: await nextOrderNo(),
    address: input.address,
    email: input.email,
    items,
    nextDelivery: nextDelivery(items),
    source: by ? "panel" : "form",
    submittedBy: by?.email ?? null,
    preparedBy: me,
    approval: selfApproved ? { status: "approved", by: me, at: now } : { status: "pending", by: null, at: null },
    ipHash,
    createdAt: now,
    updatedAt: now,
  };
  const res = await c.insertOne(doc);
  doc._id = res.insertedId;
  // Public link: the log shows the vendor's email with the role "vendor".
  const actor = by ?? ({ id: "public:order-form", email: input.email || "vendor (no email)", role: "vendor" } as unknown as Actor);
  await logChange(actor, {
    action: "order.create",
    entity: "order",
    entityId: doc.orderNo,
    changes: { address: { from: null, to: doc.address }, products: { from: null, to: items.length }, "total qty": { from: null, to: items.reduce((s, i) => s + i.quantity, 0) } },
  });
  const qty = items.reduce((s, i) => s + i.quantity, 0);
  const body = `${items.length} product${items.length === 1 ? "" : "s"} · ${qty} pcs · first delivery ${doc.nextDelivery}${doc.email ? ` · ${doc.email}` : ""}`;
  const link = `/orders/${doc.orderNo}`;
  // Waiting for approval: Admins and the CEO get "approve this" instead of "new order" (never guards or supervisors).
  if (!selfApproved)
    await notifyRoles(["super_admin", "admin"], { kind: "order.approval", title: `Order ${doc.orderNo} is waiting for your approval`, body: `Prepared by ${preparedLabel(doc)} · ${doc.address} · ${body}`, link }, by);
  await notifyRoles(selfApproved ? ["super_admin", "admin", "supervisor"] : ["supervisor"], { kind: "order.new", title: `New order ${doc.orderNo} · ${doc.address}`, body, link }, by);
  return doc;
}

function oid(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Order");
  return new ObjectId(id);
}

/** Saved only if nobody changed the order since it was read (a dispatch or another edit). */
const CHANGED = "This order was changed by someone else just now. Reload and try again.";

/**
 * Mark one product delivered (or not delivered again). Partly sent: this closes its due (the rest won't be sent), and
 * undoing it opens the due again. A product that was sent in full is undone from its dispatch, so the stock comes back too.
 */
export async function setDelivered(orderId: string, itemId: string, delivered: boolean, actor: Actor) {
  const c = await col();
  const o = await c.findOne({ _id: oid(orderId) });
  if (!o) throw notFound("Order");
  const item = o.items.find((i) => i.id === itemId);
  if (!item) throw notFound("Product");
  if (item.delivered === delivered) return o;
  const sent = itemSent(item);
  if (!delivered && sent >= item.quantity) throw new ApiError(409, "This product was sent in full. Undo its dispatch on this page instead.");
  const items = o.items.map((i) => (i.id === itemId ? { ...i, delivered, deliveredAt: delivered ? new Date() : null, deliveredBy: delivered ? actor.email : null } : i));
  const r = await c.updateOne({ _id: o._id, updatedAt: o.updatedAt }, { $set: { items, nextDelivery: nextDelivery(items), updatedAt: new Date() } });
  if (!r.matchedCount) throw new ApiError(409, CHANGED);
  const n = o.items.indexOf(item) + 1;
  await logChange(actor, {
    action: delivered ? (sent ? "order.due_closed" : "order.delivered") : "order.undelivered",
    entity: "order",
    entityId: o.orderNo,
    changes: { [`product ${n} (${item.productName ?? item.size}, ${item.quantity} pcs)`]: sent ? { from: delivered ? `${item.quantity - sent} due` : "closed", to: delivered ? "closed" : `${item.quantity - sent} due` } : { from: delivered ? "pending" : "delivered", to: delivered ? "delivered" : "pending" } },
  });
  return { ...o, items };
}

/**
 * Mark every product of the order delivered in one go ("Mark fully delivered"). Products partly sent get their due
 * closed (the rest won't be sent), the same as their own Close due button. Each one can still be undone on its own.
 */
export async function setOrderDelivered(orderId: string, actor: Actor) {
  const c = await col();
  const o = await c.findOne({ _id: oid(orderId) });
  if (!o) throw notFound("Order");
  const open = o.items.filter((i) => !i.delivered);
  if (!open.length) return o;
  const now = new Date();
  const items = o.items.map((i) => (i.delivered ? i : { ...i, delivered: true, deliveredAt: now, deliveredBy: actor.email }));
  const r = await c.updateOne({ _id: o._id, updatedAt: o.updatedAt }, { $set: { items, nextDelivery: null, updatedAt: now } });
  if (!r.matchedCount) throw new ApiError(409, CHANGED);
  await logChange(actor, {
    action: "order.delivered_all",
    entity: "order",
    entityId: o.orderNo,
    changes: Object.fromEntries(
      open.map((i) => {
        const sent = itemSent(i);
        return [`product ${o.items.indexOf(i) + 1} (${i.productName ?? i.size}, ${i.quantity} pcs)`, sent ? { from: `${i.quantity - sent} due`, to: "closed" } : { from: "pending", to: "delivered" }];
      }),
    ),
  });
  return { ...o, items, nextDelivery: null };
}

/** Product ids sent back by the edit form (null for a product added while editing). Read next to orderInput. */
export const orderItemIds = z.object({ items: z.array(z.object({ id: z.string().max(20).nullable().optional() }).loose()) });

/** What the activity log shows for a product's fields. */
const ITEM_FIELDS = ["size", "millSize", "variant", "glass", "plate", "angle", "color", "khuta", "pulley", "belt", "handi", "hoper", "shaft", "stone", "tapa", "brand", "quantity", "expectedDelivery", "note", "specialRequirements", "modelCode", "productName", "packing"] as const;

/**
 * Edit an order (CEO, Admin, Supervisor): address, email and every product; products can be added or removed.
 * Products keep their id and delivery status. A product's delivery date may stay in the past only if it wasn't changed.
 * Products from a saved model must still match it. Every change is kept in the activity log.
 */
export async function updateOrder(orderId: string, input: OrderInput, itemIds: (string | null | undefined)[], actor: Actor) {
  if (actor.role === "guard") throw new ApiError(403, "Guards can't change orders");
  const c = await col();
  const o = await c.findOne({ _id: oid(orderId) });
  if (!o) throw notFound("Order");
  const today = todayIST();
  const seen = new Set<string>();
  const before = input.items.map((_, i) => {
    const id = itemIds[i];
    if (!id || seen.has(id)) return null;
    seen.add(id);
    return o.items.find((x) => x.id === id) ?? null;
  });
  input.items.forEach((p, i) => {
    const old = before[i];
    if (p.expectedDelivery < today && p.expectedDelivery !== old?.expectedDelivery)
      throw new ApiError(400, `Product ${i + 1}: the expected delivery date can't be in the past`, [{ field: `items.${i}.expectedDelivery`, message: "Can't be in the past" }]);
  });
  // Goods already sent stay on the order: their product can't be removed, swapped, or cut below what went out.
  for (const x of o.items) if (itemSent(x) && !seen.has(x.id)) throw new ApiError(400, `${productName(x)}: ${itemSent(x)} already sent, so it can't be removed from the order`);
  const items: OrderItem[] = (await buildItems(input, before)).map((p, i) => {
    const old = before[i];
    const sent = old ? itemSent(old) : 0;
    if (old && sent) {
      if (p.quantity < sent) throw new ApiError(400, `Product ${i + 1}: ${sent} already sent, so the quantity can't be less than ${sent}`, [{ field: `items.${i}.quantity`, message: `At least ${sent}` }]);
      if ((p.productId ?? null) !== (old.productId ?? null) || (p.pairProductId ?? null) !== (old.pairProductId ?? null)) throw new ApiError(400, `Product ${i + 1}: ${sent} already sent, so it can't be changed to another product`);
      if (p.quantity !== old.quantity) {
        // A new quantity decides again: all of it sent = delivered, otherwise the rest is due
        const full = sent >= p.quantity;
        return { ...p, id: old.id, sent, delivered: full, deliveredAt: full ? (old.deliveredAt ?? new Date()) : null, deliveredBy: full ? (old.deliveredBy ?? actor.email) : null };
      }
    }
    return {
      ...p,
      id: old?.id ?? randomBytes(4).toString("hex"),
      // delivery status stays as it was
      ...(sent ? { sent } : {}),
      delivered: old?.delivered ?? false,
      deliveredAt: old?.deliveredAt ?? null,
      ...(old?.deliveredBy ? { deliveredBy: old.deliveredBy } : {}),
    };
  });

  // What changed, for the activity log
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (o.address !== input.address) changes.address = { from: o.address, to: input.address };
  if ((o.email ?? "") !== input.email) changes.email = { from: o.email || null, to: input.email || null };
  const label = (it: OrderItem) => `${it.productName ?? it.modelCode ?? it.size}, ${it.quantity} pcs`;
  items.forEach((it, i) => {
    const old = before[i];
    if (!old) return void (changes[`product ${i + 1} added`] = { from: null, to: label(it) });
    for (const k of ITEM_FIELDS) {
      const a = old[k] ?? null;
      const b = it[k] ?? null;
      if ((a === "" ? null : a) !== (b === "" ? null : b)) changes[`product ${i + 1} ${k}`] = { from: a, to: b };
    }
    if (sparesText(old.spares) !== sparesText(it.spares)) changes[`product ${i + 1} spares`] = { from: sparesText(old.spares) || null, to: sparesText(it.spares) || null };
    if (replacementsText(old.replacements) !== replacementsText(it.replacements) || photoIdsOf([old]).join() !== photoIdsOf([it]).join())
      changes[`product ${i + 1} replacements`] = { from: replacementsText(old.replacements) || null, to: replacementsText(it.replacements) || null };
    if (o.items.indexOf(old) !== i) changes[`product ${o.items.indexOf(old) + 1} moved`] = { from: o.items.indexOf(old) + 1, to: i + 1 };
  });
  o.items.filter((x) => !items.some((it) => it.id === x.id)).forEach((x) => (changes[`product ${o.items.indexOf(x) + 1} removed`] = { from: label(x), to: null }));
  if (!Object.keys(changes).length) return o;

  const set = { address: input.address, email: input.email, items, nextDelivery: nextDelivery(items), updatedAt: new Date() };
  const r = await c.updateOne({ _id: o._id, updatedAt: o.updatedAt }, { $set: set });
  if (!r.matchedCount) throw new ApiError(409, CHANGED);
  await logChange(actor, { action: "order.update", entity: "order", entityId: o.orderNo, changes });
  await dropUnusedPhotos(photoIdsOf(o.items).filter((x) => !photoIdsOf(items).includes(x)));
  return { ...o, ...set };
}

/**
 * Orders from before approval have only the creator's email. For showing them (order page, list, PDF), fill in who
 * prepared them from the user list, and count an Admin's or the CEO's own order as approved by them (when it was made),
 * the same as a new one. Nothing is saved; old Supervisor orders get only "Prepared by".
 */
async function withLegacySignoff<T extends Order>(orders: T[]): Promise<T[]> {
  const emails = [...new Set(orders.filter((o) => !o.preparedBy && !o.approval && o.source === "panel" && o.submittedBy).map((o) => o.submittedBy!.toLowerCase()))];
  if (!emails.length) return orders;
  const db = await getDb();
  const users = await db.collection<User>(COLLECTIONS.users).find({ email: { $in: emails } }, { projection: { email: 1, displayName: 1, role: 1 } }).toArray();
  const byEmail = new Map(users.map((u) => [String(u.email).toLowerCase(), u]));
  return orders.map((o) => {
    const u = !o.preparedBy && !o.approval && o.source === "panel" && o.submittedBy ? byEmail.get(o.submittedBy.toLowerCase()) : undefined;
    if (!u) return o;
    const who: OrderPerson = { id: String(u._id), name: u.displayName?.trim() || String(u.email), email: String(u.email), role: u.role };
    return { ...o, preparedBy: who, ...(APPROVER_ROLES.includes(u.role) ? { approval: { status: "approved" as const, by: who, at: o.createdAt } } : {}) };
  });
}

/** Admin / CEO approve an order a Supervisor (or a vendor) entered. The one who prepared it is told. */
export async function approveOrder(orderId: string, actor: Actor) {
  if (!APPROVER_ROLES.includes(actor.role)) throw new ApiError(403, "Only Admin or the CEO can approve orders");
  const c = await col();
  const o = await c.findOne({ _id: oid(orderId) });
  if (!o) throw notFound("Order");
  if (o.approval?.status !== "pending") throw new ApiError(409, `${o.orderNo} is already approved`);
  const me = personOf(actor);
  const approval = { status: "approved" as const, by: me, at: new Date() };
  await c.updateOne({ _id: o._id }, { $set: { approval } });
  await logChange(actor, { action: "order.approve", entity: "order", entityId: o.orderNo, changes: { approval: { from: "waiting", to: `approved by ${me.name}` } } });
  if (o.preparedBy) await notifyUser(o.preparedBy.id, { kind: "order.approved", title: `Order ${o.orderNo} approved`, body: `Approved by ${me.name} (${ROLE_LABEL[actor.role] ?? actor.role}) · ${o.address}`, link: `/orders/${o.orderNo}` }, actor);
  return { ...o, approval };
}

/** How many orders wait for an Admin or the CEO to approve them. */
export const countWaitingApproval = async () => (await col()).countDocuments({ "approval.status": "pending" });

/** Admin / CEO: remove an order (a mistaken or duplicate submission). Kept in the activity log. */
export async function deleteOrder(orderId: string, actor: Actor) {
  if (actor.role !== "admin" && actor.role !== "super_admin") throw new ApiError(403, "Only Admin or the CEO can delete orders");
  const c = await col();
  const o = await c.findOne({ _id: oid(orderId) });
  if (!o) throw notFound("Order");
  if (o.items.some((i) => itemSent(i))) throw new ApiError(409, "Goods of this order were already sent. Undo its dispatches first, so the stock comes back.");
  await c.deleteOne({ _id: o._id });
  await dropUnusedPhotos(photoIdsOf(o.items));
  await logChange(actor, {
    action: "order.delete",
    entity: "order",
    entityId: o.orderNo,
    changes: { address: { from: o.address, to: null }, email: { from: o.email, to: null }, products: { from: o.items.length, to: null } },
  });
  return { deleted: true };
}

export interface OrderFilter {
  q?: string;
  /**
   * "open" = has products not yet delivered (any); "untouched" = open, nothing delivered or sent yet (the Orders "Open" tab);
   * "partial" = started but not finished: some products delivered or some pieces sent;
   * "due" = partly sent, the rest still due; "done" = everything delivered
   */
  status?: "open" | "untouched" | "partial" | "due" | "done" | "approval";
}

/** Orders, newest first. */
export async function listOrders(f: OrderFilter = {}) {
  const q: Record<string, unknown> = {};
  if (f.status && f.status !== "done") q.nextDelivery = { $ne: null };
  // Part-done (same rule as isPartialOrder): a product delivered, or pieces already sent. "untouched" is the opposite.
  const started = [{ "items.delivered": true }, { "items.sent": { $gt: 0 } }];
  if (f.status === "untouched") q.$nor = started;
  if (f.status === "partial") q.$and = [{ $or: started }];
  if (f.status === "due") q["items.sent"] = { $gt: 0 };
  if (f.status === "done") q.nextDelivery = null;
  if (f.status === "approval") q["approval.status"] = "pending";
  if (f.q?.trim()) {
    const rx = new RegExp(f.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ orderNo: rx }, { address: rx }, { email: rx }, { "items.brand": rx }, { "items.size": rx }, { "items.productName": rx }];
  }
  const orders = await withLegacySignoff(await (await col()).find(q, { projection: { ipHash: 0 } }).sort({ createdAt: -1 }).limit(500).toArray());
  return STONE_ORDERS ? fillStoneWeights(orders) : orders;
}


/** Every order, with only what the overview cards and lists need (no search, no limit). */
export async function orderFigures() {
  return (await col())
    .find({}, { projection: { orderNo: 1, address: 1, nextDelivery: 1, createdAt: 1, "items.quantity": 1, "items.sent": 1, "items.delivered": 1, "items.deliveredAt": 1, "items.expectedDelivery": 1, "items.modelCode": 1, "items.size": 1, "items.plate": 1, "items.variant": 1, "items.productName": 1 } })
    .toArray();
}

/** One order by its number ("ORD-0007"). */
export async function getOrder(orderNo: string) {
  const o = await (await col()).findOne({ orderNo: orderNo.toUpperCase() }, { projection: { ipHash: 0 } });
  if (!o) throw notFound("Order");
  const [one] = await withLegacySignoff([o]);
  return STONE_ORDERS ? (await fillStoneWeights([one!]))[0]! : one!;
}

/** Plain JSON for the browser. */
export function orderView(o: Order) {
  return {
    id: String(o._id),
    orderNo: o.orderNo,
    address: o.address,
    email: o.email,
    source: o.source,
    submittedBy: o.submittedBy,
    preparedBy: o.preparedBy ? { name: o.preparedBy.name, role: o.preparedBy.role } : null,
    approval: o.approval ? { status: o.approval.status, by: o.approval.by ? { name: o.approval.by.name, role: o.approval.by.role } : null, at: o.approval.at ? o.approval.at.toISOString() : null } : null,
    createdAt: o.createdAt.toISOString(),
    nextDelivery: o.nextDelivery,
    items: o.items.map((i) => ({ ...i, deliveredAt: i.deliveredAt ? i.deliveredAt.toISOString() : null })),
    dispatches: (o.dispatches ?? []).map((d) => ({ id: d.id, at: d.at.toISOString(), by: d.by.name || d.by.email, dispatch: d.dispatch, lines: d.lines.map((l) => ({ itemId: l.itemId, name: l.name, qty: l.qty, undone: !!l.undone })) })),
  };
}
export type OrderView = ReturnType<typeof orderView>;
