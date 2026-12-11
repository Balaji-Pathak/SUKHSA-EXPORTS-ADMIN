import { withAuth, ApiError, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { employeesTab, individualWorkbook, megaMonthTab, megaWorkbook, monthAttendanceWorkbook, netPayrollTab, netPayrollWorkbook, pfEsiTab, pfEsiWorkbook, tabToCsv } from "@/lib/sheets/layout";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const download = (body: BodyInit, type: string, name: string) =>
  new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });

/**
 * GET /api/v1/exports?kind=mega|employee
 *   kind=mega      &category=permanent|temporary &month=YYYY-MM (optional) &format=xlsx|csv
 *                  xlsx: every month as a tab (or just ?month) + Employees · csv: one month (default current)
 *   kind=employee  &employeeId=… &month=YYYY-MM (optional) &format=xlsx|csv
 *                  xlsx: Summary + a tab per month · csv: one month (default latest)
 *   kind=payroll   &month=YYYY-MM (optional) &category= &format=xlsx|csv   Payroll statement (PF / ESI, in-hand)
 *   kind=net-payroll &month=YYYY-MM &category= &format=xlsx|csv           Summarized payroll: tea, payment, ESI + PF, advance, final
 *   kind=employees &category= &format=xlsx|csv                              Employee list (import-ready)
 *   kind=attendance &month=YYYY-MM &category=permanent|temporary &format=xlsx|csv
 *                  Month attendance of one company list: every day (importable) + per-employee totals (xlsx)
 */
export const GET = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  const p = searchParams(req);
  // Supervisors: one worker's attendance only. Payroll, PF / ESI and staff lists stay with Admin.
  if (actor.role === "supervisor" && p.kind !== "employee") throw new ApiError(403, "Your role can't download this");
  const format = p.format === "csv" ? "csv" : "xlsx";
  const month = isValidMonth(p.month) ? p.month : undefined;
  const category = p.category === "permanent" || p.category === "temporary" ? p.category : undefined;

  if (p.kind === "mega") {
    if (format === "csv") {
      const tab = await megaMonthTab(month ?? (await import("@/lib/dates")).currentMonthIST(), category);
      return download(tabToCsv(tab), "text/csv; charset=utf-8", `${fileName(`${COMPANY.shortName} Master ${category ?? "all"} ${tab.name}`)}.csv`);
    }
    const wb = await megaWorkbook({ months: month ? [month] : undefined, category });
    return download(new Uint8Array(await workbookToXlsx(wb)), XLSX, `${fileName(`${COMPANY.shortName} Master ${category ?? "all"}${month ? ` ${month}` : ""}`)}.xlsx`);
  }

  if (p.kind === "employee") {
    if (!p.employeeId) throw new ApiError(400, "employeeId is required");
    const wb = await individualWorkbook(p.employeeId, month ? [month] : undefined);
    if (format === "csv") {
      const tab = wb.tabs.find((t) => t.name !== "Summary");
      if (!tab) throw new ApiError(404, "No attendance to export for this employee");
      return download(tabToCsv(tab), "text/csv; charset=utf-8", `${fileName(`${wb.title} ${tab.name}`)}.csv`);
    }
    return download(new Uint8Array(await workbookToXlsx(wb)), XLSX, `${fileName(wb.title)}${month ? ` ${month}` : ""}.xlsx`);
  }

  if (p.kind === "payroll" || p.kind === "pfesi") {
    const label = `${COMPANY.shortName} Payroll${category ? ` ${category}` : ""}`;
    if (format === "csv") {
      const tab = await pfEsiTab(month ?? (await import("@/lib/dates")).currentMonthIST(), category);
      return download(tabToCsv(tab), "text/csv; charset=utf-8", `${fileName(`${label} ${tab.name.replace("Payroll ", "")}`)}.csv`);
    }
    const wb = await pfEsiWorkbook(month ? [month] : undefined, category);
    return download(new Uint8Array(await workbookToXlsx(wb)), XLSX, `${fileName(`${label}${month ? ` ${month}` : ""}`)}.xlsx`);
  }

  if (p.kind === "net-payroll") {
    if (!month) throw new ApiError(400, "month is required");
    const name = fileName(`${COMPANY.shortName} Net Payroll${category ? ` ${category}` : ""} ${month}`);
    if (format === "csv") return download(tabToCsv(await netPayrollTab(month, category)), "text/csv; charset=utf-8", `${name}.csv`);
    return download(new Uint8Array(await workbookToXlsx(await netPayrollWorkbook(month, category))), XLSX, `${name}.xlsx`);
  }

  if (p.kind === "attendance") {
    if (!month) throw new ApiError(400, "month is required");
    if (!category) throw new ApiError(400, "category must be permanent or temporary");
    const wb = await monthAttendanceWorkbook(month, category);
    const name = fileName(`${COMPANY.shortName} ${category} attendance ${month}`);
    if (format === "csv") return download(tabToCsv(wb.tabs[0]), "text/csv; charset=utf-8", `${name}.csv`);
    return download(new Uint8Array(await workbookToXlsx(wb)), XLSX, `${name}.xlsx`);
  }

  if (p.kind === "employees") {
    const tab = await employeesTab(category);
    const name = fileName(`${COMPANY.shortName} Employees ${category ?? "all"}`);
    if (format === "csv") return download(tabToCsv(tab), "text/csv; charset=utf-8", `${name}.csv`);
    return download(new Uint8Array(await workbookToXlsx({ title: tab.title[0], tabs: [tab] })), XLSX, `${name}.xlsx`);
  }

  throw new ApiError(400, "kind must be mega, employee, payroll or employees");
});
