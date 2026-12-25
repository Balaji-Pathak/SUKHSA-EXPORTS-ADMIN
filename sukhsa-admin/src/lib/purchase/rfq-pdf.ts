/**
 * A Request for Quotation as a PDF (A4), built in the browser (jsPDF is loaded only when asked for). One copy per
 * vendor ("To: <vendor>"), or a plain copy without a vendor. Laid out like a standard RFQ:
 *   1. Header: logo / company and address, "REQUEST FOR QUOTATION", RFQ no., date and "Quote by" date
 *   2. To (vendor) and Delivery (place, wanted by)
 *   3. Items: #, item code, description and spec, unit, quantity, and empty Rate / Amount columns for the vendor
 *      These, the freight / GST / total and the "Your quotation" boxes are fillable: the vendor can type their rates
 *      into the PDF (phone, Adobe Reader, browser) and send the filled file back.
 *   4. Quotation terms: what the quote must show, our payment terms, extra terms
 *   5. Sign-off: for the company (prepared by) and the vendor's seal and signature
 * Every page: footer with the RFQ no. and "Page x of y".
 */
import { AcroFormTextField, jsPDF } from "jspdf";
import { autoTable, type RowInput } from "jspdf-autotable";
import type { PdfLogo } from "@/lib/orders/order-pdf";
import { dateLabel, phoneLabel } from "./rfq";

export interface PdfRfq {
  rfqNo: string;
  subject: string | null;
  date: string;
  dueDate: string;
  deliveryBy: string | null;
  deliveryPlace: string;
  paymentTerms: string | null;
  terms: string | null;
  items: { productCode: string | null; name: string; uom: string; quantity: number; spec: string | null }[];
  preparedBy: { name: string };
}
export interface PdfVendor {
  name: string;
  code?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  address?: string | null;
  city?: string | null;
}
export interface PdfCompany {
  name: string;
  address: string[];
}

export const BRAND: [number, number, number] = [15, 107, 92];
export const BRAND_SOFT: [number, number, number] = [220, 239, 233];
export const INK: [number, number, number] = [15, 27, 45];
export const SOFT: [number, number, number] = [74, 85, 104];
export const FAINT: [number, number, number] = [138, 147, 163];
export const LINE: [number, number, number] = [227, 224, 216];
export const ROW: [number, number, number] = [248, 247, 243];
export const M = 14;

/** The built-in PDF fonts cover Latin text only: curly quotes and dashes become plain ones; anything else unknown becomes "?". */
export const t = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/₹/g, "Rs.")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
export const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

/** Font of the boxes the vendor types into: same as the table text. */
const FIELD_PT = 9;
const FIELD_DA = `(/Helv ${FIELD_PT} Tf ${INK.map((c) => (c / 255).toFixed(3)).join(" ")} rg)`;
const FIELD_DR = "<< /Font << /Helv << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >> >>";
type Kv = { getKeyValueListForStream: () => { key: string; value: string }[] };

export function buildRfqPdf(r: PdfRfq, vendor: PdfVendor | null, company: PdfCompany, logo?: PdfLogo | null) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  /** A box the vendor can type into, on the page being drawn. */
  const fill = (name: string, cell: { x: number; y: number; width: number; height: number }, o: { align?: "left" | "right"; multi?: boolean } = {}) => {
    const f = new AcroFormTextField();
    f.fieldName = name;
    f.x = cell.x + 0.7;
    f.y = cell.y + 0.7;
    f.width = cell.width - 1.4;
    f.height = cell.height - 1.4;
    f.fontSize = FIELD_PT;
    f.textAlign = o.align ?? "left";
    f.multiline = !!o.multi;
    // jsPDF leaves the font size out of text boxes, so viewers auto-size the
    // typed text (huge in a tall box). Write it in: Helvetica 9 pt, the
    // table's own font, in the table's text colour.
    const own = (f as unknown as Kv).getKeyValueListForStream.bind(f);
    (f as unknown as Kv).getKeyValueListForStream = () => [...own(), { key: "DA", value: FIELD_DA }];
    doc.addField(f);
    const root = (doc.internal as unknown as { acroformPlugin?: { acroFormDictionaryRoot?: Kv & { _sukhsaFont?: boolean } } }).acroformPlugin?.acroFormDictionaryRoot;
    if (root && !root._sukhsaFont) {
      root._sukhsaFont = true;
      const rootOwn = root.getKeyValueListForStream.bind(root);
      root.getKeyValueListForStream = () => [...rootOwn(), { key: "DR", value: FIELD_DR }, { key: "DA", value: FIELD_DA }];
    }
  };
  doc.setProperties({ title: `${r.rfqNo} - Request for Quotation${vendor ? ` - ${t(vendor.name)}` : ""}`, subject: "Request for Quotation", author: company.name, creator: `${company.name} Admin Panel` });

  // ---- 1. Header
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 4, "F");
  let leftY: number;
  if (logo) {
    const h = 17;
    doc.addImage(logo.data, "PNG", M, 7, (h * logo.width) / logo.height, h, "company-logo", "FAST");
    leftY = 28;
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...INK);
    doc.text(t(company.name), M, 16);
    leftY = 21;
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...SOFT);
  company.address.forEach((line, i) => doc.text(t(line), M, leftY + i * 4));
  const headerBottom = leftY + Math.max(0, company.address.length - 1) * 4;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...BRAND);
  doc.text("REQUEST FOR QUOTATION", W - M, 12, { align: "right" });
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(r.rfqNo, W - M, 19, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT);
  doc.text(`Date: ${dateLabel(r.date)}`, W - M, 24.5, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...BRAND);
  doc.text(`Quote by: ${dateLabel(r.dueDate)}`, W - M, 29.5, { align: "right" });
  const lineY = Math.max(headerBottom, 30) + 4;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(M, lineY, W - M, lineY);

  // ---- 2. To / Delivery
  const to = vendor
    ? [
        t(vendor.name),
        vendor.contactPerson ? `Attn: ${t(vendor.contactPerson)}` : "",
        [t(vendor.address), t(vendor.city)].filter(Boolean).join(", "),
        [vendor.phone ? `Ph: ${phoneLabel(vendor.phone)}` : "", t(vendor.email)].filter(Boolean).join("   "),
        vendor.gstin ? `GSTIN: ${vendor.gstin}` : "",
      ].filter(Boolean)
    : ["Your company name, phone and GSTIN:", "", "", ""];
  const deliver = [t(r.deliveryPlace), `Wanted by: ${r.deliveryBy ? dateLabel(r.deliveryBy) : "As per your earliest delivery"}`];
  const half = (W - 2 * M) / 2;
  autoTable(doc, {
    startY: lineY + 4,
    margin: { left: M, right: M },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2.6, valign: "top", overflow: "linebreak" },
    headStyles: { fillColor: BRAND_SOFT, textColor: BRAND, fontStyle: "bold", fontSize: 8.5 },
    columnStyles: { 0: { cellWidth: half }, 1: { cellWidth: half } },
    head: [["TO (VENDOR)", "DELIVER TO"]],
    body: [[{ content: to.join("\n"), styles: { fontStyle: vendor ? "normal" : "italic", textColor: vendor ? INK : FAINT } }, deliver.join("\n")]],
    // A plain copy (no vendor): the vendor types their name and details in
    didDrawCell: (d) => {
      if (!vendor && d.section === "body" && d.column.index === 0) fill("Vendor details", { x: d.cell.x, y: d.cell.y + 6, width: d.cell.width, height: d.cell.height - 6 }, { multi: true });
    },
  });

  // ---- Intro
  let y = lastY() + 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  const intro = doc.splitTextToSize(
    `Dear Sir / Madam,\nPlease quote your best rates for the items below${r.subject ? ` (${t(r.subject)})` : ""}, as per the terms that follow. Kindly send your quotation by ${dateLabel(r.dueDate)}. You can type your rates straight into the boxes of this PDF and send the filled file back.`,
    W - 2 * M,
  );
  doc.text(intro, M, y);
  y += intro.length * 4.4 + 2;

  // ---- 3. Items, with empty Rate / Amount for the vendor to fill
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M, top: 16, bottom: 18 },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2.4, valign: "middle", overflow: "linebreak", minCellHeight: 10 },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: "bold", minCellHeight: 0 },
    alternateRowStyles: { fillColor: ROW },
    columnStyles: {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: 22 },
      3: { cellWidth: 14, halign: "center" },
      4: { cellWidth: 20, halign: "right", fontStyle: "bold" },
      5: { cellWidth: 24 },
      6: { cellWidth: 26 },
    },
    head: [["#", "Item code", "Description / specification", "Unit", "Quantity", "Rate (Rs.)", "Amount (Rs.)"]],
    body: r.items.map((it, i) => [
      String(i + 1),
      it.productCode ?? "-",
      { content: `${t(it.name)}${it.spec ? `\n${t(it.spec)}` : ""}` },
      t(it.uom),
      qty(it.quantity),
      "",
      "",
    ]) as RowInput[],
    foot: [[{ content: "Freight / delivery charges", colSpan: 5, styles: { halign: "right" } }, "", ""], [{ content: "GST (mention % and HSN)", colSpan: 5, styles: { halign: "right" } }, "", ""], [{ content: "Total", colSpan: 5, styles: { halign: "right" } }, "", ""]],
    footStyles: { fillColor: [255, 255, 255], textColor: SOFT, fontStyle: "bold", minCellHeight: 8 },
    showFoot: "lastPage",
    // Rate / Amount, freight, GST and total are boxes the vendor can type into
    didDrawCell: (d) => {
      if (d.column.index < 5) return;
      const col = d.column.index === 5 ? "Rate" : "Amount";
      if (d.section === "body") fill(`${col} ${d.row.index + 1}`, d.cell, { align: "right" });
      else if (d.section === "foot") fill(`${["Freight", "GST", "Total"][d.row.index]} ${d.column.index === 5 ? "detail" : "amount"}`, d.cell, { align: "right" });
    },
  });

  // ---- Your quotation: boxes for the vendor's terms
  autoTable(doc, {
    startY: lastY() + 6,
    margin: { left: M, right: M, top: 16, bottom: 18 },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2.4, valign: "middle", minCellHeight: 9 },
    headStyles: { fillColor: BRAND_SOFT, textColor: BRAND, fontStyle: "bold", fontSize: 8.5, minCellHeight: 0 },
    columnStyles: { 0: { cellWidth: 52, fontStyle: "bold", textColor: SOFT } },
    head: [[{ content: "YOUR QUOTATION (fill in)", colSpan: 2 }]],
    body: [["Delivery time (days from our PO)", ""], ["Quotation valid till", ""], ["Your payment terms", ""], ["Remarks", ""]],
    didDrawCell: (d) => {
      if (d.section === "body" && d.column.index === 1) fill(["Delivery days", "Valid till", "Payment terms", "Remarks"][d.row.index]!, d.cell);
    },
  });

  // ---- 4. Terms
  const terms = [
    "Quote the rate per unit in Indian Rupees. Show GST separately with the HSN code.",
    "Mention freight / delivery charges, or write \"Free delivery\".",
    "Mention the delivery time from the date of our purchase order.",
    "Mention how long your quotation is valid.",
    r.paymentTerms ? `Our payment terms: ${t(r.paymentTerms)}.` : "Mention your payment terms.",
    "Goods must match the description and specification. Rejected goods will be returned at your cost.",
    `Send your quotation by ${dateLabel(r.dueDate)} on WhatsApp or email, quoting ${r.rfqNo}.`,
    ...(r.terms ? t(r.terms).split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : []),
  ];
  y = lastY() + 9;
  if (y + 12 > H - 18) {
    doc.addPage();
    y = 22;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...BRAND);
  doc.text("Terms and instructions", M, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  terms.forEach((line, i) => {
    const lines = doc.splitTextToSize(line, W - 2 * M - 7);
    if (y + lines.length * 4.2 > H - 18) {
      doc.addPage();
      y = 22;
    }
    doc.setTextColor(...SOFT);
    doc.text(`${i + 1}.`, M, y);
    doc.setTextColor(...INK);
    doc.text(lines, M + 7, y);
    y += lines.length * 4.2 + 1.2;
  });

  // ---- 5. Sign-off
  y += 16;
  if (y + 14 > H - 16) {
    doc.addPage();
    y = 34;
  }
  const colW = (W - 2 * M - 24) / 2;
  ([[`For ${company.name}`, r.preparedBy.name, "Authorised signatory"], ["Accepted by vendor", "", "Seal and signature, date"]] as const).forEach(([head, name, under], c) => {
    const x = M + c * (colW + 24);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    doc.text(t(head), x, y - 12);
    if (name) {
      doc.setFont("helvetica", "normal");
      doc.text(t(name), x, y - 1.5);
    }
    doc.setDrawColor(...SOFT);
    doc.setLineWidth(0.3);
    doc.line(x, y, x + colW, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SOFT);
    doc.text(under, x, y + 4.5);
  });

  // ---- Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(M, H - 12, W - M, H - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...FAINT);
    doc.text(`${t(company.name)}  ·  ${r.rfqNo}  ·  Request for Quotation`, M, H - 7.5);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 7.5, { align: "right" });
  }
  return doc;
}
