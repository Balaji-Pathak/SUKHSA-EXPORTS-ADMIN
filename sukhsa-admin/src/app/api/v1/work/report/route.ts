import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { reportInput, reportWork, workView } from "@/lib/services/work";

export const dynamic = "force-dynamic";

/** POST /api/v1/work/report  { remark, works: [{ id, completedPieces? , done? }] }  -> the Mark done form for an employee's day */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => ({ items: (await reportWork(parse(reportInput, await readJson(req)), actor)).map(workView) }));
