/**
 * Receiving goods against a Purchase Order (GRN). Safe to import anywhere.
 *
 *   Each delivery is one receipt on the PO: the date, challan / bill no., the vehicle, and per item the good qty and
 *   the rejected qty. Good qty is a stock IN of that product; rejected qty is a "Rejected · Defect from the Supplier"
 *   entry (no change to stock). Pending = ordered − good − rejected (cancelled receipts don't count).
 *   An item with no Inventory product (typed on a direct PO), or one whose category keeps no stock, is only recorded
 *   on the PO. More than the pending qty can't be received.
 *
 *   Status (never typed): Open (nothing yet) -> Partly received -> Fully received (nothing pending), or Closed when the
 *   vendor won't send the rest (it can be reopened).
 */
import { roundQty } from "@/lib/inventory/catalog";
import type { Dispatch } from "@/lib/inventory/dispatch";

export interface PoReceiptLine {
  itemId: string;
  name: string;
  uom: string;
  good: number;
  rejected: number;
  /** Why the rejected qty was rejected */
  reason: string | null;
  /** false = only recorded on the PO (no Inventory product, or its category keeps no stock) */
  stock: boolean;
  /** The stock entries made for this line (IN and / or Rejected) */
  movementIds: string[];
}

export interface PoReceipt {
  id: string;
  /** 1, 2, 3 … in the order they were saved (cancelled ones keep their number) */
  no: number;
  /** "YYYY-MM-DD" the goods came */
  date: string;
  challanNo: string | null;
  dispatch: Dispatch;
  remarks: string | null;
  lines: PoReceiptLine[];
  by: { name: string; email: string };
  at: Date;
  cancelled: { reason: string | null; by: string; at: Date } | null;
}

export type ReceiveState = "open" | "partial" | "received";
export type ReceiptStatus = ReceiveState | "closed";
export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = { open: "Open", partial: "Partly received", received: "Fully received", closed: "Closed" };
export const RECEIPT_STATUS_TONE = { open: "gray", partial: "amber", received: "green", closed: "blue" } as const;

/** Good, rejected and pending qty of each PO item, from the receipts that aren't cancelled. */
export function receivedByItem(po: { items: { id: string; quantity: number }[]; receipts?: { lines: { itemId: string; good: number; rejected: number }[]; cancelled: unknown }[] | null }) {
  const out = new Map(po.items.map((i) => [i.id, { good: 0, rejected: 0, pending: i.quantity }]));
  for (const r of po.receipts ?? []) {
    if (r.cancelled) continue;
    for (const l of r.lines) {
      const x = out.get(l.itemId);
      if (!x) continue;
      x.good = roundQty(x.good + l.good);
      x.rejected = roundQty(x.rejected + l.rejected);
    }
  }
  for (const i of po.items) {
    const x = out.get(i.id)!;
    x.pending = Math.max(0, roundQty(i.quantity - x.good - x.rejected));
  }
  return out;
}

/** Open / Partly received / Fully received, from what came in. */
export function receiveState(po: Parameters<typeof receivedByItem>[0]): ReceiveState {
  const got = [...receivedByItem(po).values()];
  if (got.every((x) => x.pending === 0)) return "received";
  return got.some((x) => x.good > 0 || x.rejected > 0) ? "partial" : "open";
}

/** The status shown on the PO: Closed wins over the rest. */
export const receiptStatus = (po: Parameters<typeof receivedByItem>[0] & { closed?: unknown }): ReceiptStatus => (po.closed ? "closed" : receiveState(po));
