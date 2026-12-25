import { withAuth } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { ApiError } from "@/lib/api/errors";
import { balanceOf } from "@/lib/services/leaves";

/** GET /api/v1/leaves/balance?employeeId=&year=  -> PL / SL used, pending and left, and unpaid days of that year. */
export const GET = withAuth(STAFF_READ_ROLES, async (req) => {
  const u = new URL(req.url);
  const employeeId = u.searchParams.get("employeeId") ?? "";
  const year = Number(u.searchParams.get("year"));
  if (!employeeId || !Number.isInteger(year) || year < 2000 || year > 2100) throw new ApiError(400, "Choose the employee and year");
  return balanceOf(employeeId, year);
});
