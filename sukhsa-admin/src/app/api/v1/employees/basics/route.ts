import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { basicsInput, saveBasics } from "@/lib/services/employees";

export const dynamic = "force-dynamic";

/** POST /api/v1/employees/basics  { items: [{ employeeId, basicPay, fatherName }] }  (Employees → Basic pay, "Save") */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const { items } = parse(basicsInput, await readJson(req));
  return saveBasics(items, actor);
});
