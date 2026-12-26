import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { addPart, partInput } from "@/lib/services/boms";

/** POST /api/v1/boms/:id/parts  -> add a part to the BOM */
export const POST = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => addPart(params.id, parse(partInput, await readJson(req)), actor));
