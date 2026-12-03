import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidDate } from "@/lib/dates";
import { assignInput, assignWork, listWork, workView } from "@/lib/services/work";

export const dynamic = "force-dynamic";

/** GET /api/v1/work?date=|from=&to=&employeeId=&supervisorId=&status=planned|done&limit= */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const sp = searchParams(req);
  const rows = await listWork({
    supervisorId: sp.supervisorId || undefined,
    employeeId: sp.employeeId || undefined,
    date: isValidDate(sp.date) ? sp.date : undefined,
    from: isValidDate(sp.from) ? sp.from : undefined,
    to: isValidDate(sp.to) ? sp.to : undefined,
    status: sp.status === "planned" || sp.status === "done" ? sp.status : undefined,
    limit: Number(sp.limit) || 100,
  });
  return { items: rows.map(workView) };
});

/** POST /api/v1/work  { employeeId, task, quantity?, date }  -> a supervisor plans work for any employee, today or ahead */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => workView(await assignWork(parse(assignInput, await readJson(req)), actor)));
