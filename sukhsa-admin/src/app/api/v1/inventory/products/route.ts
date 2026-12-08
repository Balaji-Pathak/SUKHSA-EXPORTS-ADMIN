import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { createProduct, listProducts, productInput, type ProductQuery } from "@/lib/services/inventory";
import { PRODUCT_TYPES } from "@/lib/inventory/catalog";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/products?q=&type=&categoryId=&status=active|inactive|all&sort=&dir=&page= */
export const GET = withAuth(INVENTORY_ROLES, async (req) => {
  const p = searchParams(req);
  const type = (PRODUCT_TYPES as readonly string[]).includes(p.type ?? "") || p.type === "stocked" ? (p.type as ProductQuery["type"]) : undefined;
  return listProducts({
    q: p.q,
    type,
    categoryId: p.categoryId,
    status: p.status === "inactive" || p.status === "all" ? p.status : "active",
    low: p.low === "1",
    sort: p.sort as ProductQuery["sort"],
    dir: p.dir === "desc" ? "desc" : "asc",
    page: Number(p.page) || 1,
    perPage: Number(p.perPage) || 50,
  });
});

/** POST /api/v1/inventory/products  { name, categoryId, type, uom, salePrice, reorderLevel?, description? } */
export const POST = withAuth(INVENTORY_MANAGE_ROLES, async (req, _ctx, actor) => ({ product: await createProduct(parse(productInput, await readJson(req)), actor) }));
