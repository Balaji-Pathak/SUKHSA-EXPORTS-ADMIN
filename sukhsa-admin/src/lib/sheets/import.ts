import "server-only";
import ExcelJS from "exceljs";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type AttendanceRecord, type Employee } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { calculateDay, PayrollInputError } from "@/lib/payroll";
import { monthLabel } from "@/lib/dates";
import { buildMonth } from "@/lib/services/attendance";
import { getLock, STATUS_LABEL } from "@/lib/services/locks";
import { logChange } from "@/lib/services/audit";

/**
 * Import attendance from an Excel (.xlsx) or CSV file.
 *
 * Understands:
 *  1. Our individual sheets (and the old GateLog individual sheets): one employee per file,
 *     "Employee: EMP-001 · Name" above the table, a tab per month with Date / In Time / Out Time / Away.
 *  2. The import template / any flat list: an "Employee ID" column + Date / In Time / Out Time / Away.
 *
 * Rows without an In time are treated as absent and skipped; totals rows are ignored.
 * Import only ADDS or UPDATES days. It never deletes, and frozen payroll months are left untouched.
 */

type Raw = unknown;
export interface ImportEntry {
  employeeId: string;
  empCode: string;
  name: string;
  date: string;
  inTime: string;
  outTime: string;
  pausedMinutes: number;
  where: string; // "Sheet 2026-10, row 12"
}
export interface ImportIssue {
  where: string;
  message: string;
}
export interface ImportGroup {
  employeeId: string;
  empCode: string;
  name: string;
  month: string;
  label: string;
  days: number;
  newDays: number;
  changedDays: number;
  sameDays: number;
  blocked: string | null; // why this month can't be imported (frozen payroll)
  changes: { date: string; from: string | null; to: string }[];
}
export interface ImportPreview {
  file: string;
  sheetsRead: number;
  rowsRead: number;
  entries: number;
  groups: ImportGroup[];
  issues: ImportIssue[];
}

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10000;

// ---------- cell parsing ----------

export function text(v: Raw): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as { text?: string; result?: Raw; richText?: { text: string }[]; hyperlink?: string };
    if (o.richText) return o.richText.map((t) => t.text).join("");
    if (o.result !== undefined) return text(o.result);
    if (o.text !== undefined) return String(o.text);
  }
  return String(v).trim();
}

function unwrap(v: Raw): Raw {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as { result?: Raw };
    if (o.result !== undefined) return o.result;
  }
  return v;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Only real calendar dates (rejects 31/02, 2026-13-01, …). */
function realDate(iso: string | null): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 2000 && y <= 2100 ? iso : null;
}

/** Date in "YYYY-MM-DD" from an Excel date, an Excel serial number, ISO text, or Indian dd/mm/yyyy. */
export function parseDate(raw: Raw): string | null {
  return realDate(parseDateLoose(raw));
}

function parseDateLoose(raw: Raw): string | null {
  const v = unwrap(raw);
  if (v instanceof Date && !isNaN(+v)) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "number" && v > 30000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = text(v);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // dd/mm/yyyy (India)
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}

/** Time in "HH:MM" from "09:00", "9:00 AM", "05:30 PM", "17:30:00", an Excel time, or a day fraction. */
export function parseTime(raw: Raw): string | null {
  const v = unwrap(raw);
  if (v instanceof Date && !isNaN(+v)) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
  if (typeof v === "number" && v >= 0 && v < 1) {
    const mins = Math.round(v * 1440);
    return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
  }
  const s = text(v).toUpperCase().replace(/\s+/g, " ");
  if (!s) return null;
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(AM|PM)?$/.exec(s);
  if (!m) return null;
  let h = +m[1];
  const min = +m[2];
  if (m[3] === "PM" && h < 12) h += 12;
  if (m[3] === "AM" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

function minutes(raw: Raw): number {
  const s = text(unwrap(raw));
  if (!s) return 0;
  const n = Number(s.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

// ---------- reading files ----------

export interface Grid {
  name: string;
  rows: Raw[][];
}

function parseCsv(textIn: string): Raw[][] {
  const s = textIn.replace(/^﻿/, "");
  const rows: Raw[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

export async function readGrids(buf: Buffer, file: string): Promise<Grid[]> {
  if (buf.length > MAX_BYTES) throw new ApiError(400, "File is larger than 5 MB");
  if (/\.csv$/i.test(file)) return [{ name: file.replace(/\.csv$/i, ""), rows: parseCsv(buf.toString("utf8")) }];
  if (!/\.xlsx$/i.test(file)) throw new ApiError(400, "Upload an Excel .xlsx or a .csv file (in Google Sheets: File → Download → Microsoft Excel)");
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new ApiError(400, "This file could not be read as Excel. Save it as .xlsx and try again.");
  }
  const grids: Grid[] = [];
  book.eachSheet((ws) => {
    const rows: Raw[][] = [];
    ws.eachRow({ includeEmpty: true }, (row, n) => {
      const vals = (row.values as Raw[]).slice(1);
      rows[n - 1] = vals;
    });
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    grids.push({ name: ws.name, rows });
  });
  return grids;
}

// ---------- understanding the sheets ----------

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS: Record<string, string[]> = {
  date: ["date"],
  in: ["intime", "in", "timein", "checkin"],
  out: ["outtime", "out", "timeout", "checkout"],
  away: ["awaymins", "away", "awaym", "pausedmins", "paused", "pausedminutes", "awayminutes", "breakmins"],
  emp: ["employeeid", "empcode", "employeecode", "empid", "code"],
};

function findHeader(rows: Raw[][]): { index: number; cols: Record<string, number> } | null {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = (rows[i] ?? []).map((c) => norm(text(c)));
    const at = (keys: string[]) => cells.findIndex((c) => keys.includes(c));
    const date = at(COLS.date);
    const inCol = at(COLS.in);
    if (date >= 0 && inCol >= 0) {
      return { index: i, cols: { date, in: inCol, out: at(COLS.out), away: at(COLS.away), emp: at(COLS.emp) } };
    }
  }
  return null;
}

export async function parseAttendanceFile(buf: Buffer, file: string) {
  return parseGrids(await readGrids(buf, file), file);
}

type Parsed = Awaited<ReturnType<typeof parseGrids>>;

/** Read attendance from sheet grids (an uploaded file's tabs, or a Google Sheet's tabs). */
export async function parseGrids(grids: Grid[], file: string) {
  const db = await getDb();
  const emps = await db.collection<Employee>(COLLECTIONS.employees).find({}, { projection: { empCode: 1, name: 1, active: 1 } }).toArray();
  const byCode = new Map<string, Employee>();
  for (const e of emps) {
    const k = e.empCode.toUpperCase();
    if (!byCode.has(k) || e.active) byCode.set(k, e as Employee); // prefer the active owner of a code
  }
  const findEmp = (code: string) => byCode.get(code.trim().toUpperCase()) ?? null;

  /** Employee for a whole sheet: "Employee: EMP-001 · Name", or any known code in the first rows / tab / file name. */
  const sheetEmployee = (g: Grid, upTo: number) => {
    for (let i = 0; i < upTo; i++) {
      for (const c of g.rows[i] ?? []) {
        const s = text(c);
        // "Employee: EMP-001 · Ramu Ram" — the code may itself contain "-", so split on " · " / " | " only.
        const m = /employee\s*:\s*(.+?)\s+[·|]\s/i.exec(s);
        if (m && findEmp(m[1])) return findEmp(m[1]);
        for (const token of s.split(/[\s·|,]+/)) if (token.length >= 3 && findEmp(token)) return findEmp(token);
      }
    }
    for (const token of `${g.name} ${file}`.split(/[\s·|,_]+/)) if (token.length >= 3 && findEmp(token)) return findEmp(token);
    return null;
  };

  const entries = new Map<string, ImportEntry>();
  const issues: ImportIssue[] = [];
  let rowsRead = 0;
  let sheetsRead = 0;

  for (const g of grids) {
    if (/^(summary|employees|instructions|how to|example|pf-esi|payroll|totals|all employees|permanent$|temporary$)/i.test(g.name)) continue;
    const h = findHeader(g.rows);
    if (!h) continue;
    sheetsRead++;
    const fixed = h.cols.emp < 0 ? sheetEmployee(g, h.index) : null;
    if (h.cols.emp < 0 && !fixed) {
      issues.push({ where: `Sheet "${g.name}"`, message: "Could not tell which employee this sheet belongs to. Add an \"Employee ID\" column, or the line \"Employee: EMP-001 · Name\" above the table." });
      continue;
    }
    for (let i = h.index + 1; i < g.rows.length; i++) {
      const r = g.rows[i] ?? [];
      const first = text(r[0]);
      if (/^(total|less|net payable|all months|in-hand)/i.test(first)) continue;
      if (!r.some((c) => text(c))) continue;
      if (++rowsRead > MAX_ROWS) throw new ApiError(400, `Too many rows (over ${MAX_ROWS}). Split the file.`);
      const where = `Sheet "${g.name}", row ${i + 1}`;
      const date = parseDate(r[h.cols.date]);
      if (!date) {
        issues.push({ where, message: `"${text(r[h.cols.date])}" is not a date (use YYYY-MM-DD or DD/MM/YYYY)` });
        continue;
      }
      const inRaw = text(r[h.cols.in]);
      if (!inRaw || /^(off|absent|a|-|—)$/i.test(inRaw)) continue; // absent day
      const inTime = parseTime(r[h.cols.in]);
      const outTime = h.cols.out >= 0 ? parseTime(r[h.cols.out]) : null;
      if (!inTime) {
        issues.push({ where, message: `In time "${inRaw}" is not a time (use 09:00 or 9:00 AM)` });
        continue;
      }
      if (!outTime) {
        issues.push({ where, message: `${date}: no Out time, so this day was skipped` });
        continue;
      }
      const emp = fixed ?? findEmp(text(r[h.cols.emp]));
      if (!emp) {
        issues.push({ where, message: `Employee "${text(r[h.cols.emp])}" was not found` });
        continue;
      }
      try {
        calculateDay({ date, inTime, outTime, pausedSeconds: (h.cols.away >= 0 ? minutes(r[h.cols.away]) : 0) * 60 });
      } catch (e) {
        if (e instanceof PayrollInputError) {
          issues.push({ where, message: e.message });
          continue;
        }
        throw e;
      }
      const key = `${emp._id}|${date}`;
      if (entries.has(key)) issues.push({ where, message: `${emp.empCode} ${date} appears more than once; the last row is used` });
      entries.set(key, {
        employeeId: emp._id,
        empCode: emp.empCode,
        name: emp.name,
        date,
        inTime,
        outTime,
        pausedMinutes: h.cols.away >= 0 ? minutes(r[h.cols.away]) : 0,
        where,
      });
    }
  }
  if (!sheetsRead) {
    throw new ApiError(400, 'No attendance table found. The sheet needs a header row with "Date", "In Time" and "Out Time" (download the template to see the layout).');
  }
  return { entries: [...entries.values()], issues, rowsRead, sheetsRead };
}

/** Compare the file with what is saved, per employee and month. */
export async function previewImport(buf: Buffer, file: string): Promise<ImportPreview> {
  return previewParsed(await parseAttendanceFile(buf, file), file);
}

export async function previewParsed(parsed: Parsed, file: string): Promise<ImportPreview> {
  const db = await getDb();
  const groups = new Map<string, ImportGroup & { _entries: ImportEntry[] }>();
  for (const e of parsed.entries) {
    const month = e.date.slice(0, 7);
    const k = `${e.employeeId}|${month}`;
    if (!groups.has(k)) {
      const lock = await getLock(month);
      groups.set(k, {
        employeeId: e.employeeId,
        empCode: e.empCode,
        name: e.name,
        month,
        label: monthLabel(month),
        days: 0,
        newDays: 0,
        changedDays: 0,
        sameDays: 0,
        blocked: lock ? `${monthLabel(month)} payroll is ${STATUS_LABEL[lock.status].toLowerCase()}` : null,
        changes: [],
        _entries: [],
      });
    }
    groups.get(k)!._entries.push(e);
  }
  for (const g of groups.values()) {
    const saved = new Map(
      (await db.collection<AttendanceRecord>(COLLECTIONS.attendance).find({ employeeId: g.employeeId, month: g.month }, { projection: { date: 1, inTime: 1, outTime: 1, pausedSeconds: 1 } }).toArray()).map((r) => [r.date, r]),
    );
    for (const e of g._entries) {
      g.days++;
      const s = saved.get(e.date);
      const to = `${e.inTime}–${e.outTime}${e.pausedMinutes ? ` (away ${e.pausedMinutes}m)` : ""}`;
      if (!s) {
        g.newDays++;
        g.changes.push({ date: e.date, from: null, to });
      } else if (s.inTime.padStart(5, "0") === e.inTime && (s.outTime ?? "").padStart(5, "0") === e.outTime && Math.round((s.pausedSeconds ?? 0) / 60) === e.pausedMinutes) {
        g.sameDays++;
      } else {
        g.changedDays++;
        g.changes.push({ date: e.date, from: `${s.inTime}–${s.outTime ?? "…"}${s.pausedSeconds ? ` (away ${Math.round(s.pausedSeconds / 60)}m)` : ""}`, to });
      }
    }
    g.changes.sort((a, b) => a.date.localeCompare(b.date));
  }
  const list = [...groups.values()]
    .sort((a, b) => a.empCode.localeCompare(b.empCode) || a.month.localeCompare(b.month))
    .map(({ _entries, ...g }) => g);
  return { file, sheetsRead: parsed.sheetsRead, rowsRead: parsed.rowsRead, entries: parsed.entries.length, groups: list, issues: parsed.issues };
}

/** Save the file's days (create or update only). Months with frozen payroll are skipped. */
export async function applyImport(buf: Buffer, file: string, actor: Actor) {
  return applyParsed(await parseAttendanceFile(buf, file), file, actor);
}

export async function applyParsed(parsed: Parsed, file: string, actor: Actor) {
  const groups = new Map<string, ImportEntry[]>();
  for (const e of parsed.entries) {
    const k = `${e.employeeId}|${e.date.slice(0, 7)}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  const skipped: string[] = [];
  for (const [k, list] of groups) {
    const [employeeId, month] = k.split("|");
    if (await getLock(month)) {
      skipped.push(`${list[0].empCode} ${monthLabel(month)} (payroll frozen)`);
      continue;
    }
    const res = await buildMonth(
      employeeId,
      { month, days: list.map((e) => ({ date: e.date, inTime: e.inTime, outTime: e.outTime, pausedMinutes: e.pausedMinutes })), removeDates: [] },
      actor,
    );
    created += res.created;
    updated += res.updated;
    unchanged += res.unchanged;
  }
  await logChange(actor, {
    action: "attendance.import",
    entity: "attendance",
    entityId: file.slice(0, 120),
    reason: `Imported ${file}`,
    changes: { "days added": { from: null, to: created }, "days changed": { from: null, to: updated }, "months skipped": { from: null, to: skipped.length } },
  });
  return { created, updated, unchanged, skipped, issues: parsed.issues.length };
}
