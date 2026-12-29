import "server-only";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Product, type PurchaseOrder, type StockMovement } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { DATE_RE, todayIST } from "@/lib/dates";
import { fmtQty, roundQty, stockEffect } from "@/lib/inventory/catalog";
import { receivedByItem, receiveState, type PoReceipt, type PoReceiptLine } from "@/lib/purchase/receipts";
import { createProduct, dispatchField, getProduct, inTransaction, moveStock, person, productInput } from "./inventory";
import { logChange } from "./audit";

/**
 * Receiving goods against a Purchase Order (rules: src/lib/purchase/receipts.ts). Each receipt and its stock entries
 * (IN for good qty, Rejected · Defect from the Supplier for bad qty) are saved together in one transaction, or not at all.
 */

async function cols() {
  const db = await getDb();
  return { pos: db.collection<PurchaseOrder>(COLLECTIONS.purchaseOrders), products: db.collection<Product>(COLLECTIONS.products), movements: db.collection<StockMovement>(COLLECTIONS.stockMovements) };
}

async function findPo(id: string) {
  if (!ObjectId.isValid(id)) throw notFound("Purchase order");
  const p = await (await cols()).pos.findOne({ _id: new ObjectId(id) });
  if (!p) throw notFound("Purchase order");
  return p;
}

const who = (a: Actor) => a.name?.trim() || a.email;
const optText = (max: number) => z.string().trim().max(max, "Too long").nullable().optional().transform((s) => s || null);
const qty = z.coerce.number({ message: "Enter a number" }).min(0, "Can't be below 0").max(10_000_000, "Too large").refine((n) => roundQty(n) === n, "At most 3 decimal places");

export const receiptInput = z.object({
  date: z
    .string({ message: "Choose the date the goods came" })
    .regex(DATE_RE, "Choose the date the goods came")
    .refine((d) => d <= todayIST(), "The date can't be in the future"),
  challanNo: optText(60),
  dispatch: dispatchField,
  remarks: optText(300),
  lines: z
    .array(z.object({ itemId: z.string().min(1), good: qty.default(0), rejected: qty.default(0), reason: optText(120) }))
    .min(1, "Enter what came")
    .max(100),
});
export const reasonInput = z.object({ reason: z.string().trim().max(300, "Reason is too long").nullable().optional().transform((s) => s || null) });

/** Save one delivery: good qty goes into stock (IN), rejected qty is recorded (no change to stock). */
export async function receivePo(id: string, input: z.infer<typeof receiptInput>, actor: Actor) {
  const { pos, products, movements } = await cols();
  const p = await findPo(id);
  if (p.status !== "issued") throw new ApiError(409, `${p.poNo} is cancelled`);
  if (p.closed) throw new ApiError(409, `${p.poNo} is closed. Reopen it to receive more.`);
  const got = receivedByItem(p);
  const items = new Map(p.items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const wanted = input.lines.filter((l) => l.good > 0 || l.rejected > 0);
  if (!wanted.length) throw new ApiError(400, "Enter the good or rejected qty of at least one item");
  for (const l of wanted) {
    const it = items.get(l.itemId);
    if (!it) throw new ApiError(400, "An item is not on the PO any more: reload the page");
    if (seen.has(l.itemId)) throw new ApiError(400, `${it.name} is listed twice`);
    seen.add(l.itemId);
    const pending = got.get(l.itemId)!.pending;
    if (pending === 0) throw new ApiError(400, `${it.name} is already fully received`);
    if (roundQty(l.good + l.rejected) > pending) throw new ApiError(400, `${it.name}: only ${fmtQty(pending)} ${it.uom} is pending. Good + rejected can't be more than that.`);
    if (l.rejected > 0 && (!l.reason || l.reason.length < 3)) throw new ApiError(400, `${it.name}: give the reason for the rejected qty`);
  }
  // Products that keep stock get stock entries; the rest are only recorded on the PO
  const ids = wanted.map((l) => items.get(l.itemId)!.productId).filter((x): x is string => !!x && ObjectId.isValid(x));
  const found = new Map((await products.find({ _id: { $in: ids.map((x) => new ObjectId(x)) } }).toArray()).map((x) => [String(x._id), x]));
  for (const l of wanted) {
    const pr = found.get(items.get(l.itemId)!.productId ?? "");
    if (pr?.tracksStock && !pr.active) throw new ApiError(400, `${pr.name} is inactive in Inventory. Activate it to receive it.`);
  }

  const receiptId = randomUUID();
  const no = (p.receipts?.length ?? 0) + 1;
  const at = new Date();
  const by = { ...person(actor), role: actor.role };
  const dispatch = { ...input.dispatch, sentTo: input.dispatch.sentTo ?? p.vendor?.name ?? null };
  const docs: StockMovement[] = [];
  const lines: PoReceiptLine[] = wanted.map((l) => {
    const it = items.get(l.itemId)!;
    const pr = found.get(it.productId ?? "");
    const stock = !!pr?.tracksStock;
    const link = { id: String(p._id), poNo: p.poNo, receiptId, receiptNo: no, itemId: it.id };
    const base = { productId: pr?._id as ObjectId, productCode: pr?.code ?? "", productName: pr?.name ?? it.name, uom: pr?.uom ?? it.uom, po: link, at, by };
    const mine: StockMovement[] = !stock
      ? []
      : [
          ...(l.good > 0 ? [{ ...base, kind: "in" as const, qty: l.good, dispatch }] : []),
          ...(l.rejected > 0 ? [{ ...base, kind: "rejected" as const, qty: l.rejected, direction: "in" as const, reason: l.reason!, remarks: `${p.poNo} · Receipt ${no}`, date: input.date }] : []),
        ];
    docs.push(...mine);
    return { itemId: it.id, name: it.name, uom: it.uom, good: l.good, rejected: l.rejected, reason: l.rejected > 0 ? l.reason : null, stock, movementIds: [] };
  });
  const receipt: PoReceipt = { id: receiptId, no, date: input.date, challanNo: input.challanNo, dispatch, remarks: input.remarks, lines, by: { name: who(actor), email: actor.email }, at, cancelled: null };

  await inTransaction(async (session) => {
    for (const d of docs) {
      try {
        await moveStock(d.productId, stockEffect(d), session, "edit");
      } catch (e) {
        if (e instanceof ApiError) throw new ApiError(e.status, `${d.productName}: ${e.message}`);
        throw e;
      }
    }
    if (docs.length) {
      const r = await movements.insertMany(docs.map((d) => ({ ...d })), { session });
      docs.forEach((d, i) => (d._id = r.insertedIds[i]));
    }
    for (const l of lines) l.movementIds = docs.filter((d) => d.po!.itemId === l.itemId).map((d) => String(d._id));
    const after = { ...p, receipts: [...(p.receipts ?? []), receipt] };
    const r = await pos.updateOne(
      { _id: p._id, status: "issued", closed: null, receiptRev: p.receiptRev ?? null },
      { $push: { receipts: receipt }, $set: { receiving: receiveState(after), receiptRev: (p.receiptRev ?? 0) + 1, updatedAt: at } },
      { session },
    );
    if (!r.matchedCount) throw new ApiError(409, `${p.poNo} was changed by someone else just now. Reload and try again.`);
  });
  await logChange(actor, {
    action: "po.receive",
    entity: "po",
    entityId: p.poNo,
    changes: Object.fromEntries([
      [`Receipt ${no}`, { from: null, to: `${input.date}${input.challanNo ? ` · challan ${input.challanNo}` : ""} · ${dispatch.vehicleNo}` }],
      ...lines.map((l) => [l.name, { from: null, to: [l.good && `${fmtQty(l.good)} ${l.uom} good`, l.rejected && `${fmtQty(l.rejected)} rejected (${l.reason})`, !l.stock && "not in stock list"].filter(Boolean).join(", ") }]),
    ]),
  });
  return { no, state: receiveState({ ...p, receipts: [...(p.receipts ?? []), receipt] }) };
}

/** Cancel a wrong receipt: its stock entries are cancelled (stock goes back down) and the qty is pending again. */
export async function cancelReceipt(id: string, receiptId: string, input: z.infer<typeof reasonInput>, actor: Actor) {
  const { pos, movements } = await cols();
  const p = await findPo(id);
  const rc = (p.receipts ?? []).find((r) => r.id === receiptId);
  if (!rc) throw notFound("Receipt");
  if (rc.cancelled) throw new ApiError(409, `Receipt ${rc.no} is already cancelled`);
  const cancelled = { reason: input.reason, by: who(actor), at: new Date() };
  const mids = rc.lines.flatMap((l) => l.movementIds).map((x) => new ObjectId(x));
  await inTransaction(async (session) => {
    for (const _id of mids) {
      const m = await movements.findOne({ _id }, { session });
      if (!m || m.voided) continue;
      try {
        await moveStock(m.productId, roundQty(-stockEffect(m)), session, "edit");
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) throw new ApiError(409, `${m.productName}: some of this stock is already used, so the receipt can't be cancelled. ${e.message}`);
        throw e;
      }
      await movements.updateOne({ _id, voided: null }, { $set: { voided: { at: cancelled.at, by: person(actor), reason: input.reason ?? `${p.poNo} receipt ${rc.no} cancelled` } } }, { session });
    }
    const receipts = (p.receipts ?? []).map((r) => (r.id === receiptId ? { ...r, cancelled } : r));
    const r = await pos.updateOne(
      { _id: p._id, receiptRev: p.receiptRev ?? null },
      { $set: { "receipts.$[r].cancelled": cancelled, receiving: receiveState({ ...p, receipts }), receiptRev: (p.receiptRev ?? 0) + 1, updatedAt: cancelled.at } },
      { session, arrayFilters: [{ "r.id": receiptId }] },
    );
    if (!r.matchedCount) throw new ApiError(409, `${p.poNo} was changed by someone else just now. Reload and try again.`);
  });
  await logChange(actor, { action: "po.receipt.cancel", entity: "po", entityId: p.poNo, changes: { [`Receipt ${rc.no}`]: { from: rc.date, to: "Cancelled" } }, ...(input.reason ? { reason: input.reason } : {}) });
  return { ok: true };
}

export const linkInput = z.discriminatedUnion(
  "mode",
  [
    z.object({ mode: z.literal("existing"), productId: z.string({ error: "Choose the product" }).min(1, "Choose the product") }),
    z.object({ mode: z.literal("new"), product: productInput.pick({ name: true, categoryId: true, uom: true }) }),
  ],
  { error: "Choose an existing product or create a new one" },
);

/**
 * A PO line typed by hand (no Inventory product): link it to an existing product, or create the product (as on
 * Products › New) and link it. From then on its good qty goes into stock. Receipts saved before stay as they were.
 */
export async function linkPoItem(id: string, itemId: string, input: z.infer<typeof linkInput>, actor: Actor) {
  const { pos } = await cols();
  const p = await findPo(id);
  if (p.status !== "issued") throw new ApiError(409, `${p.poNo} is cancelled`);
  const it = p.items.find((i) => i.id === itemId);
  if (!it) throw new ApiError(400, "That item is not on the PO any more: reload the page");
  if (it.productId) throw new ApiError(409, `${it.name} is already linked to an Inventory product`);
  let prod: { id: string; code: string; name: string; tracksStock: boolean };
  if (input.mode === "existing") {
    const x = await getProduct(input.productId);
    if (!x.active) throw new ApiError(400, `${x.name} is inactive. Activate it first, or pick another product.`);
    prod = { id: String(x._id), code: x.code, name: x.name, tracksStock: x.tracksStock };
  } else {
    const x = await createProduct(productInput.parse(input.product), actor).catch((e) => {
      if (e instanceof ApiError && e.status === 409) throw new ApiError(409, `${e.message.split(". Edit")[0]}. Use “Pick existing product” to link it.`);
      throw e;
    });
    prod = { id: x._id, code: x.code, name: x.name, tracksStock: x.tracksStock };
  }
  const r = await pos.updateOne(
    { _id: p._id, items: { $elemMatch: { id: itemId, productId: null } } },
    { $set: { "items.$[i].productId": prod.id, "items.$[i].productCode": prod.code, updatedAt: new Date() } },
    { arrayFilters: [{ "i.id": itemId }] },
  );
  if (!r.matchedCount) throw new ApiError(409, `${it.name} was linked by someone else just now. Reload the page.`);
  await logChange(actor, { action: "po.link", entity: "po", entityId: p.poNo, changes: { [it.name]: { from: "not in Inventory", to: `${prod.code} ${prod.name}${input.mode === "new" ? " (new product)" : ""}` } } });
  return prod;
}

/** Close a PO whose vendor won't send the rest, or reopen it. */
export async function setPoClosed(id: string, close: boolean, input: z.infer<typeof reasonInput>, actor: Actor) {
  const { pos } = await cols();
  const p = await findPo(id);
  if (p.status !== "issued") throw new ApiError(409, `${p.poNo} is cancelled`);
  if (close === !!p.closed) throw new ApiError(409, `${p.poNo} is already ${close ? "closed" : "open"}`);
  const closed = close ? { reason: input.reason, by: who(actor), at: new Date() } : null;
  const r = await pos.updateOne({ _id: p._id, closed: p.closed ?? null }, { $set: { closed, updatedAt: new Date() } });
  if (!r.matchedCount) throw new ApiError(409, `${p.poNo} was changed by someone else just now. Reload and try again.`);
  await logChange(actor, { action: close ? "po.close" : "po.reopen", entity: "po", entityId: p.poNo, changes: { receiving: { from: close ? "open" : "closed", to: close ? "closed" : "open" } }, ...(input.reason ? { reason: input.reason } : {}) });
  return { ok: true };
}
