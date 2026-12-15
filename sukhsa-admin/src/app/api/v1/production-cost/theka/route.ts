import { z } from "zod";
import { withAuth, parse, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { DATE_RE } from "@/lib/dates";
import { thekaForDate } from "@/lib/services/production-cost";

export const dynamic = "force-dynamic";

/** GET /api/v1/production-cost/theka?date=YYYY-MM-DD[&except=<production id>]  -> Theka work of that date, for "Add from Theka work" */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const q = parse(z.object({ date: z.string().regex(DATE_RE, "use YYYY-MM-DD"), except: z.string().optional() }), searchParams(req));
  return { entries: await thekaForDate(q.date, q.except) };
});
