import { withAuth, ApiError, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { isValidMonth } from "@/lib/dates";
import { remarkAction, updateRemark } from "@/lib/services/payroll-runs";

/**
 * PATCH /api/v1/payroll/:month/remarks/:id  { action: "done" | "reopen" | "delete", reply? }
 *   done    Accounts (or CEO) after fixing it, optional reply
 *   reopen  CEO, if the fix isn't right
 *   delete  CEO, to withdraw a note
 */
export const PATCH = withAuth<{ month: string; id: string }>(ADMIN_ROLES, async (req, { params }, actor) => {
  if (!isValidMonth(params.month)) throw new ApiError(400, "Month must be YYYY-MM");
  const input = parse(remarkAction, await readJson(req));
  return updateRemark(params.month, params.id, input, actor);
});
