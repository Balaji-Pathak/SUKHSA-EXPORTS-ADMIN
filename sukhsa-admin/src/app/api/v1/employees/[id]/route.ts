import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { thekaTotals } from "@/lib/services/theka";
import { teaTotals } from "@/lib/services/tea";
import { advanceTotals } from "@/lib/services/advance";
import { deleteEmployee, deleteEmployeeInput, employeePatch, getEmployee, getThekaForEmployee, updateEmployee } from "@/lib/services/employees";

type P = { id: string };

/** GET /api/v1/employees/:id  -> employee + monthly Theka hours + Theka work entry totals + tea cups and advance per month (supervisors: no pay data) */
export const GET = withAuth<P>(STAFF_READ_ROLES, async (_req, { params }, actor) => {
  const employee = await getEmployee(params.id);
  if (actor.role === "supervisor") {
    const { hourlyRate: _r, basicPay: _b, payslip: _p, ...rest } = employee;
    return { employee: rest };
  }
  const [theka, totals, tea, adv] = await Promise.all([getThekaForEmployee(params.id), thekaTotals({ employeeId: params.id }), teaTotals({ employeeId: params.id }), advanceTotals({ employeeId: params.id })]);
  const thekaEntries = [...totals].map(([key, t]) => ({ month: key.split("|")[1], minutes: t.minutes, amount: t.amount, entries: t.entries }));
  const teaByMonth = [...tea].map(([key, t]) => ({ month: key.split("|")[1], cups: t.cups, rate: t.rate, amount: t.amount }));
  return { employee, theka, thekaEntries, tea: teaByMonth, advances: [...adv].map(([key, amount]) => ({ month: key.split("|")[1], amount })) };
});

/** PATCH /api/v1/employees/:id  { any employee field; active: false to deactivate } */
export const PATCH = withAuth<P>(ADMIN_ROLES, async (req, { params }, actor) => {
  const patch = parse(employeePatch, await readJson(req));
  return { employee: await updateEmployee(params.id, patch, actor) };
});

/** DELETE /api/v1/employees/:id  { confirmCode: "<their empCode>", reason? }  -> permanently deletes employee + all attendance */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (req, { params }, actor) => {
  const input = parse(deleteEmployeeInput, await readJson(req));
  return deleteEmployee(params.id, input, actor);
});
