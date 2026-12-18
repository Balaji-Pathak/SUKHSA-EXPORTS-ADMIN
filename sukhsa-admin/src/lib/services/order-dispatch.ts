import "server-only";
import { randomBytes } from "node:crypto";
import { ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Order, type OrderItem, type Product, type StockMovement } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { itemLeft, itemSent, productName } from "@/lib/orders/order-stats";
import { QTY_MAX } from "@/lib/orders/fields";
import { logChange } from "./audit";
import { dispatchField, inTransaction, moveStock, person } from "./inventory";
import { nextDelivery } from "./orders";

/**
 * Sending goods against an order (OUT from an existing order). Each send is kept on the order: what went, in which
 * vehicle, when and by whom. A product's `sent` adds up over the sends; what is left is due until it is sent or closed
 * (closing = marking the product delivered, see setDelivered in ./orders).
 *
 * Stone orders (Sarvottam) name their inventory products, so each send is also an OUT entry and the stock goes down
 * (a Jaam + Runner pair: one OUT entry for each stone). Machine orders (Sukhsa) have no inventory product: only the
 * order is updated. The order, the stock and the entries are always saved together, or not at all.
 */

export const orderDispatchInput = z.object({
  dispatch: dispatchField,
  items: z
    .array(
      z.object({
        itemId: z.string().min(1).max(20),
        qty: z.coerce.number({ error: "Enter the quantity" }).int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(QTY_MAX, "Quantity is too large"),
      }),
    )
    .min(1, "Enter a quantity for at least one product"),
});

const oid = (id: string) => {
  if (!ObjectId.isValid(id)) throw notFound("Order");
  return new ObjectId(id);
};

async function cols() {
  const db = await getDb();
  return { orders: db.collection<Order>(COLLECTIONS.orders), products: db.collection<Product>(COLLECTIONS.products), movements: db.collection<StockMovement>(COLLECTIONS.stockMovements) };
}

async function saveItems(o: Order, items: OrderItem[], dispatches: Order["dispatches"], session: ClientSession) {
  const { orders } = await cols();
  await orders.updateOne({ _id: o._id }, { $set: { items, dispatches, nextDelivery: nextDelivery(items), updatedAt: new Date() } }, { session });
  return { ...o, items, dispatches, nextDelivery: nextDelivery(items) };
}

/** Send some (or all) of an order's products. More than what is left on a product is refused, and so is more than the stock. */
export async function dispatchOrder(orderId: string, input: z.infer<typeof orderDispatchInput>, actor: Actor) {
  const _id = oid(orderId);
  if (new Set(input.items.map((i) => i.itemId)).size !== input.items.length) throw new ApiError(400, "The same product is listed twice");
  const { orders, products, movements } = await cols();
  const id = randomBytes(6).toString("hex");
  const saved = await inTransaction(async (session) => {
    const o = await orders.findOne({ _id }, { session });
    if (!o) throw notFound("Order");
    const at = new Date();
    const by = { ...person(actor), role: actor.role };
    const dispatch = { ...input.dispatch, sentTo: input.dispatch.sentTo || o.address.replace(/\s+/g, " ").slice(0, 100) };
    const qtyOf = new Map(input.items.map((i) => [i.itemId, i.qty]));
    const lines: { itemId: string; name: string; qty: number }[] = [];
    const entries: StockMovement[] = [];
    for (const { itemId, qty } of input.items) {
      const item = o.items.find((i) => i.id === itemId);
      if (!item) throw new ApiError(409, "This order was changed just now. Go back and choose it again.");
      const left = itemLeft(item);
      const name = productName(item);
      if (qty > left) throw new ApiError(409, left ? `${name}: you can't send ${qty}. Only ${left} remaining on ${o.orderNo}.` : `${name} is already fully delivered on ${o.orderNo}.`);
      lines.push({ itemId, name, qty });
      for (const pid of [item.productId, item.pairProductId]) {
        if (!pid) continue;
        const p = await products.findOne({ _id: new ObjectId(pid) }, { session });
        if (!p) throw new ApiError(409, `${name} is no longer in the product list, so its stock can't be reduced.`);
        try {
          await moveStock(p._id!, -qty, session, "out");
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) throw new ApiError(409, `${p.name}: ${e.message}`);
          throw e;
        }
        entries.push({ productId: p._id!, productCode: p.code, productName: p.name, uom: p.uom ?? "", kind: "out", qty, dispatch, order: { id: String(_id), orderNo: o.orderNo, itemId, dispatchId: id }, at, by });
      }
    }
    if (entries.length) await movements.insertMany(entries, { session });
    const items = o.items.map((i) => {
      const qty = qtyOf.get(i.id);
      if (!qty) return i;
      const sent = itemSent(i) + qty;
      return sent >= i.quantity ? { ...i, sent, delivered: true, deliveredAt: at, deliveredBy: actor.email } : { ...i, sent };
    });
    return saveItems(o, items, [...(o.dispatches ?? []), { id, at, by: person(actor), dispatch, lines }], session);
  });
  const sentNow = saved.items.filter((i) => input.items.some((x) => x.itemId === i.id));
  await logChange(actor, {
    action: "order.dispatch",
    entity: "order",
    entityId: saved.orderNo,
    changes: {
      ...Object.fromEntries(
        sentNow.map((i) => {
          const qty = input.items.find((x) => x.itemId === i.id)!.qty;
          return [`product ${saved.items.indexOf(i) + 1} (${productName(i)})`, { from: `${itemSent(i) - qty} of ${i.quantity} sent`, to: `${itemSent(i)} of ${i.quantity} sent` }];
        }),
      ),
      Vehicle: { from: null, to: input.dispatch.vehicleNo },
    },
  });
  return { orderNo: saved.orderNo, sent: input.items.reduce((s, i) => s + i.qty, 0), due: saved.items.reduce((s, i) => s + itemLeft(i), 0) };
}

/**
 * Undo a send recorded by mistake: the whole send, or one product of it. The quantities go back to due, the stock goes
 * back up and the OUT entries are marked cancelled.
 */
export async function undoDispatch(orderId: string, dispatchId: string, itemId: string | null, actor: Actor, reason: string | null = null) {
  const _id = oid(orderId);
  const { orders, movements } = await cols();
  const r = await inTransaction(async (session) => {
    const o = await orders.findOne({ _id }, { session });
    if (!o) throw notFound("Order");
    const d = o.dispatches?.find((x) => x.id === dispatchId);
    if (!d) throw notFound("Dispatch");
    const undo = d.lines.filter((l) => !l.undone && (!itemId || l.itemId === itemId));
    if (!undo.length) throw new ApiError(409, "This dispatch was already undone.");
    const undone = { at: new Date(), by: person(actor) };
    const rows = await movements.find({ "order.dispatchId": dispatchId, "order.itemId": { $in: undo.map((l) => l.itemId) }, voided: null }, { session }).toArray();
    for (const m of rows) {
      await moveStock(m.productId, m.qty, session, "edit");
      await movements.updateOne({ _id: m._id }, { $set: { voided: { ...undone, reason } } }, { session });
    }
    const items = o.items.map((i) => {
      const l = undo.find((x) => x.itemId === i.id);
      return l ? { ...i, sent: Math.max(0, itemSent(i) - l.qty), delivered: false, deliveredAt: null, deliveredBy: null } : i;
    });
    const dispatches = o.dispatches!.map((x) => (x.id === dispatchId ? { ...x, lines: x.lines.map((l) => (undo.includes(l) ? { ...l, undone } : l)) } : x));
    return { o: await saveItems(o, items, dispatches, session), undo, d };
  });
  await logChange(actor, {
    action: "order.dispatch_undo",
    entity: "order",
    entityId: r.o.orderNo,
    changes: { ...Object.fromEntries(r.undo.map((l) => [l.name, { from: `${l.qty} sent`, to: "undone" }])), Vehicle: { from: r.d.dispatch.vehicleNo, to: null } },
    ...(reason ? { reason } : {}),
  });
  return r.o;
}
