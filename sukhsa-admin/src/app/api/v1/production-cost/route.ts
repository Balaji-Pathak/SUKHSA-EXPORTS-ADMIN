import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { costInput, costView, createCost, listCosts } from "@/lib/services/production-cost";

export const dynamic = "force-dynamic";

/** GET /api/v1/production-cost?month=YYYY-MM  -> production cost entries (Sarvottam) */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const p = searchParams(req);
  return { items: (await listCosts({ month: isValidMonth(p.month) ? p.month : undefined })).map(costView) };
});

/** POST /api/v1/production-cost  { date, product, part, quantity, workers: [{ employeeId, hours }], note? } */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => costView(await createCost(parse(costInput, await readJson(req)), actor)));
