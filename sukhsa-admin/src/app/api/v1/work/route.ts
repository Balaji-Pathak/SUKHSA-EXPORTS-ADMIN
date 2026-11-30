import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidDate } from "@/lib/dates";
import { assignInput, assignWork, listWork, workView } from "@/lib/services/work";

export const dynamic = "force-dynamic";

/** GET /api/v1/work?date=&employeeId=&supervisorId=&status=&limit=  (every supervisor sees all work) */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const sp = searchParams(req);
  const rows = await listWork({
    supervisorId: sp.supervisorId || undefined,
    employeeId: sp.employeeId || undefined,
    date: isValidDate(sp.date) ? sp.date : undefined,
    status: sp.status === "working" || sp.status === "done" ? sp.status : undefined,
    limit: Number(sp.limit) || 50,
  });
  return { items: rows.map(workView) };
});

/** POST /api/v1/work  { employeeId, task, durationMin, date?, startTime? }  -> a supervisor allots work to any worker */
export const POST = withAuth(["supervisor"], async (req, _ctx, actor) => workView(await assignWork(parse(assignInput, await readJson(req)), actor)));
