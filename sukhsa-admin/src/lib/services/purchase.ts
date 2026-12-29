import "server-only";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type PoItem, type Product, type PurchaseOrder, type Rfq, type RfqItem, type RfqQuote, type RfqVendor, type Vendor } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { normalizePhone, quoteFigures, rankQuotes, rfqStage } from "@/lib/purchase/rfq";
import { poFigures } from "@/lib/purchase/po";
import { diff, logChange } from "./audit";

/**
 * Purchase (CEO and Admin): vendors, Requests for Quotation and Purchase Orders. Rules: src/lib/purchase/rfq.ts, po.ts.
 * Nothing here touches stock, products or payroll: a product on an RFQ is only referred to. Receiving goods on a PO
 * (which does make stock entries) is in ./po-receipts.ts.
 */

let ready: Promise<unknown> | null = null;
async function cols() {
  const db = await getDb();
  const vendors = db.collection<Vendor>(COLLECTIONS.vendors);
  const rfqs = db.collection<Rfq>(COLLECTIONS.rfqs);
  const pos = db.collection<PurchaseOrder>(COLLECTIONS.purchaseOrders);
  ready ??= Promise.all([
    ...(INDEXES[COLLECTIONS.purchaseOrders] ?? []).map(([spec, opts]) => pos.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.vendors] ?? []).map(([spec, opts]) => vendors.createIndex(spec, opts)),
    ...(INDEXES[COLLECTIONS.rfqs] ?? []).map(([spec, opts]) => rfqs.createIndex(spec, opts)),
  ]).catch((e) => {
    ready = null;
    console.error("[purchase] index setup failed:", e);
  });
  await ready;
  return { db, vendors, rfqs, pos };
}

const oid = (id: string, what: string) => {
  if (!ObjectId.isValid(id)) throw notFound(what);
  return new ObjectId(id);
};
const keyOf = (s: string) => s.replace(/\s+/g, " ").trim().toUpperCase();
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const text = (max: number, msg = "Too long") => z.string().trim().max(max, msg).nullable().optional().transform((s) => s || null);
const who = (a: Actor) => a.name?.trim() || a.email;

async function nextNo(counter: string, prefix: string) {
  const db = await getDb();
  const r = await db
    .collection<{ _id: string; seq: number }>(COLLECTIONS.settings)
    .findOneAndUpdate({ _id: counter }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after" });
  return `${prefix}-${String(r?.seq ?? 1).padStart(4, "0")}`;
}

// ---------- vendors ----------

export const vendorInput = z.object({
  name: z.string({ message: "Write the vendor's name" }).trim().min(2, "Write the vendor's name").max(100),
  contactPerson: text(80),
  phone: z
    .string({ message: "Write the WhatsApp number" })
    .trim()
    .min(1, "Write the WhatsApp number")
    .transform((v, ctx) => {
      const p = normalizePhone(v);
      if (!p) ctx.addIssue({ code: "custom", message: "Write a 10-digit mobile number (or + and the country code)" });
      return p ?? "";
    }),
  email: z.string().trim().max(120).nullable().optional().transform((s) => s || null).refine((s) => !s || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), "Write a valid email"),
  gstin: z
    .string()
    .trim()
    .max(15)
    .nullable()
    .optional()
    .transform((s) => (s ? s.toUpperCase() : null))
    .refine((s) => !s || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(s), "GSTIN is 15 characters, e.g. 08ABCDE1234F1Z5"),
  address: text(300),
  city: text(60),
  supplies: text(200),
  note: text(300),
});
export const vendorPatch = vendorInput.partial().extend({ active: z.boolean().optional() });

const vendorAudit = (v: Partial<Vendor>) => ({ vendor: v.name, contact: v.contactPerson, whatsapp: v.phone, email: v.email, gstin: v.gstin, city: v.city, supplies: v.supplies, active: v.active });

export async function listVendors(opts: { includeInactive?: boolean } = {}) {
  const { vendors } = await cols();
  return vendors.find(opts.includeInactive ? {} : { active: true }).sort({ nameKey: 1 }).toArray();
}

export async function createVendor(input: z.infer<typeof vendorInput>, actor: Actor) {
  const { vendors } = await cols();
  const now = new Date();
  const name = clean(input.name);
  if (await vendors.findOne({ nameKey: keyOf(name) })) throw new ApiError(409, `"${name}" is already in the vendor list`);
  const doc: Vendor = { code: await nextNo("vendor_counter", "VEN"), name, nameKey: keyOf(name), contactPerson: input.contactPerson, phone: input.phone, email: input.email, gstin: input.gstin, address: input.address, city: input.city, supplies: input.supplies, note: input.note, active: true, createdBy: actor.email, createdAt: now, updatedAt: now };
  const res = await vendors.insertOne(doc).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${name}" is already in the vendor list`);
    throw e;
  });
  doc._id = res.insertedId;
  await logChange(actor, { action: "vendor.add", entity: "vendor", entityId: String(doc._id), changes: diff(null, vendorAudit(doc)) });
  return doc;
}

export async function updateVendor(id: string, patch: z.infer<typeof vendorPatch>, actor: Actor) {
  const { vendors, rfqs } = await cols();
  const before = await vendors.findOne({ _id: oid(id, "Vendor") });
  if (!before) throw notFound("Vendor");
  const set: Partial<Vendor> = { updatedAt: new Date() };
  for (const k of ["contactPerson", "phone", "email", "gstin", "address", "city", "supplies", "note", "active"] as const) if (patch[k] !== undefined) Object.assign(set, { [k]: patch[k] });
  if (patch.name !== undefined) Object.assign(set, { name: clean(patch.name), nameKey: keyOf(patch.name) });
  await vendors.updateOne({ _id: before._id }, { $set: set }).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `"${set.name}" is already in the vendor list`);
    throw e;
  });
  const after = { ...before, ...set };
  // Open RFQs follow a rename or a new number, so the next share goes to the right chat.
  if (after.name !== before.name || after.phone !== before.phone)
    await rfqs.updateMany({ status: "open", "vendors.vendorId": id }, { $set: { "vendors.$[v].name": after.name, "vendors.$[v].phone": after.phone } }, { arrayFilters: [{ "v.vendorId": id }] });
  await logChange(actor, { action: "vendor.update", entity: "vendor", entityId: id, changes: diff(vendorAudit(before), vendorAudit(after)) });
  return after;
}

export const vendorView = (v: Vendor) => ({
  id: String(v._id), code: v.code, name: v.name, contactPerson: v.contactPerson, phone: v.phone, email: v.email, gstin: v.gstin,
  address: v.address, city: v.city, supplies: v.supplies, note: v.note, active: v.active,
});
export type VendorView = ReturnType<typeof vendorView>;

/** Inventory products to pick on an RFQ (active ones, by name). */
export async function productOptions() {
  const db = await getDb();
  const list = await db
    .collection<Product>(COLLECTIONS.products)
    .find({ active: true }, { projection: { code: 1, name: 1, uom: 1, categoryName: 1 } })
    .sort({ name: 1 })
    .limit(5000)
    .toArray();
  return list.map((p) => ({ id: String(p._id), code: p.code, name: p.name, uom: p.uom ?? "PCS", category: p.categoryName }));
}
export type ProductOption = Awaited<ReturnType<typeof productOptions>>[number];

// ---------- RFQs ----------

const day = (msg: string) => z.string({ message: msg }).regex(DATE_RE, msg);
/** An optional date: an empty box (sent as "") means not given. */
const optDay = (msg: string) => z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().regex(DATE_RE, msg).nullable());
const itemInput = z.object({
  id: z.string().max(20).optional(),
  productId: z.string().nullable().optional().transform((s) => s || null),
  name: z.string({ message: "Write the item name" }).trim().min(1, "Write the item name").max(150, "Item name is too long"),
  uom: z.string({ message: "Choose the unit" }).trim().min(1, "Choose the unit").max(12),
  quantity: z.coerce.number({ message: "Enter the quantity" }).positive("Quantity must be more than 0").max(10_000_000),
  spec: text(300, "Specification is too long"),
});
export const rfqInput = z
  .object({
    subject: text(120),
    date: day("Choose the RFQ date"),
    dueDate: day("Choose the date quotes are wanted by"),
    deliveryBy: optDay("Choose a valid “Goods wanted by” date"),
    deliveryPlace: z.string({ message: "Write where the goods are to be delivered" }).trim().min(3, "Write where the goods are to be delivered").max(300),
    paymentTerms: text(200),
    terms: text(1500, "Terms are too long"),
    items: z.array(itemInput).min(1, "Add at least one item").max(100, "At most 100 items on one RFQ"),
    /** Optional: with no vendor, a plain copy of the RFQ is shared with anyone */
    vendorIds: z.array(z.string()).max(30, "At most 30 vendors on one RFQ").default([]),
  })
  .refine((r) => r.dueDate >= r.date, { message: "Quotes can't be due before the RFQ date", path: ["dueDate"] })
  .refine((r) => !r.deliveryBy || r.deliveryBy >= r.date, { message: "Delivery can't be before the RFQ date", path: ["deliveryBy"] });

const shortId = () => new ObjectId().toHexString().slice(-8);

/** Items as saved: inventory products keep their code (and their current name and unit unless changed on the form). */
async function buildItems(input: z.infer<typeof itemInput>[], keep: RfqItem[] = []) {
  const db = await getDb();
  const ids = [...new Set(input.map((i) => i.productId).filter((x): x is string => !!x && ObjectId.isValid(x)))];
  const prods = ids.length ? await db.collection<Product>(COLLECTIONS.products).find({ _id: { $in: ids.map((i) => new ObjectId(i)) } }).toArray() : [];
  const byId = new Map(prods.map((p) => [String(p._id), p]));
  const known = new Set(keep.map((k) => k.id));
  const seen = new Set<string>();
  return input.map((i, n): RfqItem => {
    const p = i.productId ? byId.get(i.productId) : undefined;
    if (i.productId && !p) throw new ApiError(400, `Item ${n + 1}: that product is no longer in Inventory; choose it again or type the item`);
    const key = `${p ? String(p._id) : clean(i.name).toUpperCase()}|${(i.spec ?? "").toUpperCase()}`;
    if (seen.has(key)) throw new ApiError(400, `Item ${n + 1} (${clean(i.name)}) is on the list twice; put the whole quantity on one line`);
    seen.add(key);
    return {
      id: i.id && known.has(i.id) ? i.id : shortId(),
      productId: p ? String(p._id) : null,
      productCode: p?.code ?? null,
      name: clean(i.name),
      uom: i.uom.toUpperCase(),
      quantity: i.quantity,
      spec: i.spec,
    };
  });
}

async function buildVendors(ids: string[], keep: RfqVendor[] = []) {
  const { vendors } = await cols();
  const unique = [...new Set(ids)];
  const list = await vendors.find({ _id: { $in: unique.filter(ObjectId.isValid).map((i) => new ObjectId(i)) } }).toArray();
  const byId = new Map(list.map((v) => [String(v._id), v]));
  const old = new Map(keep.map((v) => [v.vendorId, v]));
  return unique.map((id): RfqVendor => {
    const v = byId.get(id);
    const was = old.get(id);
    if (!v || (!v.active && !was)) throw new ApiError(400, "Choose vendors from the list");
    return was ? { ...was, name: v.name, phone: v.phone } : { vendorId: id, name: v.name, phone: v.phone, sentAt: null, sentBy: null, sentCount: 0, quote: null };
  });
}

const rfqAudit = (r: Rfq) => ({
  subject: r.subject,
  date: r.date,
  "quotes by": r.dueDate,
  "delivery by": r.deliveryBy,
  "deliver to": r.deliveryPlace,
  items: r.items.map((i) => `${i.name} × ${i.quantity} ${i.uom}`).join("; "),
  vendors: r.vendors.map((v) => v.name).join(", ") || "none (plain copy)",
});

export async function createRfq(input: z.infer<typeof rfqInput>, actor: Actor) {
  const { rfqs } = await cols();
  const [items, vendors] = await Promise.all([buildItems(input.items), buildVendors(input.vendorIds)]);
  const now = new Date();
  const doc: Rfq = {
    rfqNo: await nextNo("rfq_counter", "RFQ"),
    subject: input.subject, date: input.date, dueDate: input.dueDate, deliveryBy: input.deliveryBy, deliveryPlace: input.deliveryPlace,
    paymentTerms: input.paymentTerms, terms: input.terms, items, vendors, shared: null, status: "open", award: null, cancelled: null,
    preparedBy: { id: actor.id, name: who(actor), email: actor.email, role: actor.role }, createdAt: now, updatedAt: now,
  };
  const res = await rfqs.insertOne(doc);
  doc._id = res.insertedId;
  await logChange(actor, { action: "rfq.create", entity: "rfq", entityId: doc.rfqNo, changes: diff(null, rfqAudit(doc)) });
  return doc;
}

async function openRfq(id: string) {
  const { rfqs } = await cols();
  const r = await rfqs.findOne({ _id: oid(id, "RFQ") });
  if (!r) throw notFound("RFQ");
  return r;
}
const mustBeOpen = (r: Rfq) => {
  if (r.status === "awarded") throw new ApiError(409, `A vendor is already chosen for ${r.rfqNo}: undo that first`);
  if (r.status === "cancelled") throw new ApiError(409, `${r.rfqNo} is cancelled`);
};

/** Edit an open RFQ. Quotes already entered keep their rates for the items still on it. */
export async function updateRfq(id: string, input: z.infer<typeof rfqInput>, actor: Actor) {
  const { rfqs } = await cols();
  const before = await openRfq(id);
  mustBeOpen(before);
  const dropped = before.vendors.filter((v) => v.quote && !input.vendorIds.includes(v.vendorId));
  if (dropped.length) throw new ApiError(409, `${dropped.map((v) => v.name).join(", ")} already sent a quote: remove the quote first to take the vendor off`);
  const [items, vendors] = await Promise.all([buildItems(input.items, before.items), buildVendors(input.vendorIds, before.vendors)]);
  const ids = new Set(items.map((i) => i.id));
  for (const v of vendors) if (v.quote) v.quote = { ...v.quote, rates: Object.fromEntries(Object.entries(v.quote.rates).filter(([k]) => ids.has(k))) };
  const set = { subject: input.subject, date: input.date, dueDate: input.dueDate, deliveryBy: input.deliveryBy, deliveryPlace: input.deliveryPlace, paymentTerms: input.paymentTerms, terms: input.terms, items, vendors, updatedAt: new Date() };
  await rfqs.updateOne({ _id: before._id }, { $set: set });
  const after = { ...before, ...set };
  await logChange(actor, { action: "rfq.update", entity: "rfq", entityId: before.rfqNo, changes: diff(rfqAudit(before), rfqAudit(after)) });
  return after;
}

/** The RFQ was shared with a vendor (WhatsApp or downloaded for them). */
export async function markSent(id: string, vendorId: string, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  if (r.status === "cancelled") throw new ApiError(409, `${r.rfqNo} is cancelled`);
  const v = r.vendors.find((x) => x.vendorId === vendorId);
  if (!v) throw notFound("Vendor on this RFQ");
  await rfqs.updateOne({ _id: r._id, "vendors.vendorId": vendorId }, { $set: { "vendors.$.sentAt": new Date(), "vendors.$.sentBy": who(actor), updatedAt: new Date() }, $inc: { "vendors.$.sentCount": 1 } });
  await logChange(actor, { action: "rfq.sent", entity: "rfq", entityId: r.rfqNo, changes: diff(null, { vendor: v.name, whatsapp: v.phone, time: v.sentCount + 1 }) });
  return { ok: true };
}

/** The plain copy (no vendor named) was shared on WhatsApp or downloaded. */
export async function markShared(id: string, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  if (r.status === "cancelled") throw new ApiError(409, `${r.rfqNo} is cancelled`);
  const count = (r.shared?.count ?? 0) + 1;
  await rfqs.updateOne({ _id: r._id }, { $set: { shared: { count, at: new Date(), by: who(actor) }, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.sent", entity: "rfq", entityId: r.rfqNo, changes: diff(null, { copy: "plain (no vendor)", time: count }) });
  return { ok: true };
}

const money = (what: string) => z.coerce.number({ message: `Enter the ${what}` }).min(0, `${what[0]!.toUpperCase()}${what.slice(1)} can't be less than 0`).max(100_000_000);
export const quoteInput = z.object({
  rates: z.record(z.string(), z.union([z.null(), money("rate")])),
  gstPercent: z.coerce.number({ message: "Choose the GST %" }).min(0).max(40, "GST % looks wrong"),
  freight: money("freight").default(0),
  deliveryDays: z.coerce.number().int("Delivery days must be a whole number").min(0).max(365).nullable().optional().transform((n) => n ?? null),
  validTill: optDay("Choose a valid “Valid till” date"),
  paymentTerms: text(200),
  note: text(500, "Note is too long"),
  receivedOn: day("Choose the date the quote came in").refine((d) => d <= todayIST(), "The date can't be in the future"),
});

const quoteAudit = (items: RfqItem[], q: RfqQuote | null) => {
  if (!q) return null;
  const f = quoteFigures(items, q);
  return { total: f.total, "items quoted": `${f.quoted} of ${items.length}`, "GST %": q.gstPercent, freight: q.freight, "delivery days": q.deliveryDays, "valid till": q.validTill, "payment terms": q.paymentTerms };
};

/** Enter or change a vendor's quote. */
export async function saveQuote(id: string, vendorId: string, input: z.infer<typeof quoteInput>, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  mustBeOpen(r);
  const v = r.vendors.find((x) => x.vendorId === vendorId);
  if (!v) throw notFound("Vendor on this RFQ");
  const rates: Record<string, number | null> = {};
  for (const it of r.items) rates[it.id] = input.rates[it.id] ?? null;
  if (!Object.values(rates).some((x) => x != null)) throw new ApiError(400, "Enter the rate of at least one item");
  if (input.receivedOn < r.date) throw new ApiError(400, "The quote can't have come in before the RFQ date");
  const quote: RfqQuote = { rates, gstPercent: input.gstPercent, freight: input.freight, deliveryDays: input.deliveryDays, validTill: input.validTill, paymentTerms: input.paymentTerms, note: input.note, receivedOn: input.receivedOn, enteredBy: who(actor), enteredAt: new Date() };
  await rfqs.updateOne({ _id: r._id, "vendors.vendorId": vendorId }, { $set: { "vendors.$.quote": quote, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.quote", entity: "rfq", entityId: r.rfqNo, changes: { vendor: { from: null, to: v.name }, ...diff(quoteAudit(r.items, v.quote), quoteAudit(r.items, quote)) } });
  return quote;
}

export async function deleteQuote(id: string, vendorId: string, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  mustBeOpen(r);
  const v = r.vendors.find((x) => x.vendorId === vendorId);
  if (!v?.quote) throw notFound("Quote");
  await rfqs.updateOne({ _id: r._id, "vendors.vendorId": vendorId }, { $set: { "vendors.$.quote": null, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.quote_delete", entity: "rfq", entityId: r.rfqNo, changes: { vendor: { from: v.name, to: null }, ...diff(quoteAudit(r.items, v.quote), null) } });
  return { ok: true };
}

export const awardInput = z.object({ vendorId: z.string().min(1, "Choose the vendor"), note: text(300) });

/** Choose the vendor. Any vendor with a quote can be chosen (not only L1); a note says why when it isn't L1. */
export async function awardRfq(id: string, input: z.infer<typeof awardInput>, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  mustBeOpen(r);
  const v = r.vendors.find((x) => x.vendorId === input.vendorId);
  if (!v?.quote) throw new ApiError(400, "Enter this vendor's quote before choosing them");
  const rank = rankQuotes(r.items, r.vendors).get(v.vendorId);
  if (rank !== 1 && !input.note) throw new ApiError(400, `${v.name} is not the lowest (L1) quote: write why you are choosing them`);
  const award = { vendorId: v.vendorId, name: v.name, total: quoteFigures(r.items, v.quote).total, note: input.note, by: who(actor), at: new Date() };
  await rfqs.updateOne({ _id: r._id, status: "open" }, { $set: { status: "awarded", award, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.award", entity: "rfq", entityId: r.rfqNo, changes: diff(null, { vendor: v.name, total: award.total, rank: rank ? `L${rank}` : "part quote", note: input.note }) });
  return award;
}

export async function undoAward(id: string, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  if (r.status !== "awarded" || !r.award) throw new ApiError(409, "No vendor is chosen on this RFQ");
  const po = await activePo(String(r._id));
  if (po) throw new ApiError(409, `${po.poNo} is made for this RFQ: cancel the purchase order first`);
  await rfqs.updateOne({ _id: r._id }, { $set: { status: "open", award: null, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.award_undo", entity: "rfq", entityId: r.rfqNo, changes: diff({ vendor: r.award.name, total: r.award.total }, null) });
  return { ok: true };
}

export const cancelInput = z.object({ reason: text(300, "Reason is too long") });

export async function cancelRfq(id: string, input: z.infer<typeof cancelInput>, actor: Actor) {
  const { rfqs } = await cols();
  const r = await openRfq(id);
  mustBeOpen(r);
  await rfqs.updateOne({ _id: r._id }, { $set: { status: "cancelled", cancelled: { reason: input.reason, by: who(actor), at: new Date() }, updatedAt: new Date() } });
  await logChange(actor, { action: "rfq.cancel", entity: "rfq", entityId: r.rfqNo, changes: diff(null, { reason: input.reason ?? "-" }) });
  return { ok: true };
}

export const RFQ_TABS = ["open", "awarded", "cancelled", "all"] as const;
export type RfqTab = (typeof RFQ_TABS)[number];

export async function listRfqs(f: { tab: RfqTab; q?: string }) {
  const { rfqs } = await cols();
  const q: Record<string, unknown> = {};
  if (f.tab !== "all") q.status = f.tab;
  if (f.q?.trim()) {
    const rx = new RegExp(f.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ rfqNo: rx }, { subject: rx }, { "items.name": rx }, { "items.productCode": rx }, { "vendors.name": rx }];
  }
  return rfqs.find(q).sort({ date: -1, rfqNo: -1 }).limit(300).toArray();
}

/** Counts for the cards: open RFQs by stage, overdue (quotes due date passed with quotes missing), chosen this month. */
export async function rfqCounts() {
  const { rfqs } = await cols();
  const today = todayIST();
  const open = await rfqs.find({ status: "open" }, { projection: { vendors: 1, status: 1, dueDate: 1 } }).toArray();
  const month = today.slice(0, 7);
  const awardedThisMonth = await rfqs.countDocuments({ status: "awarded", "award.at": { $gte: new Date(`${month}-01T00:00:00+05:30`) } });
  const stages = open.map((r) => rfqStage(r));
  return {
    open: open.length,
    draft: stages.filter((s) => s === "draft").length,
    waiting: stages.filter((s) => s === "sent").length,
    quotes: stages.filter((s) => s === "quotes").length,
    overdue: open.filter((r) => r.dueDate < today && r.vendors.some((v) => !v.quote)).length,
    awardedThisMonth,
  };
}

export async function getRfq(rfqNo: string) {
  const { rfqs } = await cols();
  return rfqs.findOne({ rfqNo: rfqNo.toUpperCase() });
}

/** A vendor's last price for an item: from their latest quote on an earlier RFQ. */
/** rfqNo: where the price came from (an RFQ no., or a PO no. when paid = true) */
export type LastPrice = { rate: number; rfqNo: string; on: string; won: boolean; paid?: boolean };

/**
 * For each vendor on this RFQ, their last quoted rate of each item on earlier RFQs (any status), matched by
 * product, or by the item name when it was typed. vendorId -> item id -> price.
 */
export async function lastPrices(r: Rfq): Promise<Record<string, Record<string, LastPrice>>> {
  const { rfqs, pos } = await cols();
  const ids = r.vendors.map((v) => v.vendorId);
  const keyOf = (i: { productId: string | null; name: string }) => (i.productId ? `p:${i.productId}` : `n:${i.name.trim().toLowerCase()}`);
  const [past, paid] = await Promise.all([
    rfqs
      .find({ _id: { $ne: r._id }, date: { $lte: r.date }, vendors: { $elemMatch: { vendorId: { $in: ids }, quote: { $ne: null } } } })
      .sort({ date: -1, rfqNo: -1 })
      .limit(300)
      .toArray(),
    // What we actually ordered at (issued POs, from an RFQ or direct), not this RFQ's own PO
    pos
      .find({ status: "issued", "vendor.vendorId": { $in: ids }, date: { $lte: r.date }, rfqId: { $ne: String(r._id) } })
      .sort({ date: -1, poNo: -1 })
      .limit(300)
      .toArray(),
  ]);
  const out: Record<string, Record<string, LastPrice>> = {};
  for (const v of r.vendors) {
    const mine: Record<string, LastPrice> = {};
    for (const it of r.items) {
      const k = keyOf(it);
      for (const p of past) {
        const pv = p.vendors.find((x) => x.vendorId === v.vendorId && x.quote);
        const pi = pv && p.items.find((x) => keyOf(x) === k && pv.quote!.rates[x.id] != null);
        if (!pv || !pi) continue;
        mine[it.id] = { rate: pv.quote!.rates[pi.id]!, rfqNo: p.rfqNo, on: pv.quote!.receivedOn, won: p.status === "awarded" && p.award?.vendorId === v.vendorId };
        break;
      }
      // A PO rate as new as the quote (or newer) wins: it's the price we paid
      for (const o of paid) {
        if (o.vendor?.vendorId !== v.vendorId) continue;
        const line = o.items.find((x) => keyOf(x) === k);
        if (!line) continue;
        if (!mine[it.id] || o.date >= mine[it.id]!.on) mine[it.id] = { rate: line.rate, rfqNo: o.poNo, on: o.date, won: true, paid: true };
        break;
      }
    }
    out[v.vendorId] = mine;
  }
  return out;
}

export const rfqView = (r: Rfq) => ({
  id: String(r._id), rfqNo: r.rfqNo, subject: r.subject, date: r.date, dueDate: r.dueDate, deliveryBy: r.deliveryBy, deliveryPlace: r.deliveryPlace,
  paymentTerms: r.paymentTerms, terms: r.terms, items: r.items, status: r.status, stage: rfqStage(r),
  shared: r.shared ? { count: r.shared.count, at: r.shared.at.toISOString(), by: r.shared.by } : null,
  vendors: r.vendors.map((v) => ({ vendorId: v.vendorId, name: v.name, phone: v.phone, sentAt: v.sentAt?.toISOString() ?? null, sentBy: v.sentBy, sentCount: v.sentCount, quote: v.quote ? { ...v.quote, enteredAt: v.quote.enteredAt.toISOString() } : null })),
  award: r.award ? { ...r.award, at: r.award.at.toISOString() } : null,
  cancelled: r.cancelled ? { ...r.cancelled, at: r.cancelled.at.toISOString() } : null,
  preparedBy: { name: r.preparedBy.name, role: r.preparedBy.role },
  createdAt: r.createdAt.toISOString(),
});
export type RfqView = ReturnType<typeof rfqView>;

// ---------- Purchase Orders ----------

/** The issued (not cancelled) PO of an RFQ, if any. */
export async function activePo(rfqId: string) {
  const { pos } = await cols();
  return pos.findOne({ rfqId, status: "issued" });
}

export const poInput = z
  .object({
    rfqId: z.string().min(1, "Choose the RFQ"),
    date: day("Choose the PO date"),
    deliveryBy: optDay("Choose a valid delivery date"),
    deliveryPlace: z.string({ message: "Write where the goods are to be delivered" }).trim().min(3, "Write where the goods are to be delivered").max(300),
    paymentTerms: text(200),
    terms: text(1500, "Terms are too long"),
    gstPercent: z.coerce.number({ message: "Choose the GST %" }).min(0).max(40, "GST % looks wrong"),
    freight: money("freight").default(0),
    items: z
      .array(z.object({ id: z.string().min(1), quantity: z.coerce.number({ message: "Enter the quantity" }).positive("Quantity must be more than 0").max(10_000_000), rate: z.coerce.number({ message: "Enter the rate" }).positive("Rate must be more than 0").max(100_000_000) }))
      .min(1, "Keep at least one item on the PO"),
  })
  .refine((p) => !p.deliveryBy || p.deliveryBy >= p.date, { message: "Delivery can't be before the PO date", path: ["deliveryBy"] });

/** A direct PO (no RFQ): the vendor, and the items with the rate we type in. */
export const directPoInput = z
  .object({
    /** Optional: the vendor can be chosen later on the PO's page */
    vendorId: z.string().nullable().optional().transform((s) => s || null),
    date: day("Choose the PO date"),
    deliveryBy: optDay("Choose a valid delivery date"),
    deliveryPlace: z.string({ message: "Write where the goods are to be delivered" }).trim().min(3, "Write where the goods are to be delivered").max(300),
    paymentTerms: text(200),
    terms: text(1500, "Terms are too long"),
    gstPercent: z.coerce.number({ message: "Choose the GST %" }).min(0).max(40, "GST % looks wrong"),
    freight: money("freight").default(0),
    items: z
      .array(itemInput.extend({ rate: z.coerce.number({ message: "Enter the rate" }).positive("Enter the rate of every item").max(100_000_000) }))
      .min(1, "Add at least one item")
      .max(100, "At most 100 items on one PO"),
  })
  .refine((p) => !p.deliveryBy || p.deliveryBy >= p.date, { message: "Delivery can't be before the PO date", path: ["deliveryBy"] });

const poAudit = (p: PurchaseOrder) => ({
  rfq: p.rfqNo ?? "direct (no RFQ)",
  vendor: p.vendor?.name ?? "not chosen yet",
  date: p.date,
  "delivery by": p.deliveryBy,
  items: p.items.map((i) => `${i.name} × ${i.quantity} ${i.uom} @ ${i.rate}`).join("; "),
  "GST %": p.gstPercent,
  freight: p.freight,
  total: p.total,
});

/** Make the PO for the vendor chosen on an RFQ. Rates and quantities can differ from the quote (after bargaining). */
export async function createPo(input: z.infer<typeof poInput>, actor: Actor) {
  const { pos, vendors } = await cols();
  const r = await openRfq(input.rfqId);
  if (r.status !== "awarded" || !r.award) throw new ApiError(409, `Choose the vendor on ${r.rfqNo} first`);
  const existing = await activePo(String(r._id));
  if (existing) throw new ApiError(409, `${existing.poNo} is already made for ${r.rfqNo}`);
  const v = await vendors.findOne({ _id: oid(r.award.vendorId, "Vendor") });
  if (!v) throw notFound("Vendor");
  const byId = new Map(r.items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const items = input.items.map((x): PoItem => {
    const it = byId.get(x.id);
    if (!it) throw new ApiError(400, "An item is not on the RFQ any more: reload the page");
    if (seen.has(x.id)) throw new ApiError(400, `${it.name} is on the PO twice`);
    seen.add(x.id);
    return { id: it.id, productId: it.productId, productCode: it.productCode, name: it.name, uom: it.uom, quantity: x.quantity, rate: x.rate, spec: it.spec };
  });
  const f = poFigures(items, input.gstPercent, input.freight);
  const now = new Date();
  const doc: PurchaseOrder = {
    poNo: await nextNo("po_counter", "PO"),
    rfqId: String(r._id),
    rfqNo: r.rfqNo,
    vendor: { vendorId: String(v._id), code: v.code, name: v.name, contactPerson: v.contactPerson, phone: v.phone, email: v.email, gstin: v.gstin, address: v.address, city: v.city },
    date: input.date, deliveryBy: input.deliveryBy, deliveryPlace: input.deliveryPlace, paymentTerms: input.paymentTerms, terms: input.terms,
    items, gstPercent: input.gstPercent, freight: input.freight, subtotal: f.subtotal, gst: f.gst, total: f.total,
    status: "issued", sentAt: null, sentBy: null, sentCount: 0, cancelled: null,
    preparedBy: { id: actor.id, name: who(actor), email: actor.email, role: actor.role }, createdAt: now, updatedAt: now,
  };
  const res = await pos.insertOne(doc).catch((e) => {
    if ((e as { code?: number }).code === 11000) throw new ApiError(409, `A purchase order is already made for ${r.rfqNo}`);
    throw e;
  });
  doc._id = res.insertedId;
  await logChange(actor, { action: "po.create", entity: "po", entityId: doc.poNo, changes: diff(null, poAudit(doc)) });
  return doc;
}

const vendorOnPo = (v: Vendor) => ({ vendorId: String(v._id), code: v.code, name: v.name, contactPerson: v.contactPerson, phone: v.phone, email: v.email, gstin: v.gstin, address: v.address, city: v.city });

/** Choose the vendor of a PO that was made without one (only while it has none and isn't cancelled). */
export async function setPoVendor(id: string, vendorId: string, actor: Actor) {
  const { pos, vendors } = await cols();
  const p = await findPo(id);
  if (p.status !== "issued") throw new ApiError(409, `${p.poNo} is cancelled`);
  if (p.vendor) throw new ApiError(409, `${p.poNo} already has a vendor (${p.vendor.name})`);
  const v = await vendors.findOne({ _id: oid(vendorId, "Vendor") });
  if (!v || !v.active) throw new ApiError(400, "Choose the vendor from the list");
  const vendor = vendorOnPo(v);
  await pos.updateOne({ _id: p._id, vendor: null }, { $set: { vendor, updatedAt: new Date() } });
  await logChange(actor, { action: "po.vendor", entity: "po", entityId: p.poNo, changes: { vendor: { from: null, to: v.name } } });
  return { ok: true };
}

/** Make a PO straight away, without an RFQ: we type the rate of each item; the vendor is optional (chosen later). */
export async function createDirectPo(input: z.infer<typeof directPoInput>, actor: Actor) {
  const { pos, vendors } = await cols();
  const v = input.vendorId ? await vendors.findOne({ _id: oid(input.vendorId, "Vendor") }) : null;
  if (input.vendorId && (!v || !v.active)) throw new ApiError(400, "Choose the vendor from the list");
  const built = await buildItems(input.items);
  const items = built.map((it, n): PoItem => ({ id: it.id, productId: it.productId, productCode: it.productCode, name: it.name, uom: it.uom, quantity: it.quantity, rate: input.items[n]!.rate, spec: it.spec }));
  const f = poFigures(items, input.gstPercent, input.freight);
  const now = new Date();
  const poNo = await nextNo("po_counter", "PO");
  const doc: PurchaseOrder = {
    poNo,
    rfqId: `direct:${poNo}`,
    rfqNo: null,
    vendor: v ? vendorOnPo(v) : null,
    date: input.date, deliveryBy: input.deliveryBy, deliveryPlace: input.deliveryPlace, paymentTerms: input.paymentTerms, terms: input.terms,
    items, gstPercent: input.gstPercent, freight: input.freight, subtotal: f.subtotal, gst: f.gst, total: f.total,
    status: "issued", sentAt: null, sentBy: null, sentCount: 0, cancelled: null,
    preparedBy: { id: actor.id, name: who(actor), email: actor.email, role: actor.role }, createdAt: now, updatedAt: now,
  };
  doc._id = (await pos.insertOne(doc)).insertedId;
  await logChange(actor, { action: "po.create", entity: "po", entityId: doc.poNo, changes: diff(null, poAudit(doc)) });
  return doc;
}

async function findPo(id: string) {
  const { pos } = await cols();
  const p = await pos.findOne({ _id: oid(id, "Purchase order") });
  if (!p) throw notFound("Purchase order");
  return p;
}

/** The PO was shared with the vendor (WhatsApp or downloaded). */
export async function markPoSent(id: string, actor: Actor) {
  const { pos } = await cols();
  const p = await findPo(id);
  if (p.status === "cancelled") throw new ApiError(409, `${p.poNo} is cancelled`);
  await pos.updateOne({ _id: p._id }, { $set: { sentAt: new Date(), sentBy: who(actor), updatedAt: new Date() }, $inc: { sentCount: 1 } });
  await logChange(actor, { action: "po.sent", entity: "po", entityId: p.poNo, changes: diff(null, { vendor: p.vendor?.name ?? "no vendor (plain copy)", whatsapp: p.vendor?.phone ?? null, time: p.sentCount + 1 }) });
  return { ok: true };
}

export async function cancelPo(id: string, input: z.infer<typeof cancelInput>, actor: Actor) {
  const { pos } = await cols();
  const p = await findPo(id);
  if (p.status === "cancelled") throw new ApiError(409, `${p.poNo} is already cancelled`);
  const live = (p.receipts ?? []).filter((r) => !r.cancelled);
  if (live.length) throw new ApiError(409, `Goods were received on ${p.poNo} (receipt ${live.map((r) => r.no).join(", ")}). Cancel those receipts first, or Close the PO instead.`);
  const done = await pos.updateOne({ _id: p._id, receiptRev: p.receiptRev ?? null }, { $set: { status: "cancelled", cancelled: { reason: input.reason, by: who(actor), at: new Date() }, updatedAt: new Date() } });
  if (!done.matchedCount) throw new ApiError(409, `${p.poNo} was changed by someone else just now. Reload and try again.`);
  await logChange(actor, { action: "po.cancel", entity: "po", entityId: p.poNo, changes: diff(null, { reason: input.reason ?? "-" }) });
  return { ok: true };
}

export const PO_TABS = ["issued", "receive", "cancelled", "all"] as const;
export type PoTab = (typeof PO_TABS)[number];

export async function listPos(f: { tab: PoTab; q?: string }) {
  const { pos } = await cols();
  const q: Record<string, unknown> = {};
  if (f.tab === "receive") Object.assign(q, { status: "issued", closed: null, receiving: { $ne: "received" } });
  else if (f.tab !== "all") q.status = f.tab;
  if (f.q?.trim()) {
    const rx = new RegExp(f.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    q.$or = [{ poNo: rx }, { rfqNo: rx }, { "vendor.name": rx }, { "items.name": rx }, { "items.productCode": rx }];
  }
  return pos.find(q).sort({ date: -1, poNo: -1 }).limit(300).toArray();
}

export async function poCounts() {
  const { pos } = await cols();
  const month = todayIST().slice(0, 7);
  const [issued, thisMonth, notSent, toReceive] = await Promise.all([
    pos.countDocuments({ status: "issued" }),
    pos.find({ status: "issued", date: { $gte: `${month}-01` } }, { projection: { total: 1 } }).toArray(),
    pos.countDocuments({ status: "issued", sentCount: 0 }),
    pos.countDocuments({ status: "issued", closed: null, receiving: { $ne: "received" } }),
  ]);
  return { issued, monthCount: thisMonth.length, monthValue: thisMonth.reduce((s, p) => s + p.total, 0), notSent, toReceive };
}

export async function getPo(poNo: string) {
  const { pos } = await cols();
  return pos.findOne({ poNo: poNo.toUpperCase() });
}

export const poView = (p: PurchaseOrder) => ({
  id: String(p._id), poNo: p.poNo, rfqId: p.rfqId, rfqNo: p.rfqNo, vendor: p.vendor, date: p.date, deliveryBy: p.deliveryBy, deliveryPlace: p.deliveryPlace,
  paymentTerms: p.paymentTerms, terms: p.terms, items: p.items, gstPercent: p.gstPercent, freight: p.freight, subtotal: p.subtotal, gst: p.gst, total: p.total,
  status: p.status, sentAt: p.sentAt?.toISOString() ?? null, sentBy: p.sentBy, sentCount: p.sentCount,
  cancelled: p.cancelled ? { ...p.cancelled, at: p.cancelled.at.toISOString() } : null,
  receipts: (p.receipts ?? []).map((r) => ({ ...r, dispatch: { vehicleNo: r.dispatch.vehicleNo, driverName: r.dispatch.driverName, driverMobile: r.dispatch.driverMobile }, at: r.at.toISOString(), cancelled: r.cancelled ? { ...r.cancelled, at: r.cancelled.at.toISOString() } : null })),
  closed: p.closed ? { ...p.closed, at: p.closed.at.toISOString() } : null,
  preparedBy: { name: p.preparedBy.name, role: p.preparedBy.role }, createdAt: p.createdAt.toISOString(),
});
export type PoView = ReturnType<typeof poView>;
