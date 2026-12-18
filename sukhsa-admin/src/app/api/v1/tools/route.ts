import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { createTool, listTools, toolInput, toolView } from "@/lib/services/tools";

/** GET /api/v1/tools  -> every tool with out / available.  POST -> add a tool. */
export const GET = withAuth(INVENTORY_ROLES, async () => (await listTools()).map(toolView));
export const POST = withAuth(INVENTORY_ROLES, async (req, _ctx, actor) => {
  const t = await createTool(parse(toolInput, await readJson(req)), actor);
  return { id: String(t._id) };
});
