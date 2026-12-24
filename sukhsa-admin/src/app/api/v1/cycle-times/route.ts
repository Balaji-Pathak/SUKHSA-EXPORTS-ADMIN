import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { addCycleTime, cycleInput, listCycleTimes } from "@/lib/services/cycle-times";

export const dynamic = "force-dynamic";

/** GET /api/v1/cycle-times  -> every cycle time (Sukhsa Daily Production) */
export const GET = withAuth(ADMIN_ROLES, async () => ({ items: await listCycleTimes() }));

/** POST /api/v1/cycle-times  { department, operation, part, employeeId?, seconds }  -> add one */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => addCycleTime(parse(cycleInput, await readJson(req)), actor));
