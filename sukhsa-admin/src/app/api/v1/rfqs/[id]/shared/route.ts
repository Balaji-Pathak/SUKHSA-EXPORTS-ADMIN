import { withAuth } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { markShared } from "@/lib/services/purchase";

/** POST /api/v1/rfqs/:id/shared  -> the plain copy (no vendor named) was shared */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (_req, { params }, actor) => markShared(params.id, actor));
