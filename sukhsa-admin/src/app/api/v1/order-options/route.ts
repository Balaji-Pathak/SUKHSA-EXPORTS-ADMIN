import { withAuth, parse, readJson } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { addOrderOption, listOrderOptions, optionInput } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";

/** GET /api/v1/order-options  -> the choices added in Product Master */
export const GET = withAuth(ORDER_ROLES, async () => ({ options: await listOrderOptions() }));

/** POST /api/v1/order-options  { field, value, label? }  -> add a choice */
export const POST = withAuth(ORDER_ROLES, async (req, _ctx, actor) => addOrderOption(parse(optionInput, await readJson(req)), actor));
