import { withAuth, parse, readJson } from "@/lib/api/http";
import { CEO_ROLES } from "@/lib/access";
import { getPageAccess, pageAccessInput, savePageAccess } from "@/lib/services/page-access";

/** GET -> which pages Admin and Supervisor can open.  PUT { off, on } -> change it. CEO only. */
export const GET = withAuth(CEO_ROLES, async () => getPageAccess());
export const PUT = withAuth(CEO_ROLES, async (req, _ctx, actor) => savePageAccess(parse(pageAccessInput, await readJson(req)), actor));
