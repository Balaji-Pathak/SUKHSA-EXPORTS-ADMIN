import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { buildMonth, buildMonthInput } from "@/lib/services/attendance";
import { refreshEmployeeSheetLater } from "@/lib/sheets/google-sync";

/**
 * PUT /api/v1/employees/:id/month
 *   { month: "YYYY-MM", days: [{ date, inTime, outTime, pausedMinutes }], removeDates?: ["YYYY-MM-DD"], thekaHours?, teaCups?, advance? }
 * Build Monthly Attendance: saves every ticked day (create or update) and removes unticked existing days.
 */
export const PUT = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => {
  const input = parse(buildMonthInput, await readJson(req));
  const res = await buildMonth(params.id, input, actor);
  refreshEmployeeSheetLater([params.id], actor);
  return res;
});
