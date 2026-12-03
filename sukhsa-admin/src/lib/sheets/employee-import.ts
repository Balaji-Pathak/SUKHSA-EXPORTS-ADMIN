import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Employee } from "@/lib/schema";
import { ApiError, parse, type Actor } from "@/lib/api/errors";
import { createEmployee, employeeInput, employeePatch, updateEmployee, type EmployeeInput } from "@/lib/services/employees";
import { logChange } from "@/lib/services/audit";
import { readGrids, text, type Grid } from "./import";

/**
 * Import the employee list from Excel / CSV (the "Employees" export, a Google Sheet downloaded as Excel,
 * or any sheet with an "Employee ID" and "Name" column). Existing codes are updated (only the columns
 * present and filled in), new codes are added. Nothing is deleted.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const COLS: Record<string, string[]> = {
  code: ["employeeid", "empcode", "employeecode", "empid", "code"],
  name: ["employeename", "name", "workername", "fullname"],
  department: ["department", "dept"],
  category: ["category", "companylist", "type"],
  hourlyRate: ["attendancehourlyrate", "hourlyrate", "rate", "ratehr", "hourlyrateinr"],
  breakMinutes: ["breakmin", "break", "breakminutes"],
  basicPay: ["basicpaymonth", "basicpay", "basic", "minimumwages"],
  fatherName: ["fathersname", "fathername"],
  status: ["status", "active"],
};
const LABEL: Record<string, string> = {
  name: "Name",
  department: "Department",
  category: "Category",
  hourlyRate: "Hourly rate",
  breakMinutes: "Break (min)",
  basicPay: "Basic pay",
  fatherName: "Father's name",
  active: "Status",
};

export interface EmployeeImportRow {
  empCode: string;
  name: string;
  action: "new" | "update";
  changes: { field: string; from: string | number | boolean | null; to: string | number | boolean }[];
}
export interface EmployeeImportPreview {
  file: string;
  rowsRead: number;
  rows: EmployeeImportRow[];
  unchanged: number;
  issues: { where: string; message: string }[];
}

function findHeader(g: Grid) {
  for (let i = 0; i < Math.min(g.rows.length, 40); i++) {
    const cells = (g.rows[i] ?? []).map((c) => norm(text(c)));
    // "Basic Pay / Month (₹)" -> "basicpaymonth"; match by prefix for the money columns
    const at = (keys: string[]) => cells.findIndex((c) => keys.some((k) => c === k || (k.length > 6 && c.startsWith(k))));
    const code = at(COLS.code);
    const name = at(COLS.name);
    if (code >= 0 && name >= 0) {
      return { index: i, cols: Object.fromEntries(Object.entries(COLS).map(([k, keys]) => [k, at(keys)])) as Record<keyof typeof COLS, number> };
    }
  }
  return null;
}

const toNumber = (v: unknown) => {
  if (typeof v === "number") return v;
  const s = text(v).replace(/[₹,\s]/g, "");
  return s === "" ? null : Number(s);
};

interface Planned {
  where: string;
  existing: Employee | null;
  input: Partial<EmployeeInput>;
  row: EmployeeImportRow;
}

async function plan(buf: Buffer, file: string) {
  const grids = await readGrids(buf, file);
  const db = await getDb();
  const all = await db.collection<Employee>(COLLECTIONS.employees).find({}).toArray();
  const byCode = new Map<string, Employee>();
  for (const e of all) if (!byCode.has(e.empCode) || e.active) byCode.set(e.empCode, e);

  const planned: Planned[] = [];
  const issues: EmployeeImportPreview["issues"] = [];
  const seen = new Set<string>();
  let rowsRead = 0;
  let unchanged = 0;
  let found = false;

  for (const g of grids) {
    const h = findHeader(g);
    if (!h) continue;
    found = true;
    for (let i = h.index + 1; i < g.rows.length; i++) {
      const r = g.rows[i] ?? [];
      if (!r.some((c) => text(c))) continue;
      const where = `Sheet "${g.name}", row ${i + 1}`;
      const code = text(r[h.cols.code]).toUpperCase();
      if (!code || /^total/i.test(code)) continue;
      rowsRead++;
      if (seen.has(code)) {
        issues.push({ where, message: `${code} appears more than once; only the first row is used` });
        continue;
      }
      seen.add(code);
      const cell = (k: keyof typeof COLS) => (h.cols[k] >= 0 ? r[h.cols[k]] : undefined);
      const raw: Record<string, unknown> = {};
      const name = text(cell("name"));
      if (name) raw.name = name;
      if (h.cols.department >= 0) raw.department = text(cell("department"));
      const cat = text(cell("category")).toLowerCase();
      if (cat) {
        if (cat.includes("perm")) raw.category = "permanent";
        else if (cat.includes("temp")) raw.category = "temporary";
        else {
          issues.push({ where, message: `Category "${text(cell("category"))}" must be Permanent or Temporary` });
          continue;
        }
      }
      for (const k of ["hourlyRate", "breakMinutes", "basicPay"] as const) {
        const n = toNumber(cell(k));
        if (n !== null && n !== undefined) raw[k] = n;
      }
      if (h.cols.fatherName >= 0) raw.fatherName = text(cell("fatherName"));
      const st = text(cell("status")).toLowerCase();
      if (st) raw.active = !/^(inactive|no|false|0|left)$/.test(st);

      const existing = byCode.get(code) ?? null;
      let input: Partial<EmployeeInput>;
      try {
        input = existing ? parse(employeePatch, raw) : parse(employeeInput, { ...raw, empCode: code });
      } catch (e) {
        const msg = (e as ApiError).message;
        issues.push({ where, message: existing ? `${code}: ${msg}` : `${code} is new and needs Name, Category and Hourly rate (${msg})` });
        continue;
      }
      if (existing) {
        const changes: EmployeeImportRow["changes"] = [];
        for (const [k, to] of Object.entries(input) as [keyof EmployeeInput, string | number | boolean][]) {
          if (k === "empCode" || to === undefined) continue;
          const from = (existing as unknown as Record<string, unknown>)[k] ?? (k === "basicPay" ? 0 : k === "fatherName" || k === "department" ? "" : null);
          if (from !== to) changes.push({ field: LABEL[k] ?? k, from: from as string | number | boolean | null, to });
        }
        if (!changes.length) {
          unchanged++;
          continue;
        }
        const patch = Object.fromEntries(Object.entries(input).filter(([k]) => changes.some((c) => c.field === (LABEL[k] ?? k)))) as Partial<EmployeeInput>;
        planned.push({ where, existing, input: patch, row: { empCode: code, name: existing.name, action: "update", changes } });
      } else {
        const changes = (Object.entries(input) as [string, string | number | boolean][])
          .filter(([k, v]) => k !== "empCode" && v !== undefined && v !== "")
          .map(([k, v]) => ({ field: LABEL[k] ?? k, from: null, to: v }));
        planned.push({ where, existing: null, input, row: { empCode: code, name: String(input.name), action: "new", changes } });
      }
    }
  }
  if (!found) throw new ApiError(400, 'No employee table found. The sheet needs a header row with "Employee ID" and "Employee Name" (download the employee list to see the layout).');
  return { planned, issues, rowsRead, unchanged };
}

export async function previewEmployeeImport(buf: Buffer, file: string): Promise<EmployeeImportPreview> {
  const p = await plan(buf, file);
  return { file, rowsRead: p.rowsRead, rows: p.planned.map((x) => x.row), unchanged: p.unchanged, issues: p.issues };
}

export async function applyEmployeeImport(buf: Buffer, file: string, actor: Actor) {
  const p = await plan(buf, file);
  let created = 0;
  let updated = 0;
  const failed: { where: string; message: string }[] = [];
  for (const x of p.planned) {
    try {
      if (x.existing) {
        await updateEmployee(x.existing._id, x.input, actor);
        updated++;
      } else {
        await createEmployee(x.input as EmployeeInput, actor);
        created++;
      }
    } catch (e) {
      failed.push({ where: x.where, message: `${x.row.empCode}: ${(e as Error).message}` });
    }
  }
  await logChange(actor, {
    action: "employee.import",
    entity: "employee",
    entityId: file.slice(0, 120),
    reason: `Imported ${file}`,
    changes: { "employees added": { from: null, to: created }, "employees changed": { from: null, to: updated } },
  });
  return { created, updated, unchanged: p.unchanged, failed, issues: p.issues.length };
}
