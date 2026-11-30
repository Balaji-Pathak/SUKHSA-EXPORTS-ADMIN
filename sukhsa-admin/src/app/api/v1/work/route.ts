import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidDate } from "@/lib/dates";
import { assignInput, assignWork, listWork, workView } from "@/lib/services/work";

export const dynamic = "force-dynamic";

/** GET /api/v1/work?date=&employeeId=&supervisorId=&status=&limit=  (supervisors only see their own team's work) */
export const GET = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  const sp = searchParams(req);
  const rows = await listWork({
    supervisorId: actor.role === "supervisor" ? actor.id : sp.supervisorId || undefined,
    employeeId: sp.employeeId || undefined,
    date: isValidDate(sp.date) ? sp.date : undefined,
    status: sp.status === "working" || sp.status === "done" ? sp.status : undefined,
    limit: Number(sp.limit) || 50,
  });
  return { items: rows.map(workView) };
});

/** POST /api/v1/work  { employeeId, task, durationMin, date?, startTime? }  -> supervisor allots work */
export const POST = withAuth(["supervisor"], async (req, _ctx, actor) => workView(await assignWork(parse(assignInput, await readJson(req)), actor)));
