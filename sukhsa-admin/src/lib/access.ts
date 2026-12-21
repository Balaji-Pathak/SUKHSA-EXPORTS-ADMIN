/**
 * Roles and what each section allows. Safe to import anywhere (also in middleware).
 *
 *   super_admin  CEO: everything + approves payroll, manages users and roles
 *   admin        Accountant: employees, attendance, Theka, guards; prepares and submits payroll
 *   supervisor   Floor lead: allots work to any worker; builds attendance (sees the payable amount, not PF / ESI or bank details)
 *   guard        Gate Desk, and recording stock IN / OUT / rejected
 */
export type PanelRole = "super_admin" | "admin" | "supervisor";
/** Everyone who can sign in: panel users (Google) and guards (username + password). */
export type AppRole = PanelRole | "guard";

export const PANEL_ROLES: PanelRole[] = ["super_admin", "admin", "supervisor"];
/** CEO-only area (/ceo): executive dashboard, payroll approvals, users & roles. */
export const CEO_ROLES: AppRole[] = ["super_admin"];
/** Accounts area (/admin): employees, attendance, payroll preparation, guards. */
export const ADMIN_ROLES: AppRole[] = ["super_admin", "admin"];
/** Supervisor area (/supervisor). The CEO may look in too. */
export const SUPERVISOR_ROLES: AppRole[] = ["super_admin", "supervisor"];
/** Read access to employees/attendance through the API (supervisors: no PF / ESI or bank details). */
export const STAFF_READ_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Build (fill) a worker's month of attendance. With Theka, tea and advance. */
export const ATTENDANCE_BUILD_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Orders (/orders): view orders and the delivery summary. Guards have no access. */
export const ORDER_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Products & Inventory (/inventory): everyone on the panel sees products and stock. */
export const INVENTORY_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Add / edit / import products, stock levels and categories; To Reorder and No Movement. */
export const INVENTORY_MANAGE_ROLES: AppRole[] = ["super_admin", "admin"];
/** Stock entries: record and correct IN / OUT (and see stock). Cancelling a rejection: INVENTORY_MANAGE_ROLES. */
export const STOCK_EDIT_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Stock IN / OUT / rejected: record new entries only. Guards use the simple form at /gate/stock. */
export const STOCK_ENTRY_ROLES: AppRole[] = ["super_admin", "admin", "supervisor", "guard"];
/** Purchase (/purchase): vendors, Requests for Quotation, quotes and the vendor chosen. */
export const PURCHASE_ROLES: AppRole[] = ["super_admin", "admin"];
/** Who may use the Gate Desk (supervisors for every worker). */
export const GATE_ROLES: AppRole[] = ["super_admin", "admin", "supervisor", "guard"];

export const ROLE_LABEL: Record<AppRole, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  supervisor: "Supervisor",
  guard: "Guard",
};

/** Where each role lands after signing in. */
export const homeFor = (role: AppRole) =>
  role === "super_admin" ? "/ceo" : role === "admin" ? "/admin" : role === "supervisor" ? "/supervisor" : "/gate";
