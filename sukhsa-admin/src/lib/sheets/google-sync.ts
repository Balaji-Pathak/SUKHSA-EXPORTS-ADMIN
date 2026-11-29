import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee, type User } from "@/lib/schema";
import { ApiError, notFound, type Actor } from "@/lib/api/errors";
import { gfetch } from "@/lib/services/google";
import { logChange } from "@/lib/services/audit";
import { individualWorkbook, megaWorkbook, type ColKind, type SheetTab, type Workbook } from "./layout";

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
  money: { type: "CURRENCY", pattern: '"₹"#,##0.00;-"₹"#,##0.00' },
  rate: { type: "CURRENCY", pattern: '"₹"#,##0.00' },
};

/** Rows exactly as they appear in the sheet: title lines, a blank row, header, body, totals. */
function tabValues(tab: SheetTab): (string | number)[][] {
  const clean = (r: (string | number | null)[]) => r.map((v) => (v === null || v === undefined ? "" : v));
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
async function writeWorkbook(wb: Workbook, existingId: string | null | undefined, shareWith: string[]): Promise<{ id: string; url: string; created: boolean }> {
  let meta = existingId ? await getMeta(existingId) : null;
  const created = !meta;
  if (!meta) {
    meta = await gfetch<SpreadsheetMeta>(SHEETS, {
      body: { properties: { title: wb.title, locale: "en_IN", timeZone: "Asia/Kolkata" }, sheets: [{ properties: { title: wb.tabs[0].name } }] },
    });
    for (const email of shareWith) await shareFile(meta.spreadsheetId, email).catch(() => undefined);
  }
  const id = meta.spreadsheetId;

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
      fmt.push({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: ci, endIndex: ci + 1 }, properties: { pixelSize: Math.max(70, c.width * 8 + 12) }, fields: "pixelSize" } });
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
    t.footer.forEach((f, fi) => {
      const r = bodyStart + t.rows.length + fi;
      fmt.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: ncol },
          cell: { userEnteredFormat: { backgroundColor: f.style === "net" ? BRAND_SOFT : f.style === "less" ? RED_SOFT : ACCENT_SOFT, textFormat: { bold: true } } },
          fields: "userEnteredFormat(backgroundColor,textFormat)",
        },
      });
    });
  });
  // remove Google's default "Sheet1" if it is still there and not one of ours
  const extra = have.get("Sheet1");
  if (extra !== undefined && !wb.tabs.some((t) => t.name === "Sheet1")) fmt.push({ deleteSheet: { sheetId: extra } });
  await gfetch(`${SHEETS}/${id}:batchUpdate`, { body: { requests: fmt } });

  return { id, url: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}/edit`, created };
}

async function shareFile(fileId: string, email: string) {
  await gfetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions?sendNotificationEmail=false`, {
    body: { role: "writer", type: "user", emailAddress: email },
  });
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
  const [doc, emps] = await Promise.all([
    db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" }),
    db.collection<Employee>(COLLECTIONS.employees).find({}, { projection: { empCode: 1, name: 1, active: 1, category: 1, sheets: 1 } }).sort({ empCode: 1 }).toArray(),
  ]);
  const withData = new Set((await db.collection(COLLECTIONS.attendance).distinct("employeeId")) as string[]);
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

export async function syncMaster(category: Cat, actor: Actor) {
  const db = await getDb();
  const doc = await db.collection<SheetsDoc>(COLLECTIONS.settings).findOne({ _id: "sheets" });
  const wb = await megaWorkbook({ category });
  wb.title = `Sukhsa Exports – ${category === "permanent" ? "Permanent" : "Temporary"} – Master Attendance`;
  const res = await writeWorkbook(wb, doc?.masters?.[category]?.id, await adminEmails(await connectedEmail()));
  await db.collection<SheetsDoc>(COLLECTIONS.settings).updateOne({ _id: "sheets" }, { $set: { [`masters.${category}`]: { id: res.id, url: res.url, syncedAt: new Date() } } }, { upsert: true });
  await logChange(actor, { action: "sheets.sync", entity: "payroll", entityId: `master-${category}`, changes: { sheet: { from: null, to: wb.title }, tabs: { from: null, to: wb.tabs.length } } });
  return { ...res, title: wb.title, tabs: wb.tabs.length };
}

export async function syncEmployee(employeeId: string, actor: Actor) {
  const db = await getDb();
  const emp = await db.collection<Employee>(COLLECTIONS.employees).findOne({ _id: employeeId });
  if (!emp) throw notFound("Employee");
  const wb = await individualWorkbook(employeeId);
  const prev = (emp.sheets as { googleId?: string } | undefined)?.googleId;
  const res = await writeWorkbook(wb, prev, await adminEmails(await connectedEmail()));
  await db.collection<Employee>(COLLECTIONS.employees).updateOne(
    { _id: employeeId },
    { $set: { "sheets.googleId": res.id, "sheets.googleUrl": res.url, "sheets.googleSyncedAt": new Date() } as never },
  );
  if (res.created) await logChange(actor, { action: "sheets.sync", entity: "employee", entityId: employeeId, changes: { sheet: { from: null, to: wb.title } } });
  return { ...res, title: wb.title, tabs: wb.tabs.length };
}

/** Give every Admin / CEO edit access to all sheets created so far (safe to repeat). */
export async function shareAll(actor: Actor) {
  const state = await sheetsState();
  const ids = [...Object.values(state.masters).map((m) => m!.id), ...state.employees.filter((e) => e.url).map((e) => /\/d\/([^/]+)/.exec(e.url!)?.[1]).filter(Boolean)] as string[];
  const emails = await adminEmails(await connectedEmail());
  let done = 0;
  for (const id of ids) for (const email of emails) {
    await shareFile(id, email);
    done++;
  }
  await logChange(actor, { action: "sheets.share", entity: "user", entityId: "google", changes: { sheets: { from: null, to: ids.length }, people: { from: null, to: emails.length } } });
  return { sheets: ids.length, people: emails, shares: done };
}
