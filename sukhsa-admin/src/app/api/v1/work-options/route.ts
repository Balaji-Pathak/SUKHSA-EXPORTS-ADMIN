import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { addWorkOption, listWorkOptions, workOptionInput } from "@/lib/services/work-options";

export const dynamic = "force-dynamic";

/** GET /api/v1/work-options  -> departments, operations and Chakki parts added in Production Setup */
export const GET = withAuth(ADMIN_ROLES, async () => ({ items: await listWorkOptions() }));

/** POST /api/v1/work-options  { kind, department, value, parts? }  -> add one */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => addWorkOption(parse(workOptionInput, await readJson(req)), actor));
