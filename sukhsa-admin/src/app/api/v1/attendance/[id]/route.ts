import { withAuth, parse, readJson } from "@/lib/api/http";
import { ATTENDANCE_BUILD_ROLES } from "@/lib/access";
import { attendancePatch, correctAttendance, deleteAttendance, deleteInput } from "@/lib/services/attendance";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

/** Record ids are "<YYYY-MM-DD>_<employeeId>". */
const employeeOf = (id: string) => id.slice(11);

type P = { id: string };

/** PATCH /api/v1/attendance/:id  { inTime?, outTime?, pausedMinutes?, reason }  -> payroll recalculated */
export const PATCH = withAuth<P>(ATTENDANCE_BUILD_ROLES, async (req, { params }, actor) => {
  const patch = parse(attendancePatch, await readJson(req));
  const record = await correctAttendance(params.id, patch, actor);
  refreshEmployeeSheetLater([employeeOf(params.id)], actor);
  return { record };
});

/** DELETE /api/v1/attendance/:id  { reason } */
export const DELETE = withAuth<P>(ATTENDANCE_BUILD_ROLES, async (req, { params }, actor) => {
  const { reason } = parse(deleteInput, await readJson(req));
  const res = await deleteAttendance(params.id, reason, actor);
  refreshEmployeeSheetLater([employeeOf(params.id)], actor);
  return res;
});
