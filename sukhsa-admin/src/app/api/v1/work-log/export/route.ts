import { withAuth, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { COMPANY } from "@/lib/company";
import { currentMonthIST, isValidMonth } from "@/lib/dates";
import { workLogWorkbook } from "@/lib/sheets/work-log-sheet";
import { tabToCsv } from "@/lib/sheets/layout";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/v1/work-log/export?month=YYYY-MM&format=xlsx|csv  (template=1: the empty sheet to fill in) */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const p = searchParams(req);
  const template = p.template === "1";
  const month = isValidMonth(p.month) ? p.month : currentMonthIST();
  const wb = await workLogWorkbook(month, template);
  const name = fileName(template ? `${COMPANY.shortName} Daily Production template` : `${COMPANY.shortName} Daily Production ${month}`);
  const headers = (type: string, ext: string) => ({ "Content-Type": type, "Content-Disposition": `attachment; filename="${name}.${ext}"`, "Cache-Control": "no-store" });
  if (p.format === "csv") return new Response(tabToCsv(wb.tabs[0]!), { headers: headers("text/csv; charset=utf-8", "csv") });
  return new Response(new Uint8Array(await workbookToXlsx(wb)), { headers: headers("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx") });
});
