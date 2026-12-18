import { withAuth, parse, readJson } from "@/lib/api/http";
import { STOCK_ENTRY_ROLES } from "@/lib/access";
import { bulkMovementInput, recordMovements } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/**
 * POST /api/v1/inventory/movements/bulk  (guards too)
 *   { kind: "in", items: [{ productId, qty }, …], dispatch: {…} }  (Inward details, the same as OUT)
 *   { kind: "out", items: […], dispatch: { vehicleNo, driverMobile, driverName?, idType?, idNumber?, sentTo? } }
 * All or nothing: if one product can't take it, nothing is saved.
 */
export const POST = withAuth(STOCK_ENTRY_ROLES, async (req, _ctx, actor) => recordMovements(parse(bulkMovementInput, await readJson(req)), actor));
