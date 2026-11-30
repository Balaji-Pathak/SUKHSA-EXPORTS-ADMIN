import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES, CEO_ROLES } from "@/lib/access";
import { deleteAudit, deleteAuditInput, pageAudit } from "@/lib/services/audit";

/** GET /api/v1/audit?entity=employee&actor=email&page=1&size=50 */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const p = searchParams(req);
  return pageAudit({ entity: p.entity, actor: p.actor, page: Number(p.page) || 1, size: Number(p.size) || undefined });
});

/** DELETE /api/v1/audit  { ids: [...] }  -> CEO permanently deletes those entries */
export const DELETE = withAuth(CEO_ROLES, async (req, _ctx, actor) => deleteAudit(parse(deleteAuditInput, await readJson(req)).ids, actor));
