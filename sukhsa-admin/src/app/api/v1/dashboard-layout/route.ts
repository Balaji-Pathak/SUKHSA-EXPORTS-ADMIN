import { withAuth, parse, readJson } from "@/lib/api/http";
import { PANEL_ROLES } from "@/lib/access";
import { getLayout, layoutInput, resetLayout, saveLayout } from "@/lib/services/dashboard-layout";

/** GET -> my overview layout.  PUT { items } -> save it.  DELETE -> back to the default. (CEO, Admin and Supervisor, each their own; no pay blocks for the Supervisor.) */
export const GET = withAuth(PANEL_ROLES, async (_req, _ctx, actor) => getLayout(actor.id, actor.role));
export const PUT = withAuth(PANEL_ROLES, async (req, _ctx, actor) => saveLayout(parse(layoutInput, await readJson(req)), actor));
export const DELETE = withAuth(PANEL_ROLES, async (_req, _ctx, actor) => resetLayout(actor));
