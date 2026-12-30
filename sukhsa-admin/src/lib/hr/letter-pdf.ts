/**
 * An HR letter (or an exit's full & final summary) as a one-page A4 PDF, built in the browser (jsPDF is loaded only
 * when the PDF button is clicked). Letterhead: logo and company details from Settings, then the saved text.
 */
import { jsPDF } from "jspdf";
import type { PdfLogo } from "@/lib/orders/order-pdf";
import { BRAND, FAINT, INK, LINE, M, SOFT, t, type PdfCompany } from "@/lib/purchase/rfq-pdf";
import { longDate, type LetterText } from "./letters";

export interface PdfLetter {
  /** e.g. "HR-0001" (or "EX-0001" for a summary) */
  no: string;
  date: string;
  text: LetterText;
  /** Offer / warning letters: a line for the employee to sign */
  employeeSigns?: boolean;
  cancelled?: string | null;
}

export function buildLetterPdf(l: PdfLetter, company: PdfCompany, logo?: PdfLogo | null) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const R = W - M;
  doc.setProperties({ title: `${l.no} - ${t(l.text.subject)}`, subject: t(l.text.subject), author: company.name, creator: `${company.name} Admin Panel` });

  // Letterhead
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, W, 4, "F");
  let y: number;
  if (logo) {
    const h = 17;
    doc.addImage(logo.data, "PNG", M, 8, (h * logo.width) / logo.height, h, "company-logo", "FAST");
    y = 8;
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(...INK);
    doc.text(t(company.name), M, 17);
    y = 8;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(t(company.name), R, y + 4, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...SOFT);
  company.address.forEach((line, i) => doc.text(t(line), R, y + 9 + i * 4, { align: "right" }));
  y = Math.max(30, y + 9 + company.address.length * 4);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.4);
  doc.line(M, y, R, y);

  // Ref and date
  y += 8;
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  doc.text(`Ref: ${t(l.no)}`, M, y);
  doc.text(`Date: ${longDate(l.date)}`, R, y, { align: "right" });

  // To
  y += 9;
  if (l.text.to.length) {
    doc.setFont("helvetica", "bold");
    doc.text("To,", M, y);
    doc.setFont("helvetica", "normal");
    l.text.to.forEach((line, i) => doc.text(t(line), M, y + 5 + i * 4.8));
    y += 5 + l.text.to.length * 4.8 + 4;
  }

  // Subject
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`Subject: ${t(l.text.subject)}`, M, y);
  y += 9;

  // Body
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(t(l.text.greeting), M, y);
  y += 7;
  for (const p of l.text.paragraphs) {
    const lines = doc.splitTextToSize(t(p), R - M) as string[];
    doc.text(lines, M, y, { lineHeightFactor: 1.45 });
    y += lines.length * 5.1 + 3.5;
  }

  // Table (salary certificate, full & final)
  if (l.text.table?.length) {
    doc.setDrawColor(...LINE);
    for (const [i, [a, b]] of l.text.table.entries()) {
      const last = i === l.text.table.length - 1;
      doc.setFont("helvetica", last ? "bold" : "normal");
      doc.text(t(a), M + 2, y);
      doc.text(t(b), R - 2, y, { align: "right" });
      doc.line(M, y + 2, R, y + 2);
      y += 7;
    }
    y += 3;
  }

  // Signatures
  y = Math.max(y + 10, 225);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(`For ${t(company.name)}`, M, y);
  doc.setDrawColor(...SOFT);
  doc.line(M, y + 20, M + 60, y + 20);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT);
  doc.text("Authorised signatory", M, y + 25);
  if (l.employeeSigns) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...INK);
    doc.text("Received and accepted", R, y, { align: "right" });
    doc.line(R - 60, y + 20, R, y + 20);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SOFT);
    doc.text("Employee's signature and date", R, y + 25, { align: "right" });
  }

  // Footer
  doc.setFontSize(7.5);
  doc.setTextColor(...FAINT);
  doc.text(`${t(company.name)}  ·  ${t(l.no)}  ·  ${t(l.text.subject)}`, M, H - 7.5);

  if (l.cancelled) {
    doc.setTextColor(220, 38, 38);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(54);
    doc.text("CANCELLED", W / 2, H / 2, { align: "center", angle: 30 });
    doc.setFontSize(10);
    doc.text(t(`Cancelled: ${l.cancelled}`), W / 2, H / 2 + 22, { align: "center" });
  }
  return doc;
}
