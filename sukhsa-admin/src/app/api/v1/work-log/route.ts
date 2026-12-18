import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { createWork, createWorkMany, listWork, workEntries, workInput, workView } from "@/lib/services/work-log";
import { refreshWorkLogSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** GET /api/v1/work-log?month=YYYY-MM  -> Work Management entries (Sukhsa) */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const p = searchParams(req);
  return { items: (await listWork({ month: isValidMonth(p.month) ? p.month : undefined })).map(workView) };
});

/**
 * POST /api/v1/work-log
 *   one department:   { date, department, rows: [{ employeeId, operation, spareItem?, chakkiPart?, category?, size?, workType, quantity, hours }], note? }
 *   many departments: { entries: [ <one department>, … ] }   (all saved, or none)
 */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const body = await readJson(req);
  if (body && typeof body === "object" && "entries" in body) {
    const saved = await createWorkMany(parse(workEntries, body).entries, actor);
    refreshWorkLogSheetLater([saved[0]!.month], actor);
    return { items: saved.map(workView) };
  }
  const saved = await createWork(parse(workInput, body), actor);
  refreshWorkLogSheetLater([saved.month], actor);
  return workView(saved);
});
