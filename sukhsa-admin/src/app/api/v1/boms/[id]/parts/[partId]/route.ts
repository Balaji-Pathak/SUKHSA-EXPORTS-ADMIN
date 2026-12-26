import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { partInput, removePart, updatePart } from "@/lib/services/boms";

/** PUT /api/v1/boms/:id/parts/:partId  -> edit a part */
export const PUT = withAuth<{ id: string; partId: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => updatePart(params.id, params.partId, parse(partInput, await readJson(req)), actor));

/** DELETE /api/v1/boms/:id/parts/:partId  -> remove a part */
export const DELETE = withAuth<{ id: string; partId: string }>(INVENTORY_MANAGE_ROLES, async (_req, { params }, actor) => removePart(params.id, params.partId, actor));
