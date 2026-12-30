/**
 * An order as a PDF (A4), built in the browser when "Export PDF" is clicked (jsPDF is loaded only then).
 * Laid out like a sales order / production job sheet, so it works both for the customer and on the factory floor:
 *   1. Header: company, "ORDER SHEET", order no. and date
 *   2. Order details: address, email, how it came in, products, total quantity, next delivery, status
 *   3. Products at a glance: one row per product (model, size, qty, brand, color, delivery, status) + total
 *   4. Spares: the loose parts wanted with the order (only when there are any)
 *   5. Product specifications: a block per product with every spec, special requirements and the note
 *   6. Sign-off: Prepared by / Approved by (with the names, when known)
 * Every page: footer with the order no., when it was generated, and "Page x of y".
 * Margins: 32 mm on the left (room for punching and ring binding), 8 mm on the right.
 * File name: "<address>_<order date DD-MM-YYYY>.pdf", e.g. "Ganganagar_03-12-2026.pdf".
 */
import { fmtKg, kg, lineWeight } from "./stone";
import { jsPDF } from "jspdf";
import { autoTable, type RowInput } from "jspdf-autotable";
import { SPARE_OTHER, SPARE_PARTS, SPARE_STONE, ddmmyyyy, isSimple, variantLabel, type Replacement, type Spare } from "./fields";
import { todayIST } from "@/lib/dates";
import { personLabel, preparedLabel } from "./approval";

/** "568.4" (kg, no unit: the column says kg) */
const kgText = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export interface PdfOrderItem {
  size: string;
  variant?: string | null;
  glass?: string | null;
  tapa?: string | null;
  millSize?: string | null;
  modelCode?: string | null;
  specialRequirements?: string | null;
  quantity: number;
  plate: string;
  angle: string;
  color: string;
  khuta: string;
  pulley: string;
  belt: string;
  handi: string;
  brand: string;
  hoper: string;
  shaft: string;
  stone: string;
  expectedDelivery: string;
  note: string;
  spares?: Spare[] | null;
  replacements?: Replacement[] | null;
  /** Stone orders (Sarvottam) */
  productName?: string | null;
  pairProductId?: string | null;
  stoneType?: string | null;
  packing?: string | null;
  /** Stone orders: kg per piece (a pair: Jaam + Runner) */
  weightEach?: number | null;
  delivered: boolean;
  deliveredAt: string | null;
}
export interface PdfOrder {
  orderNo: string;
  address: string;
  email: string;
  source: "form" | "panel";
  submittedBy: string | null;
  preparedBy?: { name: string; role: string } | null;
  approval?: { status: "pending" | "approved"; by: { name: string; role: string } | null; at: string | null } | null;
  createdAt: string;
  nextDelivery: string | null;
  items: PdfOrderItem[];
}

// The app's colours (light theme), as RGB
const BRAND: [number, number, number] = [15, 107, 92];
const BRAND_SOFT: [number, number, number] = [220, 239, 233];
const AMBER: [number, number, number] = [217, 142, 4];
const AMBER_SOFT: [number, number, number] = [251, 239, 214];
const INK: [number, number, number] = [15, 27, 45];
const SOFT: [number, number, number] = [74, 85, 104];
const FAINT: [number, number, number] = [138, 147, 163];
const LINE: [number, number, number] = [227, 224, 216];
const ROW: [number, number, number] = [248, 247, 243];
const RED: [number, number, number] = [200, 30, 30];

/** Page margins (mm). The left one is wider: printed orders are punched and ring-bound on the left. */
const ML = 32;
const MR = 8;

/** The order date (India time) as DD-MM-YYYY. */
const orderDate = (iso: string) => {
  const d = new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" });
  return d.replace(/\//g, "-");
};

/** "Ganganagar" + order date -> "Ganganagar_03-12-2026.pdf" (characters Windows doesn't allow in names are removed). */
export function orderPdfName(o: Pick<PdfOrder, "address" | "createdAt">) {
  const place = o.address.replace(/[\\/:*?"<>|\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Order";
  return `${place}_${orderDate(o.createdAt)}.pdf`;
}

/** The built-in PDF fonts cover Latin text only: curly quotes and dashes become plain ones; anything else unknown becomes "?". */
const t = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");

const modelName = (it: PdfOrderItem) => it.productName || it.modelCode || [it.size, it.plate.replace(/\s+/g, ""), it.variant].filter(Boolean).join(" ");
const statusOf = (it: PdfOrderItem, today: string) => (it.delivered ? "Delivered" : it.expectedDelivery < today ? "Overdue" : it.expectedDelivery === today ? "Due today" : "Pending");

/** Build the PDF and download it as "<address>_<order date>.pdf". */
export function downloadOrderPdf(o: PdfOrder, company: string, logo?: PdfLogo | null) {
  buildOrderPdf(o, company, logo).save(orderPdfName(o));
}

/** The company logo (PNG bytes and its pixel size), shown at the top left in place of the company name. */
export interface PdfLogo {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Build the PDF document. */
export function buildOrderPdf(o: PdfOrder, company: string, logo?: PdfLogo | null) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const today = todayIST();
  const qty = o.items.reduce((s, i) => s + i.quantity, 0);
  const delivered = o.items.filter((i) => i.delivered).length;
  // Stone orders: weight per line (kg per piece × quantity) and for the order
  const stones = o.items.some((i) => i.productName);
  const wt = (it: PdfOrderItem) => lineWeight(it.weightEach, it.quantity);
  const totalKg = kg(o.items.reduce((s, it) => s + (wt(it) ?? 0), 0));
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  doc.setProperties({ title: `${o.orderNo} · ${t(o.address)}`, subject: "Order sheet", author: company, creator: `${company} Admin Panel` });

  // ---- 1. Header
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 4, "F");
  if (logo) {
    // The logo already carries the company name and tagline: 19 mm tall, width kept in proportion.
    const h = 19;
    doc.addImage(logo.data, "PNG", ML, 6.5, (h * logo.width) / logo.height, h, "company-logo", "FAST");
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...INK);
    doc.text(t(company), ML, 17);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...FAINT);
    doc.text("Order sheet", ML, 22.5);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...BRAND);
  doc.text("ORDER", W - MR, 12.5, { align: "right" });
  doc.setFontSize(16);
  doc.setTextColor(...INK);
  doc.text(o.orderNo, W - MR, 19, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT);
  doc.text(`Order date: ${orderDate(o.createdAt).replace(/-/g, "/")}`, W - MR, 24, { align: "right" });
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  doc.line(ML, 28, W - MR, 28);

  // ---- 2. Order details (label / value pairs)
  const status = delivered === o.items.length ? "All products delivered" : delivered ? `${delivered} of ${o.items.length} products delivered` : "Pending";
  const label = (s: string) => ({ content: s, styles: { textColor: FAINT, fontStyle: "normal" as const } });
  autoTable(doc, {
    startY: 32,
    margin: { left: ML, right: MR },
    theme: "plain",
    styles: { font: "helvetica", fontSize: 9.5, textColor: INK, cellPadding: { top: 1.6, bottom: 1.6, left: 2.5, right: 2.5 }, fontStyle: "bold", overflow: "linebreak" },
    columnStyles: { 0: { cellWidth: 30 }, 2: { cellWidth: 30 } },
    body: [
      [label("Name & Address"), { content: t(o.address), colSpan: 3 }],
      [label("Order no."), o.orderNo, label("Order date"), orderDate(o.createdAt).replace(/-/g, "/")],
      [label("Email"), t(o.email) || "Not given", label("Received via"), o.source === "form" ? "Vendor order form" : `Entered by ${t(preparedLabel(o))}`],
      [label("Products"), String(o.items.length), label("Total quantity"), `${qty.toLocaleString("en-IN")} pcs${stones && totalKg > 0 ? ` · ${t(fmtKg(totalKg))}` : ""}`],
      [label("Next delivery"), o.nextDelivery ? ddmmyyyy(o.nextDelivery) : "-", label("Status"), status],
    ] as RowInput[],
    tableLineColor: LINE,
    tableLineWidth: 0.3,
    didParseCell: (d) => {
      if (d.row.index % 2 === 1) d.cell.styles.fillColor = ROW;
    },
  });

  // ---- 3. Products at a glance
  const heading = (text: string, y: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...BRAND);
    doc.text(text, ML, y);
    return y + 2.5;
  };
  autoTable(doc, {
    startY: heading("Products at a glance", lastY() + 9),
    margin: { left: ML, right: MR },
    theme: "grid",
    styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2, valign: "middle" },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: BRAND_SOFT, textColor: INK, fontStyle: "bold" },
    alternateRowStyles: { fillColor: ROW },
    columnStyles: { 0: { cellWidth: 9, halign: "center" }, 3: { halign: "right" } },
    head: [["#", stones ? "Product" : "Product / Model", "Size", "Qty", ...(stones ? [{ content: "Weight (kg)", styles: { halign: "right" as const } }] : []), "Brand", "Color", "Delivery", "Status"]],
    body: o.items.map((it, i) => [String(i + 1), t(modelName(it)), it.size, it.quantity.toLocaleString("en-IN"), ...(stones ? [{ content: wt(it) ? kgText(wt(it)!) : "-", styles: { halign: "right" as const } }] : []), t(it.brand), t(it.color), ddmmyyyy(it.expectedDelivery), statusOf(it, today)]),
    foot: [[{ content: "Total", colSpan: 3 }, { content: qty.toLocaleString("en-IN"), styles: { halign: "right" } }, ...(stones ? [{ content: totalKg > 0 ? kgText(totalKg) : "-", styles: { halign: "right" as const } }] : []), { content: `${o.items.length} product${o.items.length === 1 ? "" : "s"}`, colSpan: 4 }]],
    didParseCell: (d) => {
      if (d.section !== "body" || d.column.index !== (stones ? 8 : 7)) return;
      const v = String(d.cell.raw);
      d.cell.styles.fontStyle = "bold";
      d.cell.styles.textColor = v === "Delivered" ? BRAND : v === "Overdue" ? RED : v === "Due today" ? AMBER : SOFT;
    },
  });

  // ---- 4. Spares: loose parts wanted with the products, one row each, right under the products (only when the order has any)
  const spares = o.items.flatMap((it) => it.spares ?? []);
  // Stone orders (Sarvottam) list each spare / replacement stone with its brand, color and packing
  const stoneParts = o.items.some((it) => it.productName);
  if (spares.length) {
    let sy = lastY() + 10;
    if (sy + 30 > H - 18) {
      doc.addPage();
      sy = 22;
    }
    const spareQty = spares.reduce((a, s) => a + s.qty, 0);
    autoTable(doc, {
      startY: heading("Spares (loose parts with the order)", sy),
      margin: { left: ML, right: MR, top: 16, bottom: 18 },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2, valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: AMBER, textColor: [255, 255, 255], fontStyle: "bold" },
      footStyles: { fillColor: AMBER_SOFT, textColor: INK, fontStyle: "bold" },
      alternateRowStyles: { fillColor: ROW },
      ...(stoneParts
        ? {
            // Stone orders (Sarvottam): the stone with its brand, color and packing
            columnStyles: { 0: { cellWidth: 9, halign: "center" }, 2: { cellWidth: 28 }, 3: { cellWidth: 24 }, 4: { cellWidth: 22 }, 5: { halign: "right", cellWidth: 18, fontStyle: "bold" } },
            head: [["#", "Stone", "Brand", "Color", "Packing", { content: "Qty", styles: { halign: "right" } }]],
            body: spares.map((s, i) => [String(i + 1), { content: t(s.value), styles: { fontStyle: "bold" } }, t(s.brand ?? ""), t(s.color ?? ""), t(s.packing ?? ""), s.qty.toLocaleString("en-IN")]),
            foot: [[{ content: "Total", colSpan: 5 }, { content: spareQty.toLocaleString("en-IN"), styles: { halign: "right" } }]],
          }
        : {
            columnStyles: { 0: { cellWidth: 9, halign: "center" }, 1: { cellWidth: 40 }, 3: { cellWidth: 35 }, 4: { halign: "right", cellWidth: 22, fontStyle: "bold" } },
            head: [["#", "Part", "Option", "For size", { content: "Qty", styles: { halign: "right" } }]],
            body: spares.map((s, i) => [
              String(i + 1),
              s.part === SPARE_OTHER ? "Other" : (SPARE_PARTS.find((p) => p.key === s.part)?.label ?? s.part),
              { content: t(s.value), styles: { fontStyle: "bold" } },
              s.size || "Any",
              s.qty.toLocaleString("en-IN"),
            ]),
            foot: [[{ content: "Total", colSpan: 4 }, { content: spareQty.toLocaleString("en-IN"), styles: { halign: "right" } }]],
          }),
    });
  }

  // ---- 4b. Replacements: parts sent to replace faulty ones, with the reason (photos stay in the app; "Yes" shows there is one)
  const reps = o.items.flatMap((it) => it.replacements ?? []);
  if (reps.length) {
    let ry = lastY() + 10;
    if (ry + 30 > H - 18) {
      doc.addPage();
      ry = 22;
    }
    const repQty = reps.reduce((a, s) => a + s.qty, 0);
    autoTable(doc, {
      startY: heading("Replacements (parts sent to replace faulty ones)", ry),
      margin: { left: ML, right: MR, top: 16, bottom: 18 },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2, valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: AMBER, textColor: [255, 255, 255], fontStyle: "bold" },
      footStyles: { fillColor: AMBER_SOFT, textColor: INK, fontStyle: "bold" },
      alternateRowStyles: { fillColor: ROW },
      columnStyles: { 0: { cellWidth: 9, halign: "center" }, 1: { cellWidth: stoneParts ? 46 : 24 }, 2: { cellWidth: stoneParts ? 34 : 30 }, 3: { cellWidth: 18 }, 4: { halign: "right", cellWidth: 14, fontStyle: "bold" }, 6: { cellWidth: 14, halign: "center" } },
      head: [
        stoneParts
          ? ["#", "Stone", { content: "Brand, Color, Packing", colSpan: 2 }, { content: "Qty", styles: { halign: "right" } }, "Reason", "Photo"]
          : ["#", "Part", "Option", "For size", { content: "Qty", styles: { halign: "right" } }, "Reason", "Photo"],
      ],
      body: reps.map((r, i) =>
        r.part === SPARE_STONE
          ? [String(i + 1), { content: t(r.value), styles: { fontStyle: "bold" } }, { content: t([r.brand, r.color, r.packing].filter(Boolean).join(", ")), colSpan: 2 }, r.qty.toLocaleString("en-IN"), r.reason ? t(r.reason) : "-", r.photoId ? "Yes" : "-"]
          : [
              String(i + 1),
              r.part === SPARE_OTHER ? "Other" : (SPARE_PARTS.find((p) => p.key === r.part)?.label ?? r.part),
              { content: t(r.value), styles: { fontStyle: "bold" } },
              r.size || "Any",
              r.qty.toLocaleString("en-IN"),
              r.reason ? t(r.reason) : "-",
              r.photoId ? "Yes" : "-",
            ],
      ),
      foot: [[{ content: "Total", colSpan: 4 }, { content: repQty.toLocaleString("en-IN"), styles: { halign: "right" } }, { content: "", colSpan: 2 }]],
    });
  }

  // ---- 5. Product specifications: one block per product (moved to the next page whole when it doesn't fit)
  let y = lastY() + 10;
  if (y + 30 > H - 18) {
    doc.addPage();
    y = 22;
  }
  y = heading("Product specifications", y);
  o.items.forEach((it, i) => {
    // (Size is in the block's title and the table above; 12 specs fill 4 rows of three)
    const specs: [string, string][] = it.productName
      ? [
          // Stone order line (Sarvottam)
          ["Type", it.stoneType ?? ""],
          ["Size", it.size],
          ["Variant", it.variant ?? ""],
          ["Brand", it.brand],
          ["Color", it.color],
          ["Packing", it.packing ?? ""],
          ...(it.pairProductId ? ([["Pieces", `${it.quantity.toLocaleString("en-IN")} Jaam + ${it.quantity.toLocaleString("en-IN")} Runner`]] as [string, string][]) : []),
          [`Weight per ${it.pairProductId ? "pair" : "piece"}`, it.weightEach ? fmtKg(it.weightEach) : "Not saved"],
          ["Total weight", wt(it) ? fmtKg(wt(it)!) : "-"],
        ]
      : isSimple(it.size)
        ? ([...(it.millSize ? [["Size in MM", it.millSize]] : []), ["Color", it.color], ["Brand", it.brand]] as [string, string][])
        : [
      ...(it.variant ? ([["Variant", variantLabel(it.variant)]] as [string, string][]) : []),
      ...(it.glass ? ([["Glass", it.glass]] as [string, string][]) : []),
      ["Plate", it.plate],
      ["Angle (Paya)", it.angle],
      ["Khuta", it.khuta],
      ["Pulley", it.pulley],
      ["Belt", it.belt],
      ["Handi", it.handi],
      ["Hoper", it.hoper],
      ["Shaft", it.shaft],
      ["Stone", it.stone],
      ...(it.tapa ? ([["Tapa", it.tapa]] as [string, string][]) : []),
      ["Color", it.color],
      ["Brand", it.brand],
    ];
    // three label / value pairs per row
    const rows: RowInput[] = [];
    for (let r = 0; r < specs.length; r += 3) {
      const row: RowInput = [];
      for (let c = 0; c < 3; c++) {
        const s = specs[r + c];
        row.push(s ? { content: s[0], styles: { textColor: SOFT, fontStyle: "bold", fillColor: ROW } } : "", s ? { content: t(s[1]), styles: { fontStyle: "bold" } } : "");
      }
      rows.push(row);
    }
    if (it.specialRequirements)
      rows.push([
        { content: "Special\nrequirements", styles: { textColor: AMBER, fontStyle: "bold", fontSize: 7.5, cellPadding: 1.5, fillColor: AMBER_SOFT } },
        { content: t(it.specialRequirements), colSpan: 5, styles: { fontStyle: "bold", fillColor: AMBER_SOFT } },
      ]);
    // Spares are listed in their own table below; here only a pointer, so they are not missed.
    if (it.spares?.length) {
      const n = it.spares.reduce((s, x) => s + x.qty, 0);
      rows.push([
        { content: "Spares", styles: { textColor: AMBER, fontStyle: "bold", fillColor: AMBER_SOFT } },
        { content: `${it.spares.length} spare${it.spares.length === 1 ? "" : "s"} · ${n.toLocaleString("en-IN")} pcs  -  see the Spares table above`, colSpan: 5, styles: { fontStyle: "bold", fillColor: AMBER_SOFT } },
      ]);
    }
    if (it.replacements?.length) {
      const n = it.replacements.reduce((s, x) => s + x.qty, 0);
      rows.push([
        { content: "Replacements", styles: { textColor: AMBER, fontStyle: "bold", fontSize: 7.5, cellPadding: 1.5, fillColor: AMBER_SOFT } },
        { content: `${it.replacements.length} replacement${it.replacements.length === 1 ? "" : "s"} · ${n.toLocaleString("en-IN")} pcs  -  see the Replacements table above`, colSpan: 5, styles: { fontStyle: "bold", fillColor: AMBER_SOFT } },
      ]);
    }
    // A filled note is highlighted like special requirements; an empty one stays light.
    const noteLabel = it.productName ? "Special note" : "Note";
    rows.push(
      it.note
        ? [
            { content: noteLabel, styles: { textColor: AMBER, fontStyle: "bold", fillColor: AMBER_SOFT } },
            { content: t(it.note), colSpan: 5, styles: { fontStyle: "bold", fillColor: AMBER_SOFT } },
          ]
        : [{ content: noteLabel, styles: { textColor: FAINT } }, { content: "No note", colSpan: 5, styles: { textColor: FAINT } }],
    );
    const when = it.delivered ? `Delivered${it.deliveredAt ? ` ${new Date(it.deliveredAt).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" })}` : ""}` : `Delivery ${ddmmyyyy(it.expectedDelivery)}`;
    autoTable(doc, {
      startY: y,
      margin: { left: ML, right: MR, top: 16, bottom: 18 },
      pageBreak: "avoid",
      theme: "grid",
      styles: { font: "helvetica", fontSize: 9, textColor: INK, lineColor: LINE, lineWidth: 0.25, cellPadding: 2, valign: "middle", overflow: "linebreak" },
      headStyles: { fillColor: BRAND_SOFT, textColor: INK, fontStyle: "bold", fontSize: 10 },
      columnStyles: { 0: { cellWidth: 23 }, 2: { cellWidth: 23 }, 4: { cellWidth: 23 } },
      head: [
        [
          { content: `Product ${i + 1}  ·  ${t(modelName(it))}`, colSpan: 4 },
          { content: `${it.quantity.toLocaleString("en-IN")} ${it.pairProductId ? "pairs" : "pcs"}  ·  ${when}`, colSpan: 2, styles: { halign: "right", textColor: it.delivered ? BRAND : INK } },
        ],
      ],
      body: rows,
    });
    y = lastY() + 6;
  });

  // ---- 6. Sign-off
  y += 12;
  if (y + 8 > H - 16) {
    doc.addPage();
    y = 30;
  }
  // The names sit just above the signature line; "Approved by" stays empty until an Admin or the CEO approves.
  const colW = (W - ML - MR - 24) / 2;
  const approved = o.approval?.status === "approved" ? personLabel(o.approval.by) : "";
  const approvedOn = o.approval?.status === "approved" && o.approval.at ? new Date(o.approval.at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }) : "";
  ([["Prepared by", preparedLabel(o), ""], ["Approved by", approved, approvedOn]] as const).forEach(([s, who, on], c) => {
    const x = ML + c * (colW + 24);
    if (who) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(...INK);
      doc.text(t(who), x, y - 2, { maxWidth: colW });
    }
    doc.setDrawColor(...FAINT);
    doc.setLineWidth(0.3);
    doc.line(x, y, x + colW, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SOFT);
    doc.text(on ? `${s} · ${on}` : s, x, y + 4.5);
  });

  // ---- Footer on every page
  const pages = doc.getNumberOfPages();
  const generated = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric", hour: "numeric", minute: "2-digit" });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.3);
    doc.line(ML, H - 12, W - MR, H - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...FAINT);
    doc.text(`${t(company)}  ·  ${o.orderNo}`, ML, H - 7.5);
    doc.text(`Generated ${generated}`, W / 2, H - 7.5, { align: "center" });
    doc.text(`Page ${p} of ${pages}`, W - MR, H - 7.5, { align: "right" });
  }

  return doc;
}
