/**
 * Purchase Order rules shared by the pages, the server and the PO PDF. Safe to import anywhere.
 *
 *   A Purchase Order (PO-0001) is made from an RFQ once a vendor is chosen: the chosen vendor, the items with the
 *   agreed rate (their quoted rate, which can be changed after bargaining), GST %, freight, delivery date and terms.
 *   One active PO per RFQ. It is shared with the vendor on WhatsApp as a PDF, like the RFQ. Cancelling it lets a new
 *   PO be made for the RFQ (or the vendor choice be undone).
 *
 *   PO total = (Σ rate × quantity + freight) + GST % on that.
 */
import { r2 } from "./rfq";

export const PO_STATUS_LABEL = { issued: "Issued", cancelled: "Cancelled" } as const;

export function poFigures(items: { rate: number; quantity: number }[], gstPercent: number, freight: number) {
  const subtotal = r2(items.reduce((s, i) => s + i.rate * i.quantity, 0));
  const gst = r2(((subtotal + freight) * gstPercent) / 100);
  return { subtotal, freight, gst, total: r2(subtotal + freight + gst) };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const three = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : "", two(n % 100)].filter(Boolean).join(" ");

/** Indian style: 123456.5 -> "Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only". */
export function rupeesInWords(amount: number) {
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  const words = (n: number): string => {
    if (n === 0) return "Zero";
    const parts: string[] = [];
    const crore = Math.floor(n / 10_000_000);
    if (crore) parts.push(`${words(crore)} Crore`);
    const lakh = Math.floor((n % 10_000_000) / 100_000);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    const thousand = Math.floor((n % 100_000) / 1000);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (n % 1000) parts.push(three(n % 1000));
    return parts.join(" ");
  };
  return `Rupees ${words(rupees)}${paise ? ` and ${two(paise)} Paise` : ""} Only`;
}

/** The WhatsApp message that goes with the PO PDF. */
export function poMessage(o: { poNo: string; total: string; deliveryBy: string | null; vendorName: string | null; contactPerson: string | null; company: string; sender: string | null }) {
  return [
    `Dear ${o.contactPerson || o.vendorName || "Sir / Madam"},`,
    "",
    `Please find attached our Purchase Order *${o.poNo}* for *${o.total}* (with GST).`,
    o.deliveryBy ? `Kindly deliver the goods by *${o.deliveryBy}* as per the terms in the PO.` : "Kindly deliver the goods at the earliest as per the terms in the PO.",
    "Please confirm receipt of the order and quote the PO number on your invoice and delivery challan.",
    "",
    "Regards,",
    o.sender ? `${o.sender}, ${o.company}` : o.company,
  ].join("\n");
}

export const poPdfName = (poNo: string, vendor?: string | null) => !vendor ? `${poNo}.pdf` : `${poNo}_${vendor.replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)}.pdf`;
