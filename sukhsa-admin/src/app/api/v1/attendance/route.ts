import { withAuth, ApiError, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { attendanceInput, attendanceQuery, createAttendance, listAttendance } from "@/lib/services/attendance";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

/** GET /api/v1/attendance?month=YYYY-MM | date=YYYY-MM-DD | employeeId= | status=   (supervisors: the saved times of one worker and month, to build attendance) */
export const GET = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  const q = parse(attendanceQuery, searchParams(req));
  if (actor.role === "supervisor") {
    if (!q.employeeId || !q.month) throw new ApiError(403, "Choose one worker and month");
    const days = await listAttendance({ employeeId: q.employeeId, month: q.month });
    return { attendance: days.map((r) => ({ date: r.date, inTime: r.inTime, outTime: r.outTime, pausedSeconds: r.pausedSeconds ?? 0, otMinutes: r.otMinutes ?? 0 })) };
  }
  return { attendance: await listAttendance(q) };
});

/** POST /api/v1/attendance  { employeeId, date, inTime, outTime?, pausedMinutes?, reason? }  (manual entry) */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const input = parse(attendanceInput, await readJson(req));
  const record = await createAttendance(input, actor);
  refreshEmployeeSheetLater([input.employeeId], actor);
  return { record };
});
