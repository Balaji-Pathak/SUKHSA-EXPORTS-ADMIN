import { withAuth, parse, readJson } from "@/lib/api/http";
import { INVENTORY_ROLES } from "@/lib/access";
import { issueInput, issueTool } from "@/lib/services/tools";

/** POST /api/v1/tools/issues  -> give a tool to an employee */
export const POST = withAuth(INVENTORY_ROLES, async (req, _ctx, actor) => {
  const i = await issueTool(parse(issueInput, await readJson(req)), actor);
  return { id: String(i._id) };
});
