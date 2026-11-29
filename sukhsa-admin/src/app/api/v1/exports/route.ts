import { withAuth, ApiError, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { individualWorkbook, megaMonthTab, megaWorkbook, tabToCsv } from "@/lib/sheets/layout";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";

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
 */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const p = searchParams(req);
  const format = p.format === "csv" ? "csv" : "xlsx";
  const month = isValidMonth(p.month) ? p.month : undefined;
  const category = p.category === "permanent" || p.category === "temporary" ? p.category : undefined;

  if (p.kind === "mega") {
    if (format === "csv") {
      const tab = await megaMonthTab(month ?? (await import("@/lib/dates")).currentMonthIST(), category);
      return download(tabToCsv(tab), "text/csv; charset=utf-8", `${fileName(`Sukhsa Master ${category ?? "all"} ${tab.name}`)}.csv`);
    }
    const wb = await megaWorkbook({ months: month ? [month] : undefined, category });
    return download(new Uint8Array(await workbookToXlsx(wb)), XLSX, `${fileName(`Sukhsa Master ${category ?? "all"}${month ? ` ${month}` : ""}`)}.xlsx`);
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

  throw new ApiError(400, "kind must be mega or employee");
});
