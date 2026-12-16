/**
 * A salary slip as a one-page PDF (A4), built in the browser when its eye or download icon is clicked (jsPDF is loaded
 * only then). Same layout as the company's sample payslip: header, employee details, Salary | Deductions, net payout,
 * and the "system generated" line. Anything not known prints as "-".
 */
import { jsPDF } from "jspdf";
import type { Company } from "./company";
import type { PdfLogo } from "./orders/order-pdf";
import { rupeesInWords, type SalarySlip } from "./salary-slip";

const X = 17; // left edge (mm)
const W = 176; // table width
const ROW = 5.4;
const PAD = 0.9;
const SLATE: [number, number, number] = [68, 84, 106];
// Column edges, in the sample's proportions
const C1 = X + W * 0.2335;
const MID = X + W * 0.495;
const C3 = X + W * 0.6345; // details: label | value
const C4 = X + W * 0.839; // deductions: label | amount
const END = X + W;
const PT = 25.4 / 72; // mm per point

const dash = (s: string | null | undefined) => s?.trim() || "-";
const money = (n: number) => (n ? n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-");
/** "2024-12-09" -> "9-Dec-2024" */
const doj = (d: string | undefined) => {
  if (!d) return "-";
  const [y, m, day] = d.split("-").map(Number);
  return `${day}-${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]}-${y}`;
};
/** The built-in PDF fonts cover Latin text only (the rupee sign is drawn, see `text`). */
const latin = (s: string) => s.replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF₹]/g, "?");

export function buildSalarySlipPdf(s: SalarySlip, company: Company, logo?: PdfLogo | null) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  doc.setProperties({ title: `Payslip ${s.monthLabel} · ${s.empCode}`, subject: "Salary slip", author: company.name, creator: `${company.name} Admin Panel` });
  doc.setDrawColor(0);

  type Opt = { bold?: boolean; size?: number; align?: "left" | "center" | "right"; color?: [number, number, number] };

  /** One line of text inside x1..x2 with its baseline at y; shrinks to fit. "₹" isn't in the built-in fonts, so it is drawn. */
  const text = (raw: string, x1: number, x2: number, y: number, o: Opt = {}) => {
    const parts = latin(raw).split(/(₹)/).filter(Boolean);
    doc.setFont("helvetica", o.bold ? "bold" : "normal");
    doc.setTextColor(...(o.color ?? [0, 0, 0]));
    const rupeeW = (size: number) => size * PT * 0.56;
    const widthAt = (size: number) => {
      doc.setFontSize(size);
      return parts.reduce((w, p) => w + (p === "₹" ? rupeeW(size) : doc.getTextWidth(p)), 0);
    };
    let size = o.size ?? 10;
    const room = x2 - x1 - 2 * PAD;
    while (size > 6 && widthAt(size) > room) size -= 0.25;
    const w = widthAt(size);
    let x = o.align === "right" ? x2 - PAD - w : o.align === "center" ? (x1 + x2 - w) / 2 : x1 + PAD;
    for (const p of parts) {
      if (p === "₹") {
        // Rupee sign on an 18-unit cap height: two bars, the bowl and the leg.
        const k = (size * PT * 0.72) / 18;
        const top = y - 18 * k;
        doc.setLineWidth(size * PT * (o.bold ? 0.11 : 0.075));
        doc.line(x, top, x + 12 * k, top);
        doc.line(x, top + 5 * k, x + 12 * k, top + 5 * k);
        doc.lines([[3 * k, 0], [6.667 * k, 0, 6.667 * k, -10 * k, 0, -10 * k]], x, top + 10 * k);
        doc.line(x, top + 10 * k, x + 8.5 * k, y);
        x += rupeeW(size);
      } else {
        doc.text(p, x, y);
        x += doc.getTextWidth(p);
      }
    }
  };

  let y = 20;
  const base = () => y + ROW - 1.65; // baseline of the current row
  const thin = 0.35;
  const thick = 0.7;
  const h = (at: number, width: number, x1 = X, x2 = END) => {
    doc.setLineWidth(width);
    doc.line(x1, at, x2, at);
  };
  const v = (x: number, y1: number, y2: number, width = thin) => {
    doc.setLineWidth(width);
    doc.line(x, y1, x, y2);
  };
  /** Draw a row's column edges and bottom line, and move to the next row. */
  const endRow = (cols: number[], bottom = thin) => {
    for (const c of cols) v(c, y, y + ROW, c === MID ? thick : thin);
    h(y + ROW, bottom);
    y += ROW;
  };

  const top = y;
  h(y, thick);

  // ---- Header: logo left, company right
  const headH = 21;
  if (logo) {
    const lh = 18;
    doc.addImage(logo.data, "PNG", X + 5, y + 1.5, (lh * logo.width) / logo.height, lh, "company-logo", "FAST");
  }
  const headEnd = END - 5 + PAD; // the same 5 mm gap from the border as the logo
  text(company.name.toUpperCase(), MID - 25, headEnd, y + 7.5, { bold: true, size: 17, align: "right", color: SLATE });
  const address = company.slip?.address?.length ? company.slip.address : ["-"];
  address.slice(0, 2).forEach((line, i) => text(line, MID - 25, headEnd, y + 13 + i * 5.2, { bold: true, size: 11.5, align: "right", color: SLATE }));
  y += headH;
  h(y, thick);

  text(`Email ID: ${dash(company.slip?.email)}`, X, MID, base(), { align: "center" });
  text(`CIN: ${dash(company.slip?.cin)}`, MID, END, base(), { align: "center" });
  endRow([MID], thick);
  text(`Payslip for month - ${s.monthLabel}`, X, END, base(), { align: "center" });
  endRow([], thick);

  // ---- Employee details
  const d = s.details;
  const pair = (l1: string, v1: string, l2?: string, v2?: string, bottom = thin) => {
    text(l1, X, C1, base(), { bold: true });
    text(v1, C1, l2 ? MID : END, base());
    if (l2) {
      text(l2, MID, C3, base(), { bold: true });
      text(v2 ?? "-", C3, END, base());
    }
    endRow(l2 ? [C1, MID, C3] : [C1], bottom);
  };
  pair("Employee ID", s.empCode, "Emp Name", s.name.toUpperCase());
  pair("DOJ", doj(d?.doj), "Designation", dash(s.designation));
  pair("Official Email ID", "-", "IFSC", dash(d?.ifsc));
  pair("PF A/C No.", dash(d?.pfNo), "UAN", dash(d?.uan));
  pair("ESI A/C No.", dash(d?.esiNo), "PAN", dash(d?.pan));
  pair("Bank Name", dash(d?.bankName), "Bank A/C No.", dash(d?.bankAccount));
  pair("Total Working Days", String(s.workingDays), "Leaves", "-", thick);
  endRow([], thick); // empty row

  // ---- Salary | Deductions
  text("Salary ₹", X, MID, base(), { bold: true, align: "center" });
  text("Deductions ₹", MID, END, base(), { bold: true, align: "center" });
  endRow([MID], thick);
  const earn: [string, number][] = [["Basic", s.basic], ["HRA", s.hra], ["TA", s.ta], ["Special Allowance (SA)", s.sa], ["Other Hourly Pay", s.otherHourly]];
  if (s.contractPay) earn.push(["Contract Pay (Theka)", s.contractPay]);
  const cuts = s.pf + s.esi + s.tea + s.advance;
  const gross = s.net + cuts;
  const roundOff = Math.round((gross - s.gross) * 100) / 100;
  if (roundOff) earn.push(["Round Off", roundOff]);
  const cut: [string, number][] = [["Deductions on Leaves", 0], ["Deductions on Absent", 0], ["Deductions on TDS", 0], ["Deductions on Advance", s.advance], ["PF", s.pf], ["ESI", s.esi]];
  if (s.tea) cut.push(["Tea Expense", s.tea]);
  for (let i = 0; i < 8; i++) {
    for (const [cell, label, edge, end] of [[earn[i], X, C1, MID], [cut[i], MID, C4, END]] as const) {
      if (!cell) continue;
      text(cell[0], label, edge, base());
      text(money(cell[1]), edge, end - 1, base(), { align: "right" });
    }
    endRow([C1, MID, C4], i === 7 ? thick : thin);
  }
  text("Gross Salary", X, C1, base());
  text(money(gross), C1, MID - 1, base(), { bold: true, align: "right" });
  text("Gross Deductions", MID, C4, base());
  text(money(cuts), C4, END - 1, base(), { bold: true, align: "right" });
  endRow([C1, MID, C4]);
  text("Net Payout (Amt. ₹)", X, C1, base());
  text(money(s.net), C1, MID - 1, base(), { bold: true, align: "right" });
  endRow([C1, MID]);
  text("Net Payout in figure", X, C1, base());
  text(s.net ? `₹ ${rupeesInWords(s.net)}` : "-", C1, END, base());
  endRow([C1]);
  text("Total TDS current FY ₹", X, C1, base());
  text("-", C1, MID, base());
  endRow([C1, MID], thick);
  v(X, top, y, thick);
  v(END, top, y, thick);

  // ---- Footer box
  y += ROW;
  doc.setLineWidth(thick);
  doc.rect(X, y, W, ROW);
  text("This is system generated sheet. Hence no signature and company seal is required", X, END, base(), { align: "center" });

  return doc;
}
