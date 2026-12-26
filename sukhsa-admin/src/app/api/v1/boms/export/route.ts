import { withAuth } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { bomWorkbook } from "@/lib/services/boms";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";
import { COMPANY } from "@/lib/company";
import { todayIST } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** GET /api/v1/boms/export  -> every BOM as Excel, in the BOM sheet layout (it can be imported back) */
export const GET = withAuth(INVENTORY_ROLES, async () => {
  const buf = await workbookToXlsx(await bomWorkbook());
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName(`${COMPANY.shortName} BOM ${todayIST()}`)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
});
