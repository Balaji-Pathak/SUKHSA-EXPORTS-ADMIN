import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { operationPatch, operationView, updateOperation } from "@/lib/services/theka";

/** PATCH /api/v1/theka/operations/:id  { name?, rate?, active? }  -> Admin / CEO only (saved entries keep their rate) */
export const PATCH = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => operationView(await updateOperation(params.id, parse(operationPatch, await readJson(req)), actor)));
