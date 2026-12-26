import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { bomInput, deleteBom, updateBom } from "@/lib/services/boms";

const bomOnly = bomInput.omit({ parts: true });

/** PUT /api/v1/boms/:id  -> edit the BOM's No., name, note and linked product (parts have their own routes) */
export const PUT = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => updateBom(params.id, parse(bomOnly, await readJson(req)), actor));

/** DELETE /api/v1/boms/:id  -> delete the BOM and its parts */
export const DELETE = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (_req, { params }, actor) => deleteBom(params.id, actor));
