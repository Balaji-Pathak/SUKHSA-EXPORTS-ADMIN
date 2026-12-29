import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES, GATE_ROLES } from "@/lib/access";
import { configInput, getConfig, saveConfig } from "@/lib/services/settings";

/** GET -> lists, default In / Out and company details (anyone signed in: the forms use them).  PUT -> change them (CEO and Admin). */
export const GET = withAuth(GATE_ROLES, async () => getConfig());
export const PUT = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => saveConfig(parse(configInput, await readJson(req)), actor));
