import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { createProduct, listProducts, productInput, productQueryFrom } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/products?q=&code=&name=&category=&uom=&price=set|unset&priceMin=&priceMax=&stock=in|zero|critical|low|over|none&status=&sort=&dir=&page= */
export const GET = withAuth(INVENTORY_ROLES, async (req) => {
  const p = searchParams(req);
  return listProducts({ ...productQueryFrom(p), perPage: Number(p.perPage) || 50 });
});

/** POST /api/v1/inventory/products  { name, categoryId, uom, salePrice, minStock?, maxStock?, criticalStock?, leadTimeDays?, description? } */
export const POST = withAuth(INVENTORY_MANAGE_ROLES, async (req, _ctx, actor) => ({ product: await createProduct(parse(productInput, await readJson(req)), actor) }));
