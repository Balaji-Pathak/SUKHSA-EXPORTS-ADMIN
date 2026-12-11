import { withAuth, parse, readJson } from "@/lib/api/http";
import { ATTENDANCE_BUILD_ROLES } from "@/lib/access";
import { buildMonth, buildMonthInput } from "@/lib/services/attendance";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

/**
 * PUT /api/v1/employees/:id/month
 *   { month: "YYYY-MM", days: [{ date, inTime, outTime, pausedMinutes }], removeDates?: ["YYYY-MM-DD"], thekaHours?, teaCups?, advance? }
 * Supervisors too; Admin and the Super Admin check their entries before payroll.
 * Build Monthly Attendance: saves every ticked day (create or update) and removes unticked existing days.
 */
export const PUT = withAuth<{ id: string }>(ATTENDANCE_BUILD_ROLES, async (req, { params }, actor) => {
  const input = parse(buildMonthInput, await readJson(req));
  const res = await buildMonth(params.id, input, actor);
  refreshEmployeeSheetLater([params.id], actor);
  return res;
});
