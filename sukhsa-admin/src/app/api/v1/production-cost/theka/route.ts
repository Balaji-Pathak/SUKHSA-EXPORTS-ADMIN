import { z } from "zod";
import { withAuth, parse, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { MONTH_RE } from "@/lib/dates";
import { thekaForMonth } from "@/lib/services/production-cost";

export const dynamic = "force-dynamic";

/** GET /api/v1/production-cost/theka?month=YYYY-MM[&except=<production id>]  -> Theka work of that month, for "Add from Theka work" */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const q = parse(z.object({ month: z.string().regex(MONTH_RE, "use YYYY-MM"), except: z.string().optional() }), searchParams(req));
  return { entries: await thekaForMonth(q.month, q.except) };
});
