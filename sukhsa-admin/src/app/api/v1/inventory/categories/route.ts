import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { categoryInput, createCategory, listCategories } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** GET /api/v1/inventory/categories  -> every category with its product counts */
export const GET = withAuth(INVENTORY_ROLES, async () => ({ categories: await listCategories() }));

/** POST /api/v1/inventory/categories  { name, defaultType, description? } */
export const POST = withAuth(INVENTORY_MANAGE_ROLES, async (req, _ctx, actor) => ({ category: await createCategory(parse(categoryInput, await readJson(req)), actor) }));
