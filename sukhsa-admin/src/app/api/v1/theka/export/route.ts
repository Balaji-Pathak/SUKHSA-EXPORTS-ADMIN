import { withAuth, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { currentMonthIST, isValidMonth } from "@/lib/dates";
import { thekaWorkbook } from "@/lib/sheets/theka-sheet";
import { tabToCsv } from "@/lib/sheets/layout";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/v1/theka/export?month=YYYY-MM&format=xlsx|csv  -> the month's contract sheet (xlsx: summary + every entry) */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const p = searchParams(req);
  const month = isValidMonth(p.month) ? p.month : currentMonthIST();
  const wb = await thekaWorkbook(month);
  const name = fileName(`${COMPANY.shortName} Contract ${month}`);
  const headers = (type: string, ext: string) => ({ "Content-Type": type, "Content-Disposition": `attachment; filename="${name}.${ext}"`, "Cache-Control": "no-store" });
  if (p.format === "csv") return new Response(tabToCsv(wb.tabs[0]), { headers: headers("text/csv; charset=utf-8", "csv") });
  return new Response(new Uint8Array(await workbookToXlsx(wb)), { headers: headers("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx") });
});
