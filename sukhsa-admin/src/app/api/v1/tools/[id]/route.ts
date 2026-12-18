import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { toolPatch, updateTool } from "@/lib/services/tools";

/** PATCH /api/v1/tools/:id  -> change a tool's name, code, quantity or note; active:false removes it from the list */
export const PATCH = withAuth<{ id: string }>(INVENTORY_ROLES, async (req, { params }, actor) => {
  await updateTool(params.id, parse(toolPatch, await readJson(req)), actor);
  return { ok: true };
});
