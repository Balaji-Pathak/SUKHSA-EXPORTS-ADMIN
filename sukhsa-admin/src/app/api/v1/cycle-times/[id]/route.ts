import { z } from "zod";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteCycleTime, updateCycleTime } from "@/lib/services/cycle-times";

type P = { id: string };

/** PATCH /api/v1/cycle-times/:id  { seconds }  -> change the time */
export const PATCH = withAuth<P>(ADMIN_ROLES, async (req, { params }, actor) => {
  const { seconds } = parse(z.object({ seconds: z.coerce.number() }), await readJson(req));
  return updateCycleTime(params.id, seconds, actor);
});

/** DELETE /api/v1/cycle-times/:id  -> remove it */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (_req, { params }, actor) => deleteCycleTime(params.id, actor));
