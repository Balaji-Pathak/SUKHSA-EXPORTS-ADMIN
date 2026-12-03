import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { attendanceInput, attendanceQuery, createAttendance, listAttendance } from "@/lib/services/attendance";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

/** GET /api/v1/attendance?month=YYYY-MM | date=YYYY-MM-DD | employeeId= | status=  */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const q = parse(attendanceQuery, searchParams(req));
  return { attendance: await listAttendance(q) };
});

/** POST /api/v1/attendance  { employeeId, date, inTime, outTime?, pausedMinutes?, reason? }  (manual entry) */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const input = parse(attendanceInput, await readJson(req));
  const record = await createAttendance(input, actor);
  refreshEmployeeSheetLater([input.employeeId], actor);
  return { record };
});
