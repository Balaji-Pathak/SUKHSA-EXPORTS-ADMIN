import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { createWork, listWork, workInput, workView } from "@/lib/services/work-log";
import { refreshWorkLogSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** GET /api/v1/work-log?month=YYYY-MM  -> Work Management entries (Sukhsa) */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const p = searchParams(req);
  return { items: (await listWork({ month: isValidMonth(p.month) ? p.month : undefined })).map(workView) };
});

/** POST /api/v1/work-log  { date, department, rows: [{ employeeId, operation, spareItem?, chakkiPart?, category?, size?, workType, quantity, hours }], note? } */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const saved = await createWork(parse(workInput, await readJson(req)), actor);
  refreshWorkLogSheetLater([saved.month], actor);
  return workView(saved);
});
