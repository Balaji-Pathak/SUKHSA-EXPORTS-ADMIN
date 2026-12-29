import { z } from "zod";
import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES, ATTENDANCE_BUILD_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { ApiError } from "@/lib/api/errors";
import { MONTH_RE } from "@/lib/dates";
import { MAX_ADVANCE } from "@/lib/payroll";
import { advanceStatus, setAdvanceCut, setAdvanceGiven } from "@/lib/services/advance";
import { plDates, plRateFor } from "@/lib/services/pl";
import { getSettings } from "@/lib/services/settings";
import { getEmployee } from "@/lib/services/employees";

type P = { id: string };
const rupees = z.coerce.number().int("Whole rupees only").min(0).max(MAX_ADVANCE);

/**
 * GET /api/v1/employees/:id/advance?month=YYYY-MM
 *   -> the employee's advance for the month (given, due, this month's cut, history), and their PL days (Sarvottam)
 */
export const GET = withAuth<P>(STAFF_READ_ROLES, async (req, { params }, actor) => {
  const { month } = parse(z.object({ month: z.string().regex(MONTH_RE, "use YYYY-MM") }), searchParams(req));
  const emp = await getEmployee(params.id);
  const [advance, pl, plRate, settings] = await Promise.all([advanceStatus(params.id, month), plDates({ months: [month], employeeId: params.id }), plRateFor(emp, month), getSettings()]);
  return {
    advance,
    canGive: ATTENDANCE_BUILD_ROLES.includes(actor.role),
    canChangeCut: ADMIN_ROLES.includes(actor.role),
    overtime: settings.overtime,
    permanent: emp.category === "permanent",
    pl: { enabled: settings.pl && emp.category === "permanent", dates: pl.get(`${params.id}|${month}`) ?? [], dayRate: plRate },
  };
});

const body = z.union([
  /** Advance given this month (the month's total) and the cut per month the employee asked for; amount 0 removes it */
  z.object({ month: z.string().regex(MONTH_RE), amount: rupees, monthlyCut: rupees.nullable().optional() }),
  /** This month's cut chosen by Admin / Super Admin; null goes back to the usual cut */
  z.object({ month: z.string().regex(MONTH_RE), cut: rupees.nullable() }),
]);

/** PUT /api/v1/employees/:id/advance  { month, amount, monthlyCut } or { month, cut } */
export const PUT = withAuth<P>(ATTENDANCE_BUILD_ROLES, async (req, { params }, actor) => {
  const b = parse(body, await readJson(req));
  if ("cut" in b) return { changed: await setAdvanceCut(params.id, b.month, b.cut, actor) };
  if (!("amount" in b)) throw new ApiError(400, "Nothing to save");
  return { changed: await setAdvanceGiven(params.id, b.month, b.amount || null, b.monthlyCut ?? null, actor) };
});
