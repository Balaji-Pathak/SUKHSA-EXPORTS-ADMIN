import "server-only";
import { after } from "next/server";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee, type User } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { gfetch, googleStatus } from "@/lib/services/google";
import { logChange } from "@/lib/services/audit";
import { productionCostWorkbook } from "./production-cost-sheet";
import { workLogWorkbook } from "./work-log-sheet";
import { thekaWorkbook } from "./theka-sheet";
import { individualWorkbook, megaWorkbook, monthAttendanceWorkbook, netPayrollWorkbook, payrollMonthWorkbook, sheetValue, type ColKind, type SheetTab, type Workbook } from "./layout";
import { monthLabel } from "@/lib/dates";
import { applyParsed, parseGrids, previewParsed, type Grid } from "./import";
import { saveBasics, type BasicsItem } from "@/lib/services/employees";
import { openSheetHref } from "@/lib/sheet-link";
import { COMPANY } from "@/lib/company";

/**
 * Writes the same workbooks as the Excel export into Google Sheets owned by the company account.
 *   Master sheets: one spreadsheet per category (Permanent / Temporary), a tab per month + Employees.
 *   Individual sheets: one spreadsheet per employee, Summary + a tab per month.
 * Spreadsheet ids live in settings._id="sheets" (masters) and employees.sheets.google* (individual).
 */

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
type Cat = "permanent" | "temporary";
interface SheetsDoc {
  _id: string;
  masters?: Partial<Record<Cat, { id: string; url: string; syncedAt: Date }>>;
  /** Month sheets: "attendance-permanent-2026-11", "attendance-temporary-2026-11", "payroll-2026-11", "payroll-summary-2026-11", "theka-2026-11", "production-cost-2026-12", "work-log-2026-12" */
  monthly?: Record<string, { id: string; url: string; syncedAt: Date }>;
}
interface SpreadsheetMeta {
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties: { title: string };
  sheets: { properties: { sheetId: number; title: string; index: number } }[];
}

const BRAND = { red: 0.059, green: 0.42, blue: 0.36 };
const BRAND_SOFT = { red: 0.863, green: 0.937, blue: 0.914 };
const ACCENT_SOFT = { red: 0.984, green: 0.937, blue: 0.839 };
const RED_SOFT = { red: 0.984, green: 0.922, blue: 0.922 };
const WHITE = { red: 1, green: 1, blue: 1 };
const GREY = { red: 0.42, green: 0.45, blue: 0.5 };

const FORMAT: Record<ColKind, { type: string; pattern: string } | null> = {
  text: null,
  int: { type: "NUMBER", pattern: "0" },
  hours: { type: "NUMBER", pattern: "0.00" },
  hm: { type: "TIME", pattern: "[h]:mm" },
  money: { type: "CURRENCY", pattern: '"₹"#,##0.00;-"₹"#,##0.00' },
  rupees: { type: "CURRENCY", pattern: '"₹"#,##0;-"₹"#,##0' },
  rate: { type: "CURRENCY", pattern: '"₹"#,##0.00' },
  qty: null,
};

/** Rows exactly as they appear in the sheet: title lines, a blank row, header, body, totals. */
function tabValues(tab: SheetTab): (string | number)[][] {
  const clean = (r: (string | number | null)[]) => r.map((v, i) => (v === null || v === undefined ? "" : (sheetValue(tab.columns[i]?.kind, v) as string | number)));
  return [...tab.title.map((t) => [t]), [], tab.columns.map((c) => c.header), ...tab.rows.map(clean), ...tab.footer.map((f) => clean(f.cells))];
}

async function getMeta(id: string): Promise<SpreadsheetMeta | null> {
  try {
    return await gfetch<SpreadsheetMeta>(`${SHEETS}/${id}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null; // deleted in Drive: make a new one
    throw e;
  }
}

/** Write a whole workbook into a spreadsheet (creating it if needed). Returns its id and link. */
async function writeWorkbook(wb: Workbook, existingId: string | null | undefined, shareWith: string[]): Promise<{ id: string; url: string; created: boolean; tabIds: Record<string, number> }> {
  let meta = existingId ? await getMeta(existingId) : null;
  const created = !meta;
  if (!meta) {
    // Google doesn't accept "en_IN"; en_GB gives Indian-style dd/mm/yyyy dates. Retry without a locale if refused.
    const create = (locale?: string) =>
      gfetch<SpreadsheetMeta>(SHEETS, {
        body: { properties: { title: wb.title, timeZone: "Asia/Kolkata", ...(locale ? { locale } : {}) }, sheets: [{ properties: { title: wb.tabs[0].name } }] },
      });
    try {
      meta = await create("en_GB");
    } catch (e) {
      if (!(e instanceof ApiError && /locale/i.test(e.message))) throw e;
      meta = await create();
    }
  }
  const id = meta.spreadsheetId;
  // Every sync (not only the first) makes sure each current Admin / CEO can open it.
  await ensureAccess(id, shareWith);

  // 1) make sure every tab exists; rename the file if the employee's name/code changed
  const have = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  const pre: unknown[] = wb.tabs.filter((t) => !have.has(t.name)).map((t) => ({ addSheet: { properties: { title: t.name } } }));
  if (meta.properties.title !== wb.title) pre.push({ updateSpreadsheetProperties: { properties: { title: wb.title }, fields: "title" } });
  if (pre.length) {
    const r = await gfetch<{ replies: { addSheet?: { properties: { sheetId: number; title: string } } }[] }>(`${SHEETS}/${id}:batchUpdate`, { body: { requests: pre } });
    for (const rep of r.replies) if (rep.addSheet) have.set(rep.addSheet.properties.title, rep.addSheet.properties.sheetId);
  }

  // 2) wipe old content + formatting of our tabs, then write all values in one call
  const wipe = wb.tabs.flatMap((t) => {
    const sheetId = have.get(t.name)!;
    return [
      { unmergeCells: { range: { sheetId } } },
      { updateCells: { range: { sheetId }, fields: "userEnteredValue,userEnteredFormat" } },
      { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 0 } }, fields: "gridProperties.frozenRowCount" } },
    ];
  });
  await gfetch(`${SHEETS}/${id}:batchUpdate`, { body: { requests: wipe } });
  await gfetch(`${SHEETS}/${id}/values:batchUpdate`, {
    body: { valueInputOption: "RAW", data: wb.tabs.map((t) => ({ range: `'${t.name.replace(/'/g, "''")}'!A1`, values: tabValues(t) })) },
  });

  // 3) formatting, tab order
  const fmt: unknown[] = [];
  wb.tabs.forEach((t, index) => {
    const sheetId = have.get(t.name)!;
    const ncol = t.columns.length;
    const headerRow = t.title.length + 1; // 0-based
    const bodyStart = headerRow + 1;
    const end = bodyStart + t.rows.length + t.footer.length;
    fmt.push({ updateSheetProperties: { properties: { sheetId, index, gridProperties: { frozenRowCount: headerRow + 1 } }, fields: "index,gridProperties.frozenRowCount" } });
    t.title.forEach((_, i) => {
      fmt.push({ mergeCells: { range: { sheetId, startRowIndex: i, endRowIndex: i + 1, startColumnIndex: 0, endColumnIndex: ncol }, mergeType: "MERGE_ALL" } });
      fmt.push({
        repeatCell: {
          range: { sheetId, startRowIndex: i, endRowIndex: i + 1 },
          cell: { userEnteredFormat: { textFormat: i === 0 ? { bold: true, fontSize: 13, foregroundColor: BRAND } : { fontSize: 9, foregroundColor: GREY } } },
          fields: "userEnteredFormat.textFormat",
        },
      });
    });
    fmt.push({
      repeatCell: {
        range: { sheetId, startRowIndex: headerRow, endRowIndex: headerRow + 1, startColumnIndex: 0, endColumnIndex: ncol },
        cell: { userEnteredFormat: { backgroundColor: BRAND, horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", wrapStrategy: "WRAP", textFormat: { bold: true, foregroundColor: WHITE } } },
        fields: "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)",
      },
    });
    t.columns.forEach((c, ci) => {
      fmt.push({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: ci, endIndex: ci + 1 }, properties: { pixelSize: t.print === "a4" ? c.width * 7 + 10 : Math.max(70, c.width * 8 + 12) }, fields: "pixelSize" } });
      const nf = FORMAT[c.kind];
      if (nf && end > bodyStart) {
        fmt.push({
          repeatCell: {
            range: { sheetId, startRowIndex: bodyStart, endRowIndex: end, startColumnIndex: ci, endColumnIndex: ci + 1 },
            cell: { userEnteredFormat: { numberFormat: nf, horizontalAlignment: "RIGHT" } },
            fields: "userEnteredFormat(numberFormat,horizontalAlignment)",
          },
        });
      }
    });
    for (const n of t.notes ?? [])
      fmt.push({
        repeatCell: {
          range: { sheetId, startRowIndex: bodyStart + n.row, endRowIndex: bodyStart + n.row + 1, startColumnIndex: n.col, endColumnIndex: n.col + 1 },
          cell: { userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: `"₹"#,##0.00" ${n.text}"` } } },
          fields: "userEnteredFormat.numberFormat",
        },
      });
    if (t.print === "a4") {
      // Google has no print settings in its API: sized so its default "Fit to width" on A4 portrait is one page.
      const height = Math.max(15, Math.min(24, Math.floor(950 / (end - bodyStart))));
      const rowHeight = (startIndex: number, endIndex: number, pixelSize: number) =>
        fmt.push({ updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex, endIndex }, properties: { pixelSize }, fields: "pixelSize" } });
      rowHeight(0, t.title.length, 28);
      rowHeight(t.title.length, headerRow, 8);
      rowHeight(headerRow, headerRow + 1, 36);
      rowHeight(bodyStart, end, height);
      if (height < 19) fmt.push({ repeatCell: { range: { sheetId, startRowIndex: bodyStart, endRowIndex: end }, cell: { userEnteredFormat: { textFormat: { fontSize: 8 } } }, fields: "userEnteredFormat.textFormat.fontSize" } });
    }
    t.footer.forEach((f, fi) => {
      const r = bodyStart + t.rows.length + fi;
      fmt.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: ncol },
          cell: { userEnteredFormat: { backgroundColor: f.style === "net" ? BRAND_SOFT : f.style === "less" ? RED_SOFT : ACCENT_SOFT, textFormat: { bold: true } } },
          fields: "userEnteredFormat(backgroundColor,textFormat.bold)",
        },
      });
    });
  });
  // remove Google's default "Sheet1" if it is still there and not one of ours
  const extra = have.get("Sheet1");
  if (extra !== undefined && !wb.tabs.some((t) => t.name === "Sheet1")) fmt.push({ deleteSheet: { sheetId: extra } });
  await gfetch(`${SHEETS}/${id}:batchUpdate`, { body: { requests: fmt } });

  return { id, url: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}/edit`, created, tabIds: Object.fromEntries(have) };
}

const DRIVE = "https://www.googleapis.com/drive/v3/files";

async function shareFile(fileId: string, email: string) {
  await gfetch(`${DRIVE}/${fileId}/permissions?sendNotificationEmail=false`, {
    body: { role: "writer", type: "user", emailAddress: email },
  });
}

/** Give edit access to any of these people who don't have it yet. A failure is logged, never blocks the sync. */
async function ensureAccess(fileId: string, emails: string[]) {
  if (!emails.length) return;
  try {
    const perms = (await gfetch<{ permissions?: Permission[] }>(`${DRIVE}/${fileId}/permissions?fields=permissions(id,type,role,emailAddress)`)).permissions ?? [];
    const has = new Set(perms.filter((p) => p.type === "user").map((p) => (p.emailAddress ?? "").toLowerCase()));
    for (const email of emails) {
      if (has.has(email.toLowerCase())) continue;
      await shareFile(fileId, email).catch((e) => console.error(`[sheets] could not share ${fileId} with ${email}:`, (e as Error).message));
    }
  } catch (e) {
    console.error(`[sheets] could not check access on ${fileId}:`, (e as Error).message);
  }
}

/**
 * Opening a sheet from the panel: the signed-in Admin / CEO gets edit access first (if they don't have it),
 * then the browser goes to Google. Only our own sheets are accepted. Never blocks opening.
 */
export async function grantOpenAccess(url: string, actor: Actor): Promise<string> {
  const id = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(url)?.[1];
  if (!id) throw new ApiError(400, "Not a Google Sheet link");
  const db = await getDb();
  const doc = await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" });
  const ours =
    Object.values(doc?.masters ?? {}).some((m) => m?.id === id) ||
    Object.values(doc?.monthly ?? {}).some((m) => m.id === id) ||
    (await db.collection(COLLECTIONS.employees).countDocuments({ "sheets.googleUrl": { $regex: `/d/${id}(/|$)` } })) > 0;
  if (!ours) throw new ApiError(404, "That sheet isn't one of the panel's sheets");
  const owner = (await connectedEmail())?.toLowerCase();
  if (actor.email && actor.email.toLowerCase() !== owner) await ensureAccess(id, [actor.email]);
  const gid = /[#&?]gid=(\d+)/.exec(url)?.[1];
  return `https://docs.google.com/spreadsheets/d/${id}/edit${gid ? `#gid=${gid}` : ""}`;
}

/**
 * After someone is added, removed, or their role changes: bring every sheet's access in line with the panel.
 * Does nothing if Google isn't connected. Never throws (the user change has already been saved).
 */
export async function syncSheetAccess(actor: Actor) {
  try {
    if (!(await googleStatus()).connected) return null;
    return await shareAll(actor);
  } catch (e) {
    console.error("[sheets] access sync after a user change failed:", (e as Error).message);
    return null;
  }
}

/** Admins and the CEO (they get edit access to every sheet the system creates). */
async function adminEmails(exclude?: string) {
  const db = await getDb();
  const users = await db.collection<User>(COLLECTIONS.users).find({ role: { $in: ["super_admin", "admin"] }, active: true }, { projection: { email: 1 } }).toArray();
  return users.map((u) => u.email!).filter((e) => e && e !== exclude);
}

async function connectedEmail() {
  const db = await getDb();
  return (await db.collection<{ _id: string; email?: string }>(COLLECTIONS.settings).findOne({ _id: "google" }))?.email;
}

// ---------- public ----------

export async function sheetsState() {
  const db = await getDb();
  const [doc, emps, ids] = await Promise.all([
    db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }),
    db.collection<Employee>(COLLECTIONS.employees).find({}, { projection: { empCode: 1, name: 1, active: 1, category: 1, sheets: 1 } }).sort({ empCode: 1 }).toArray(),
    db.collection(COLLECTIONS.attendance).distinct("employeeId"),
  ]);
  const withData = new Set(ids as string[]);
  return {
    masters: doc?.masters ?? {},
    employees: emps.map((e) => ({
      id: e._id,
      empCode: e.empCode,
      name: e.name,
      active: e.active,
      category: e.category,
      hasData: withData.has(e._id),
      url: (e.sheets as { googleUrl?: string } | undefined)?.googleUrl ?? null,
      syncedAt: (e.sheets as { googleSyncedAt?: Date } | undefined)?.googleSyncedAt ?? null,
    })),
  };
}

export interface BasicChange {
  employeeId: string;
  empCode: string;
  name: string;
  basicFrom: number;
  basicTo: number;
  fatherFrom: string;
  fatherTo: string;
}

/** Basic pay / father's name typed into the Permanent master's "Employees" tab, compared with the panel. */
async function basicsFromMaster(id: string) {
  const grids = await readSheetGrids(id);
  const tab = grids?.find((g) => g.name === "Employees");
  if (!tab) return { changes: [] as BasicChange[], items: [] as BasicsItem[], issues: [] as string[] };
  const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const h = tab.rows.findIndex((r) => r.some((c) => norm(c) === "employeeid"));
  if (h < 0) return { changes: [], items: [], issues: ['The "Employees" tab has no "Employee ID" header row.'] };
  const head = tab.rows[h].map(norm);
  const col = { code: head.indexOf("employeeid"), basic: head.findIndex((c) => c.startsWith("basicpay")), father: head.findIndex((c) => c.startsWith("fathersname")) };
  if (col.basic < 0) return { changes: [], items: [], issues: ['The "Employees" tab has no "Basic Pay / Month (₹)" column.'] };
  const db = await getDb();
  const emps = await db.collection<Employee>(COLLECTIONS.employees).find({ category: "permanent" }).toArray();
  const byCode = new Map<string, Employee>();
  for (const e of emps) if (!byCode.has(e.empCode) || e.active) byCode.set(e.empCode, e);
  const changes: BasicChange[] = [];
  const items: BasicsItem[] = [];
  const issues: string[] = [];
  for (let i = h + 1; i < tab.rows.length; i++) {
    const r = tab.rows[i] ?? [];
    const code = String(r[col.code] ?? "").trim().toUpperCase();
    if (!code) continue;
    const e = byCode.get(code);
    if (!e) continue; // temporary staff or unknown code: basic pay is only for permanent staff
    const raw = r[col.basic];
    const num = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[₹,\s]/g, "") || 0);
    if (!Number.isFinite(num) || num < 0 || num > 1000000) {
      issues.push(`Row ${i + 1} (${code}): "${raw}" is not a valid basic pay`);
      continue;
    }
    const basicTo = Math.round(num * 100) / 100;
    const fatherTo = col.father >= 0 ? String(r[col.father] ?? "").trim() : (e.fatherName ?? "");
    items.push({ employeeId: e._id, basicPay: basicTo, fatherName: fatherTo });
    if (basicTo !== (e.basicPay ?? 0) || fatherTo !== (e.fatherName ?? "")) {
      changes.push({ employeeId: e._id, empCode: e.empCode, name: e.name, basicFrom: e.basicPay ?? 0, basicTo, fatherFrom: e.fatherName ?? "", fatherTo });
    }
  }
  return { changes, items, issues };
}

/** Pull basic pay / father's name edited in the Permanent master sheet: preview, or save + rebuild the sheet. */
export async function pullBasics(mode: "preview" | "apply", actor: Actor) {
  const db = await getDb();
  const id = (await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }))?.masters?.permanent?.id;
  if (!id) throw new ApiError(404, "The Permanent master sheet hasn't been created yet. Use Sync everything first.");
  const found = await basicsFromMaster(id);
  if (mode === "preview") return { changes: found.changes, issues: found.issues };
  const changedIds = new Set(found.changes.map((c) => c.employeeId));
  const res = await saveBasics(found.items.filter((i) => changedIds.has(i.employeeId)), actor);
  await syncMaster("permanent", actor, { force: true });
  return { ...res, issues: found.issues };
}

export async function syncMaster(category: Cat, actor: Actor, opts: { force?: boolean } = {}) {
  const db = await getDb();
  const doc = await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" });
  // Don't overwrite basic pay someone typed into the Google sheet before it is pulled.
  const existing = doc?.masters?.[category]?.id;
  if (category === "permanent" && existing && !opts.force) {
    try {
      const pending = (await basicsFromMaster(existing)).changes.length;
      if (pending) return { skipped: true as const, pending, url: doc!.masters!.permanent!.url };
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  const wb = await megaWorkbook({ category });
  wb.title = `${COMPANY.name} – ${category === "permanent" ? "Permanent" : "Temporary"} – Master Attendance`;
  const res = await writeWorkbook(wb, doc?.masters?.[category]?.id, await adminEmails(await connectedEmail()));
  await db.collection<SheetsDoc>(COLLECTIONS.settings).updateOne({ _id: "sheets" }, { $set: { [`masters.${category}`]: { id: res.id, url: res.url, syncedAt: new Date() } } }, { upsert: true });
  await logChange(actor, { action: "sheets.sync", entity: "payroll", entityId: `master-${category}`, changes: { sheet: { from: null, to: wb.title }, tabs: { from: null, to: wb.tabs.length } } });
  return { skipped: false as const, ...res, title: wb.title, tabs: wb.tabs.length };
}

/** Every tab of a Google Sheet as raw cell values (dates/times as serial numbers, like Excel). */
async function readSheetGrids(id: string): Promise<Grid[] | null> {
  const meta = await getMeta(id);
  if (!meta) return null;
  const ranges = meta.sheets.map((t) => `ranges=${encodeURIComponent(`'${t.properties.title.replace(/'/g, "''")}'`)}`).join("&");
  const res = await gfetch<{ valueRanges?: { values?: unknown[][] }[] }>(
    `${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
  );
  return meta.sheets.map((t, i) => ({ name: t.properties.title, rows: res.valueRanges?.[i]?.values ?? [] }));
}

async function employeeSheetId(employeeId: string) {
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId });
  if (!emp) throw notFound("Employee");
  return { emp, id: (emp.sheets as { googleId?: string } | undefined)?.googleId ?? null };
}

/** Parse a Google Sheet's tabs, keeping only this employee's rows (anyone else's are reported, not imported). */
async function parseEmployeeGrids(grids: Grid[], employeeId: string, label: string) {
  const parsed = await parseGrids(grids, label);
  const foreign = parsed.entries.filter((e) => e.employeeId !== employeeId);
  parsed.entries = parsed.entries.filter((e) => e.employeeId === employeeId);
  for (const f of foreign) parsed.issues.push({ where: f.where, message: `${f.empCode} belongs to another employee, so this row was skipped` });
  return parsed;
}

/**
 * Read an employee's Google Sheet and compare it with the database (preview), or save the edits (apply).
 * After saving, the sheet is rebuilt so its totals and ₹ match the new times.
 */
export async function pullEmployee(employeeId: string, mode: "preview" | "apply", actor: Actor) {
  const { emp, id } = await employeeSheetId(employeeId);
  if (!id) throw new ApiError(404, `${emp.empCode} has no Google Sheet yet. Create it first.`);
  const grids = await readSheetGrids(id);
  if (!grids) throw new ApiError(404, `${emp.empCode}'s Google Sheet was deleted from Drive. Use Create to make a new one.`);
  const label = `Google Sheet ${emp.empCode} ${emp.name}`;
  const parsed = await parseEmployeeGrids(grids, employeeId, label);
  if (mode === "preview") return { ...(await previewParsed(parsed, label)), employeeId };
  const res = await applyParsed(parsed, label, actor);
  const synced = await syncEmployee(employeeId, actor, { force: true });
  return { ...res, url: synced.url };
}

/** Days edited in Google that are not in the database yet (0 if the sheet no longer reads as attendance). */
async function pendingEdits(employeeId: string, id: string) {
  try {
    const grids = await readSheetGrids(id);
    if (!grids) return 0;
    const parsed = await parseEmployeeGrids(grids, employeeId, employeeId);
    const p = await previewParsed(parsed, employeeId);
    return p.groups.filter((g) => !g.blocked).reduce((n, g) => n + g.newDays + g.changedDays, 0);
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return 0; // layout broken: rebuilding it is the fix
    throw e;
  }
}

/**
 * Rebuild an employee's sheet from the database. If an admin edited times in the Google Sheet and those
 * edits are not saved yet, nothing is overwritten unless force is set: { skipped: true, pending }.
 */
export async function syncEmployee(employeeId: string, actor: Actor, opts: { force?: boolean } = {}) {
  const db = await getDb();
  const { emp, id: prev } = await employeeSheetId(employeeId);
  if (prev && !opts.force) {
    const pending = await pendingEdits(employeeId, prev);
    if (pending) return { skipped: true as const, pending, empCode: emp.empCode, url: (emp.sheets as { googleUrl?: string }).googleUrl ?? "" };
  }
  const wb = await individualWorkbook(employeeId);
  const res = await writeWorkbook(wb, prev, await adminEmails(await connectedEmail()));
  await db.collection<Employee>(COLLECTIONS.employees).updateOne(
    { _id: employeeId },
    {
      $set: {
        "sheets.googleId": res.id,
        "sheets.googleUrl": res.url,
        "sheets.googleSyncedAt": new Date(),
        // month ("2026-10") -> tab id, so each month can be opened directly and "built" months are known
        "sheets.googleTabs": Object.fromEntries(Object.entries(res.tabIds).filter(([name]) => /^\d{4}-\d{2}$/.test(name))),
      } as never,
    },
  );
  if (res.created) await logChange(actor, { action: "sheets.sync", entity: "employee", entityId: employeeId, changes: { sheet: { from: null, to: wb.title } } });
  return { skipped: false as const, ...res, title: wb.title, tabs: wb.tabs.length };
}

/**
 * After a save (attendance, Fill attendance, Theka, tea, advance): rebuild the employee's Google Sheet in the background,
 * once the reply has been sent, so it always shows the panel's numbers. Only when the employee already has a sheet
 * and Google is connected; a sheet with edits typed in Google that aren't pulled yet is left alone (never overwritten).
 */
export function refreshEmployeeSheetLater(employeeIds: (string | null | undefined)[], actor: Actor) {
  const ids = [...new Set(employeeIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  after(async () => {
    if (!(await connectedEmail())) return;
    for (const id of ids) {
      try {
        const { id: sheetId } = await employeeSheetId(id);
        if (!sheetId) continue;
        const r = await syncEmployee(id, actor);
        if (r.skipped) console.info(`[sheets] ${id}: sheet not refreshed, it has ${r.pending} edit(s) to pull first`);
      } catch (e) {
        console.error(`[sheets] auto-refresh of ${id} failed:`, e);
      }
    }
  });
}

/**
 * After Theka work or a production cost entry is added, edited or deleted: rebuild that month's Google sheet in the
 * background, so it always shows the panel's entries. Only months whose sheet was built already, and only when Google is connected.
 */
export const refreshThekaSheetLater = (months: (string | null | undefined)[], actor: Actor) => refreshMonthSheetLater("theka", months, actor);
export const refreshProductionSheetLater = (months: (string | null | undefined)[], actor: Actor) => refreshMonthSheetLater("production-cost", months, actor);
export const refreshWorkLogSheetLater = (months: (string | null | undefined)[], actor: Actor) => refreshMonthSheetLater("work-log", months, actor);

function refreshMonthSheetLater(kind: "theka" | "production-cost" | "work-log", months: (string | null | undefined)[], actor: Actor) {
  const list = [...new Set(months.filter((x): x is string => !!x))];
  if (!list.length) return;
  after(async () => {
    for (const month of list) {
      try {
        if (!(await monthSheetId(kind, month)) || !(await connectedEmail())) continue;
        await syncMonthSheet(kind, month, actor);
      } catch (e) {
        console.error(`[sheets] auto-refresh of the ${month} ${kind} sheet failed:`, e);
      }
    }
  });
}

interface Permission {
  id: string;
  type: string;
  role: string;
  emailAddress?: string;
}

/**
 * Make access match the panel: every active Admin / CEO can edit every sheet, and nobody else can open them
 * (people who lost the Admin role, supervisors, "anyone with the link" are removed). The owner is never touched.
 */
export async function shareAll(actor: Actor) {
  const state = await sheetsState();
  const monthly = (await (await getDb()).collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }))?.monthly ?? {};
  const ids = [
    ...Object.values(state.masters).map((m) => m!.id),
    ...Object.values(monthly).map((m) => m.id),
    ...state.employees.filter((e) => e.url).map((e) => /\/d\/([^/]+)/.exec(e.url!)?.[1]).filter(Boolean),
  ] as string[];
  const owner = (await connectedEmail())?.toLowerCase();
  const emails = await adminEmails(owner);
  const allowed = new Set(emails.map((e) => e.toLowerCase()));
  let added = 0;
  let removed = 0;
  for (const id of ids) {
    let perms: Permission[];
    try {
      perms = (await gfetch<{ permissions?: Permission[] }>(`${DRIVE}/${id}/permissions?fields=permissions(id,type,role,emailAddress)`)).permissions ?? [];
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) continue; // deleted in Drive
      throw e;
    }
    const has = new Set(perms.filter((p) => p.type === "user").map((p) => (p.emailAddress ?? "").toLowerCase()));
    for (const email of emails) {
      if (has.has(email.toLowerCase())) continue;
      await shareFile(id, email);
      added++;
    }
    for (const p of perms) {
      const mail = (p.emailAddress ?? "").toLowerCase();
      if (p.role === "owner" || mail === owner) continue;
      if (p.type === "user" && allowed.has(mail)) continue;
      await gfetch(`${DRIVE}/${id}/permissions/${p.id}`, { method: "DELETE" });
      removed++;
    }
  }
  await logChange(actor, {
    action: "sheets.share",
    entity: "user",
    entityId: "google",
    changes: { sheets: { from: null, to: ids.length }, "access added": { from: null, to: added }, "access removed": { from: null, to: removed } },
  });
  return { sheets: ids.length, people: emails, added, removed };
}

// ---------- Month sheets: attendance per company list, the payroll and the Theka work of a month ----------

export type MonthSheetKind = "attendance-permanent" | "attendance-temporary" | "payroll" | "payroll-summary" | "theka" | "production-cost" | "work-log";
const monthKey = (kind: MonthSheetKind, month: string) => `${kind}-${month}`;

/** Links of a month's sheets (for the Attendance and Payroll pages). */
export async function monthSheets(month: string) {
  const db = await getDb();
  const monthly = (await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }))?.monthly ?? {};
  const pick = (kind: MonthSheetKind) => {
    const m = monthly[monthKey(kind, month)];
    return m ? { url: m.url, syncedAt: m.syncedAt } : null;
  };
  return { "attendance-permanent": pick("attendance-permanent"), "attendance-temporary": pick("attendance-temporary"), payroll: pick("payroll"), "payroll-summary": pick("payroll-summary"), theka: pick("theka"), "production-cost": pick("production-cost"), "work-log": pick("work-log") };
}

/** Parse a month attendance sheet: only that month and that company list count; anything else is reported. */
async function parseMonthGrids(grids: Grid[], month: string, category: Cat, label: string) {
  const db = await getDb();
  const ids = new Set((await db.collection<Employee>(COLLECTIONS.employees).find({ category }, { projection: { _id: 1 } }).toArray()).map((e) => e._id));
  const parsed = await parseGrids(grids, label);
  const keep = parsed.entries.filter((e) => e.date.slice(0, 7) === month && ids.has(e.employeeId));
  for (const e of parsed.entries) {
    if (keep.includes(e)) continue;
    parsed.issues.push({ where: e.where, message: e.date.slice(0, 7) !== month ? `${e.date} is not in ${monthLabel(month)}, so it was skipped` : `${e.empCode} is not in the ${category} list, so it was skipped` });
  }
  parsed.entries = keep;
  return parsed;
}

async function monthSheetId(kind: MonthSheetKind, month: string) {
  const db = await getDb();
  return (await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }))?.monthly?.[monthKey(kind, month)] ?? null;
}

/** Read edits typed into a month attendance Google Sheet: preview, or save them and rebuild the sheet. */
export async function pullMonthAttendance(month: string, category: Cat, mode: "preview" | "apply", actor: Actor) {
  const kind: MonthSheetKind = `attendance-${category}`;
  const sheet = await monthSheetId(kind, month);
  if (!sheet) throw new ApiError(404, `There is no ${category} attendance Google Sheet for ${monthLabel(month)} yet. Create it first.`);
  const grids = await readSheetGrids(sheet.id);
  if (!grids) throw new ApiError(404, "That Google Sheet was deleted from Drive. Use Create to make a new one.");
  const label = `Google Sheet ${category} attendance ${month}`;
  const parsed = await parseMonthGrids(grids, month, category, label);
  if (mode === "preview") return previewParsed(parsed, label);
  const res = await applyParsed(parsed, label, actor);
  const synced = await syncMonthSheet(kind, month, actor, { force: true });
  return { ...res, url: synced.url };
}

/**
 * Create or update a month sheet in Google. An attendance sheet with edits that are not pulled yet is not
 * overwritten unless force is set: { skipped: true, pending }.
 */
export async function syncMonthSheet(kind: MonthSheetKind, month: string, actor: Actor, opts: { force?: boolean } = {}) {
  const db = await getDb();
  const prev = await monthSheetId(kind, month);
  const category: Cat | null = kind === "attendance-permanent" ? "permanent" : kind === "attendance-temporary" ? "temporary" : null;
  if (prev && category && !opts.force) {
    try {
      const grids = await readSheetGrids(prev.id);
      if (grids) {
        const p = await previewParsed(await parseMonthGrids(grids, month, category, kind), kind);
        const pending = p.groups.filter((g) => !g.blocked).reduce((n, g) => n + g.newDays + g.changedDays, 0);
        if (pending) return { skipped: true as const, pending, url: prev.url };
      }
    } catch (e) {
      if (!(e instanceof ApiError && (e.status === 400 || e.status === 404))) throw e;
    }
  }
  const wb = category ? await monthAttendanceWorkbook(month, category) : kind === "payroll-summary" ? await netPayrollWorkbook(month) : kind === "theka" ? await thekaWorkbook(month) : kind === "production-cost" ? await productionCostWorkbook(month) : kind === "work-log" ? await workLogWorkbook(month) : await payrollMonthWorkbook(month);
  const res = await writeWorkbook(wb, prev?.id, await adminEmails(await connectedEmail()));
  await db.collection<SheetsDoc>(COLLECTIONS.settings).updateOne(
    { _id: "sheets" },
    { $set: { [`monthly.${monthKey(kind, month)}`]: { id: res.id, url: res.url, syncedAt: new Date() } } },
    { upsert: true },
  );
  if (res.created) await logChange(actor, { action: "sheets.sync", entity: category ? "attendance" : kind === "theka" ? "theka" : kind === "production-cost" ? "production" : kind === "work-log" ? "worklog" : "payroll", entityId: monthKey(kind, month), changes: { sheet: { from: null, to: wb.title } } });
  return { skipped: false as const, ...res, title: wb.title };
}
