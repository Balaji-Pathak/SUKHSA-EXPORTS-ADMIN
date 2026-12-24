/**
 * Purchase rules shared by the pages, the server and the RFQ PDF. Safe to import anywhere.
 *
 *   Vendor: a supplier with a WhatsApp number. RFQ (Request for Quotation): the items we want (inventory products or
 *   typed items, with quantity and spec), the vendors we ask, and by when we want their quotes.
 *   Each vendor gets the RFQ as a PDF on WhatsApp. Their reply (rate per unit for each item, GST %, freight, delivery
 *   days, validity, payment terms) is entered on the RFQ; the quotes are then compared side by side and ranked
 *   L1 (lowest total), L2, ... One vendor is chosen ("awarded").
 *
 *   Quote total = (Σ rate × quantity of the items quoted + freight) + GST % on that.
 */

/** Rupees to the paisa. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const GST_RATES = [0, 5, 12, 18, 28] as const;

/**
 * A mobile number as WhatsApp wants it: country code + number, digits only. India by default:
 * "98765 43210", "098765 43210", "+91 98765-43210" -> "919876543210". null = not a valid number.
 */
export function normalizePhone(v: string): string | null {
  const d = v.replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(d)) return `91${d}`;
  if (/^0[6-9]\d{9}$/.test(d)) return `91${d.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(d)) return d;
  // Other countries: written with + and the country code
  if (v.trim().startsWith("+") && d.length >= 8 && d.length <= 15 && !d.startsWith("91")) return d;
  return null;
}
/** "919876543210" -> "+91 98765 43210" */
export const phoneLabel = (p: string) => (p.startsWith("91") && p.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);

/** The figures of one quote. */
export interface QuoteFigures {
  /** Σ rate × quantity of the items quoted */
  subtotal: number;
  freight: number;
  gst: number;
  total: number;
  /** How many items have a rate */
  quoted: number;
  /** Every item has a rate */
  complete: boolean;
}

type FigItem = { id: string; quantity: number };
type FigQuote = { rates: Record<string, number | null>; gstPercent: number; freight: number };

export function quoteFigures(items: FigItem[], q: FigQuote): QuoteFigures {
  let subtotal = 0;
  let quoted = 0;
  for (const it of items) {
    const rate = q.rates[it.id];
    if (rate == null) continue;
    quoted++;
    subtotal += rate * it.quantity;
  }
  subtotal = r2(subtotal);
  const freight = r2(q.freight || 0);
  const gst = r2(((subtotal + freight) * (q.gstPercent || 0)) / 100);
  return { subtotal, freight, gst, total: r2(subtotal + freight + gst), quoted, complete: quoted === items.length };
}

/**
 * L1, L2, ... by total, lowest first. Only quotes with a rate for every item are ranked (a part quote can't be
 * compared fairly on the total). Returns vendorId -> rank (1 = L1).
 */
export function rankQuotes(items: FigItem[], vendors: { vendorId: string; quote: FigQuote | null }[]): Map<string, number> {
  const full = vendors
    .filter((v) => v.quote)
    .map((v) => ({ id: v.vendorId, f: quoteFigures(items, v.quote!) }))
    .filter((x) => x.f.complete)
    .sort((a, b) => a.f.total - b.f.total);
  return new Map(full.map((x, i) => [x.id, i + 1]));
}

/** For each item: the lowest landed rate quoted (rate + GST %) and which vendors quoted it. */
export function lowestRates(items: FigItem[], vendors: { vendorId: string; quote: FigQuote | null }[]) {
  const out = new Map<string, { rate: number; vendorIds: string[] }>();
  for (const it of items) {
    let best: { rate: number; vendorIds: string[] } | null = null;
    for (const v of vendors) {
      const rate = v.quote?.rates[it.id];
      if (rate == null) continue;
      const landed = r2(rate * (1 + (v.quote!.gstPercent || 0) / 100));
      if (!best || landed < best.rate) best = { rate: landed, vendorIds: [v.vendorId] };
      else if (landed === best.rate) best.vendorIds.push(v.vendorId);
    }
    if (best) out.set(it.id, best);
  }
  return out;
}

export type RfqStage = "draft" | "sent" | "quotes" | "awarded" | "cancelled";
export const STAGE_LABEL: Record<RfqStage, string> = {
  draft: "Not sent yet",
  sent: "Waiting for quotes",
  quotes: "Quotes received",
  awarded: "Vendor chosen",
  cancelled: "Cancelled",
};
export const STAGE_TONE: Record<RfqStage, "gray" | "blue" | "amber" | "green" | "red"> = {
  draft: "gray",
  sent: "blue",
  quotes: "amber",
  awarded: "green",
  cancelled: "red",
};

/** Where an RFQ stands, from its status and its vendors. */
export function rfqStage(r: { status: "open" | "awarded" | "cancelled"; vendors: { sentCount: number; quote: unknown }[]; shared?: { count: number } | null }): RfqStage {
  if (r.status !== "open") return r.status;
  if (r.vendors.some((v) => v.quote)) return "quotes";
  if (r.vendors.some((v) => v.sentCount > 0) || (r.shared?.count ?? 0) > 0) return "sent";
  return "draft";
}

/** "YYYY-MM-DD" -> "21 Dec 2026" */
export const dateLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
/** ₹ with paise only when there are any: ₹1,250 / ₹12.50 */
export const money = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The WhatsApp message that goes with the RFQ PDF. *bold* is WhatsApp's bold. */
export function rfqMessage(o: { rfqNo: string; items: number; dueDate: string; vendorName: string | null; contactPerson: string | null; company: string; sender: string | null }) {
  return [
    `Dear ${o.contactPerson || o.vendorName || "Sir / Madam"},`,
    "",
    `Greetings from ${o.company}. Please find attached our Request for Quotation *${o.rfqNo}* for ${o.items} item${o.items === 1 ? "" : "s"}.`,
    "",
    `Kindly send your best rates per unit (GST shown separately), freight, delivery time, validity and payment terms by *${dateLabel(o.dueDate)}*. You can type them straight into the PDF and send the filled file back.`,
    "",
    "Thank you,",
    ...(o.sender ? [o.sender] : []),
    o.company,
  ].join("\n");
}

/** "RFQ-0007_Shree Paints.pdf" (characters Windows doesn't allow in names removed). */
export const rfqPdfName = (rfqNo: string, vendor?: string | null) =>
  `${rfqNo}${vendor ? `_${vendor.replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)}` : ""}.pdf`;
