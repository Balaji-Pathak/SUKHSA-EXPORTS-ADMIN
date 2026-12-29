import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { getSettings, saveSettings, settingsInput } from "@/lib/services/settings";

/** GET /api/v1/settings -> PF / ESI / PL / Overtime switches.  PUT { pf?, esi?, pl?, overtime? } -> change them (CEO and Admin). */
export const GET = withAuth(ADMIN_ROLES, async () => getSettings());
export const PUT = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => saveSettings(parse(settingsInput, await readJson(req)), actor));
