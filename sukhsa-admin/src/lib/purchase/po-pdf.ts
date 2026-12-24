/**
 * A Purchase Order as a PDF (A4), built in the browser like the RFQ PDF:
 *   1. Header: logo / company and address, "PURCHASE ORDER", PO no., date, RFQ reference
 *   2. Vendor (with GSTIN) and Deliver to (place, delivery date)
 *   3. Items: #, item code, description and spec, unit, quantity, rate, amount; subtotal, freight, GST, total
 *   4. Amount in words
 *   5. Terms: delivery, payment, invoice and quality terms, extra terms
 *   6. Sign-off: for the company (authorised signatory) and the vendor's acceptance
 * Every page: footer with the PO no. and "Page x of y".
 */
import { jsPDF } from "jspdf";
import { autoTable, type RowInput } from "jspdf-autotable";
import type { PdfLogo } from "@/lib/orders/order-pdf";
import { dateLabel, phoneLabel } from "./rfq";
import { rupeesInWords } from "./po";
import { BRAND, BRAND_SOFT, FAINT, INK, LINE, M, ROW, SOFT, qty, t, type PdfCompany } from "./rfq-pdf";

export interface PdfPo {
  poNo: string;
  /** null = a direct PO (no RFQ) */
  rfqNo: string | null;
  date: string;
  deliveryBy: string | null;
  deliveryPlace: string;
  paymentTerms: string | null;
  terms: string | null;
  /** null = no vendor chosen yet: the box is left to fill in */
  vendor: { name: string; code: string | null; contactPerson: string | null; phone: string; email: string | null; gstin: string | null; address: string | null; city: string | null } | null;
  items: { productCode: string | null; name: string; uom: string; quantity: number; rate: number; spec: string | null }[];
  gstPercent: number;
  freight: number;
  subtotal: number;
  gst: number;
  total: number;
  preparedBy: { name: string };
}

const rs = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function buildPoPdf(p: PdfPo, company: PdfCompany, logo?: PdfLogo | null) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  doc.setProperties({ title: `${p.poNo} - Purchase Order${p.vendor ? ` - ${t(p.vendor.name)}` : ""}`, subject: "Purchase Order", author: company.name, creator: `${company.name} Admin Panel` });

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
  doc.text("PURCHASE ORDER", W - M, 12, { align: "right" });
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(p.poNo, W - M, 19, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT);
  doc.text(`Date: ${dateLabel(p.date)}`, W - M, 24.5, { align: "right" });
  if (p.rfqNo) doc.text(`Ref: ${p.rfqNo}`, W - M, 29.5, { align: "right" });
  const lineY = Math.max(headerBottom, 30) + 4;
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(M, lineY, W - M, lineY);

  // ---- 2. Vendor / Deliver to
  const v = p.vendor;
  const to = !v ? ["Vendor name, phone and GSTIN:", "", "", ""] : [
    t(v.name),
    v.contactPerson ? `Attn: ${t(v.contactPerson)}` : "",
    [t(v.address), t(v.city)].filter(Boolean).join(", "),
    [`Ph: ${phoneLabel(v.phone)}`, t(v.email)].filter(Boolean).join("   "),
    v.gstin ? `GSTIN: ${v.gstin}` : "",
    v.code ? `Vendor code: ${v.code}` : "",
  ].filter(Boolean);
  const deliver = [t(p.deliveryPlace), `Delivery by: ${p.deliveryBy ? dateLabel(p.deliveryBy) : "At the earliest"}`, `Payment: ${p.paymentTerms ? t(p.paymentTerms) : "As agreed"}`];
  const half = (W - 2 * M) / 2;
  autoTable(doc, {
    startY: lineY + 4,
    margin: { left: M, right: M },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2.6, valign: "top", overflow: "linebreak" },
    headStyles: { fillColor: BRAND_SOFT, textColor: BRAND, fontStyle: "bold", fontSize: 8.5 },
    columnStyles: { 0: { cellWidth: half }, 1: { cellWidth: half } },
    head: [["VENDOR", "DELIVER TO"]],
    body: [[{ content: to.join("\n"), styles: v ? {} : { fontStyle: "italic", textColor: FAINT } }, deliver.join("\n")]],
  });

  // ---- Intro
  let y = lastY() + 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  const intro = doc.splitTextToSize(p.rfqNo ? `Dear Sir / Madam,\nWith reference to your quotation against our ${p.rfqNo}, please supply the following items as per the rates and terms below.` : "Dear Sir / Madam,\nPlease supply the following items as per the rates and terms below.", W - 2 * M);
  doc.text(intro, M, y);
  y += intro.length * 4.4 + 2;

  // ---- 3. Items
  const right = (content: string, bold = false) => ({ content, styles: { halign: "right" as const, fontStyle: bold ? ("bold" as const) : ("normal" as const) } });
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M, top: 16, bottom: 18 },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2.4, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: ROW },
    columnStyles: {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: 22 },
      3: { cellWidth: 13, halign: "center" },
      4: { cellWidth: 18, halign: "right" },
      5: { cellWidth: 24, halign: "right" },
      6: { cellWidth: 28, halign: "right", fontStyle: "bold" },
    },
    head: [["#", "Item code", "Description / specification", "Unit", "Qty", "Rate (Rs.)", "Amount (Rs.)"]],
    body: p.items.map((it, i) => [String(i + 1), it.productCode ?? "-", `${t(it.name)}${it.spec ? `\n${t(it.spec)}` : ""}`, t(it.uom), qty(it.quantity), rs(it.rate), rs(Math.round(it.rate * it.quantity * 100) / 100)]) as RowInput[],
    foot: [
      [{ content: "Subtotal", colSpan: 6, styles: { halign: "right" } }, right(rs(p.subtotal))],
      [{ content: "Freight / delivery charges", colSpan: 6, styles: { halign: "right" } }, right(p.freight ? rs(p.freight) : "Free")],
      [{ content: `GST @ ${p.gstPercent}%`, colSpan: 6, styles: { halign: "right" } }, right(rs(p.gst))],
      [{ content: "TOTAL (Rs.)", colSpan: 6, styles: { halign: "right", fillColor: BRAND_SOFT, textColor: BRAND } }, { content: rs(p.total), styles: { halign: "right", fillColor: BRAND_SOFT, textColor: BRAND, fontSize: 10.5 } }],
    ] as RowInput[],
    footStyles: { fillColor: [255, 255, 255], textColor: INK, fontStyle: "bold" },
  });

  // ---- 4. Amount in words
  y = lastY() + 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT);
  const words = doc.splitTextToSize(`Amount in words: ${rupeesInWords(p.total)}`, W - 2 * M);
  doc.text(words, M, y);
  y += words.length * 4.2 + 5;

  // ---- 5. Terms
  const terms = [
    p.deliveryBy ? `Deliver the goods by ${dateLabel(p.deliveryBy)} to the address above.` : "Deliver the goods at the earliest to the address above.",
    p.paymentTerms ? `Payment: ${t(p.paymentTerms)}.` : "Payment as agreed in your quotation.",
    `Quote ${p.poNo} on your invoice and delivery challan. Send the tax invoice with GSTIN and HSN codes.`,
    "Rates are firm for this order. Freight and GST are as shown above; nothing else will be paid.",
    "Goods must match the description and specification. Rejected goods will be returned at your cost.",
    "Please confirm receipt of this order on WhatsApp or email.",
    ...(p.terms ? t(p.terms).split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : []),
  ];
  if (y + 12 > H - 18) {
    doc.addPage();
    y = 22;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...BRAND);
  doc.text("Terms and conditions", M, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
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

  // ---- 6. Sign-off
  y += 16;
  if (y + 14 > H - 16) {
    doc.addPage();
    y = 34;
  }
  const colW = (W - 2 * M - 24) / 2;
  ([[`For ${company.name}`, p.preparedBy.name, "Authorised signatory"], ["Accepted by vendor", "", "Seal and signature, date"]] as const).forEach(([head, name, under], c) => {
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
  for (let n = 1; n <= pages; n++) {
    doc.setPage(n);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(M, H - 12, W - M, H - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...FAINT);
    doc.text(`${t(company.name)}  ·  ${p.poNo}  ·  Purchase Order`, M, H - 7.5);
    doc.text(`Page ${n} of ${pages}`, W - M, H - 7.5, { align: "right" });
  }
  return doc;
}
