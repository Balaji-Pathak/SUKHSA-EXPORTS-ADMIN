import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { deleteProduct, getProduct, productPatch, productView, updateProduct } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/products/:id */
export const GET = withAuth<{ id: string }>(INVENTORY_ROLES, async (_req, { params }) => ({ product: productView(await getProduct(params.id)) }));

/** PATCH /api/v1/inventory/products/:id  { name?, categoryId?, uom?, salePrice?, minStock?, maxStock?, criticalStock?, leadTimeDays?, description?, active? } */
export const PATCH = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (req, { params }, actor) => ({
  product: await updateProduct(params.id, parse(productPatch, await readJson(req)), actor),
}));

/** DELETE /api/v1/inventory/products/:id  -> only a product without stock history */
export const DELETE = withAuth<{ id: string }>(INVENTORY_MANAGE_ROLES, async (_req, { params }, actor) => {
  await deleteProduct(params.id, actor);
  return { ok: true };
});
