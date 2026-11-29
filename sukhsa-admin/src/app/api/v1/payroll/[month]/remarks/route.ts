import { withAuth, ApiError, parse, readJson } from "@/lib/api/http";
import { CEO_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { addRemark, remarkInput } from "@/lib/services/payroll-runs";

/**
 * POST /api/v1/payroll/:month/remarks  { text, employeeId?, date? }  (Super Admin)
 * Adds a review note; the month stays unapproved ("Pending · changes requested") and becomes editable for Accounts.
 */
export const POST = withAuth<{ month: string }>(CEO_ROLES, async (req, { params }, actor) => {
  if (!isValidMonth(params.month)) throw new ApiError(400, "Month must be YYYY-MM");
  const input = parse(remarkInput, await readJson(req));
  return { remark: await addRemark(params.month, input, actor) };
});
