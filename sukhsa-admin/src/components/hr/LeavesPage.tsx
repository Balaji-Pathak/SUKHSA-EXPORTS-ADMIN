import { requireRole } from "@/lib/session";
import { ADMIN_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { listDepartments, listEmployees } from "@/lib/services/employees";
import { leaveStats, leaveView, listLeaves, type LeaveFilter } from "@/lib/services/leaves";
import { LEAVE_STATUS, LEAVE_TYPES, type LeaveStatus, type LeaveType } from "@/lib/leave";
import { currentMonthIST, isValidMonth, todayIST } from "@/lib/dates";
import { LeavesPanel } from "./LeavesPanel";

export type LeaveSearch = { status?: string; type?: string; month?: string; dept?: string; q?: string };

/** HR › Leaves for Admin / CEO (/admin/leaves) and supervisors (/supervisor/leaves). Only Admin / CEO approve. */
export async function LeavesPage({ sp, base }: { sp: LeaveSearch; base: "/admin/leaves" | "/supervisor/leaves" }) {
  const user = await requireRole(STAFF_READ_ROLES);
  const status = sp.status && sp.status in LEAVE_STATUS ? (sp.status as LeaveStatus) : undefined;
  const type = sp.type && sp.type in LEAVE_TYPES ? (sp.type as LeaveType) : undefined;
  const month = isValidMonth(sp.month) ? sp.month : undefined;
  const filter: LeaveFilter = { status, type, month, department: sp.dept || undefined, q: sp.q?.trim() || undefined };
  const [leaves, stats, employees, departments] = await Promise.all([
    listLeaves(filter),
    leaveStats(currentMonthIST()),
    listEmployees({ active: true }),
    listDepartments(),
  ]);
  return (
    <LeavesPanel
      base={base}
      filters={{ status: status ?? "", type: type ?? "", month: month ?? "", dept: sp.dept ?? "", q: sp.q ?? "" }}
      leaves={leaves.map(leaveView)}
      stats={stats}
      people={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, department: e.department }))}
      departments={departments}
      today={todayIST()}
      canDecide={ADMIN_ROLES.includes(user.role)}
      viewerId={(user as { id?: string }).id ?? ""}
    />
  );
}
