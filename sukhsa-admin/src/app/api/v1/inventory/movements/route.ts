import { withAuth, searchParams } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { listMovements } from "@/lib/services/inventory";
import { MOVEMENT_KINDS, type MovementKind } from "@/lib/inventory/catalog";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/movements?productId=&kind=&q=&page= */
export const GET = withAuth(INVENTORY_ROLES, async (req) => {
  const p = searchParams(req);
  return listMovements({
    productId: p.productId,
    kind: (MOVEMENT_KINDS as readonly string[]).includes(p.kind ?? "") ? (p.kind as MovementKind) : undefined,
    q: p.q,
    page: Number(p.page) || 1,
  });
});
