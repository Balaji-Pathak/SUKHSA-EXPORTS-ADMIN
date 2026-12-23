import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { removeOrderOption } from "@/lib/services/order-options";

type P = { id: string };

/** DELETE /api/v1/order-options/:id  -> remove an added choice (Admin / CEO) */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (_req, { params }, actor) => {
  await removeOrderOption(params.id, actor);
  return { ok: true };
});
