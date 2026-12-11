import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { createEntry, entryInput, entryView, listEntries } from "@/lib/services/theka";
import { refreshEmployeeSheetLater, refreshThekaSheetLater } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** GET /api/v1/theka/entries?month=YYYY-MM&employeeId=&operationId=  -> Theka work entries */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const p = searchParams(req);
  const rows = await listEntries({ month: isValidMonth(p.month) ? p.month : undefined, employeeId: p.employeeId || undefined, operationId: p.operationId || undefined });
  return { items: rows.map(entryView) };
});

/** POST /api/v1/theka/entries  { employeeId, kind: "day"|"month", date?|month?, operationId, pieces, hours, note? } */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  const entry = await createEntry(parse(entryInput, await readJson(req)), actor);
  refreshEmployeeSheetLater([entry.employeeId], actor);
  refreshThekaSheetLater([entry.month], actor);
  return entryView(entry);
});
