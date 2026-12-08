import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { categoryPatch, deleteCategory, updateCategory } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/inventory/categories/:id  { name?, defaultType?, description?, active? } */
export const PATCH = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => ({
  category: await updateCategory(params.id, parse(categoryPatch, await readJson(req)), actor),
}));

/** DELETE /api/v1/inventory/categories/:id  -> only when it has no products */
export const DELETE = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (_req, { params }, actor) => {
  await deleteCategory(params.id, actor);
  return { ok: true };
});
