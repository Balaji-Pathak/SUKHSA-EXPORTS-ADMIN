import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { adjustStock, stockInput } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** POST /api/v1/inventory/products/:id/stock  { mode: add|remove|count|opening, qty, note? } */
export const POST = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => ({
  movement: await adjustStock(params.id, parse(stockInput, await readJson(req)), actor),
}));
