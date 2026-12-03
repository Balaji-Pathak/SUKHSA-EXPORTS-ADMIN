import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { createOperation, listOperations, operationInput, operationView } from "@/lib/services/theka";

export const dynamic = "force-dynamic";

/** GET /api/v1/theka/operations?all=1  -> Theka operations with their per-piece rates (all=1 includes ones no longer in use) */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => ({ items: (await listOperations({ includeInactive: searchParams(req).all === "1" })).map(operationView) }));

/** POST /api/v1/theka/operations  { name, rate }  -> supervisors, Admin, CEO */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => operationView(await createOperation(parse(operationInput, await readJson(req)), actor)));
