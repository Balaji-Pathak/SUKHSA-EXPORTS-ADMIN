import "server-only";
import ExcelJS from "exceljs";
import { sheetValue, type ColKind, type Workbook } from "./layout";
import { COMPANY } from "@/lib/company";

const BRAND = "FF0F6B5C";
const BRAND_SOFT = "FFDCEFE9";
const ACCENT_SOFT = "FFFBEFD6";
const RED_SOFT = "FFFBEBEB";

const NUM_FMT: Record<ColKind, string | undefined> = {
  text: undefined,
  int: "0",
  hours: "0.00",
  hm: "[h]:mm",
  money: '"₹"#,##0.00;-"₹"#,##0.00',
  rupees: '"₹"#,##0;-"₹"#,##0',
  rate: '"₹"#,##0.00',
  qty: undefined,
};

/** Render a workbook definition as a real .xlsx file (styled header, frozen rows, number formats, totals). */
export async function workbookToXlsx(wb: Workbook): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = `${COMPANY.name} Admin`;
  book.created = new Date();
  book.title = wb.title;

  for (const tab of wb.tabs) {
    const ws = book.addWorksheet(tab.name.slice(0, 31), { properties: { defaultRowHeight: 18 } });
    const ncol = tab.columns.length;

    if (tab.print === "a4") {
      // One A4 portrait page, whatever the number of employees.
      ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, showGridLines: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
    }

    // Title block
    tab.title.forEach((line, i) => {
      const row = ws.addRow([line]);
      ws.mergeCells(row.number, 1, row.number, ncol);
      row.getCell(1).font = i === 0 ? { bold: true, size: 14, color: { argb: BRAND } } : { size: 10, color: { argb: "FF6B7280" } };
      row.height = i === 0 ? 22 : 16;
    });
    ws.addRow([]);

    // Header
    const header = ws.addRow(tab.columns.map((c) => c.header));
    header.height = tab.print === "a4" ? 34 : 22;
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    ws.views = [{ state: "frozen", ySplit: header.number, xSplit: 0 }];

    // Body
    for (const r of tab.rows) ws.addRow(r.map((v, i) => (v === null ? "" : sheetValue(tab.columns[i]?.kind, v))));

    // Totals
    for (const f of tab.footer) {
      const row = ws.addRow(f.cells.map((v, i) => (v === null ? "" : sheetValue(tab.columns[i]?.kind, v))));
      const fill = f.style === "net" ? BRAND_SOFT : f.style === "less" ? RED_SOFT : ACCENT_SOFT;
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        if (col > ncol) return;
        cell.font = { bold: true, color: f.style === "less" ? { argb: "FFB91C1C" } : undefined };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
        cell.border = { top: { style: "thin", color: { argb: "FFD1D5DB" } } };
      });
    }

    // Columns: width + number format (applied to body and totals only)
    const first = header.number + 1;
    tab.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = tab.print === "a4" ? c.width : Math.max(c.width, 8);
      const fmt = NUM_FMT[c.kind];
      if (c.kind !== "text") {
        for (let r = first; r <= ws.rowCount; r++) {
          const cell = ws.getRow(r).getCell(i + 1);
          if (fmt) cell.numFmt = fmt;
          cell.alignment = { horizontal: "right" };
        }
      }
    });
    for (const n of tab.notes ?? []) ws.getRow(first + n.row).getCell(n.col + 1).numFmt = `"₹"#,##0.00" ${n.text}"`;
    if (tab.rows.length) ws.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number + tab.rows.length, column: ncol } };
  }

  const out = await book.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

/** File-name-safe version of a title. */
export const fileName = (s: string) => s.replace(/[\\/:*?"<>|·–]+/g, "-").replace(/\s+/g, " ").replace(/-+/g, "-").trim();
