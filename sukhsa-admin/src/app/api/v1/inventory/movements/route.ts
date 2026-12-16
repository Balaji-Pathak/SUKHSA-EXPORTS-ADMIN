import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { INVENTORY_ROLES, STOCK_ENTRY_ROLES } from "@/lib/access";
import { listMovements, movementInput, recordMovement } from "@/lib/services/inventory";
import { MOVEMENT_KINDS, type MovementKind } from "@/lib/inventory/catalog";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/movements?productId=&kind=in|out|rejected&direction=in|out&q=&page= */
export const GET = withAuth(INVENTORY_ROLES, async (req) => {
  const p = searchParams(req);
  return listMovements({
    productId: p.productId,
    kind: (MOVEMENT_KINDS as readonly string[]).includes(p.kind ?? "") ? (p.kind as MovementKind) : undefined,
    direction: p.direction === "in" || p.direction === "out" ? p.direction : undefined,
    q: p.q,
    page: Number(p.page) || 1,
  });
});

/**
 * POST /api/v1/inventory/movements  (guards too)
 *   { productId, kind: "in", qty } or { productId, kind: "out", qty, dispatch } (dispatch: see ./bulk)
 *   { productId, kind: "rejected", qty, direction: "in" | "out", reason, date: YYYY-MM-DD, remarks? }
 */
export const POST = withAuth(STOCK_ENTRY_ROLES, async (req, _ctx, actor) => ({
  movement: await recordMovement(parse(movementInput, await readJson(req)), actor),
}));
