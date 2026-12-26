import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { bomInput, createBom } from "@/lib/services/boms";

/** POST /api/v1/boms  -> make a BOM (name, No., note, linked product, parts) */
export const POST = withAuth(INVENTORY_MANAGE_ROLES, async (req, _ctx, actor) => createBom(parse(bomInput, await readJson(req)), actor));
