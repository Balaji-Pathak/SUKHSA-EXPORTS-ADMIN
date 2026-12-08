import { withAuth } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { productsWorkbook } from "@/lib/inventory/import";
import { fileName, workbookToXlsx } from "@/lib/sheets/xlsx";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/export  -> the product list as Excel (import-ready) */
export const GET = withAuth(INVENTORY_ROLES, async () => {
  const wb = await productsWorkbook();
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return new Response(new Uint8Array(await workbookToXlsx(wb)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName(`${COMPANY.shortName} Products ${day}`)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
});
