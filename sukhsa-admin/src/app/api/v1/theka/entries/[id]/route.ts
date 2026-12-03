import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { deleteEntry, entryEmployeeId, entryInput, entryView, updateEntry } from "@/lib/services/theka";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

type P = { id: string };

/** PUT /api/v1/theka/entries/:id  (same body as POST) -> supervisors, Admin, CEO; not in a locked payroll month */
export const PUT = withAuth<P>(STAFF_READ_ROLES, async (req, { params }, actor) => {
  const before = await entryEmployeeId(params.id);
  const entry = await updateEntry(params.id, parse(entryInput, await readJson(req)), actor);
  refreshEmployeeSheetLater([before, entry.employeeId], actor);
  return entryView(entry);
});

/** DELETE /api/v1/theka/entries/:id */
export const DELETE = withAuth<P>(STAFF_READ_ROLES, async (_req, { params }, actor) => {
  const employeeId = await entryEmployeeId(params.id);
  const res = await deleteEntry(params.id, actor);
  refreshEmployeeSheetLater([employeeId], actor);
  return res;
});
