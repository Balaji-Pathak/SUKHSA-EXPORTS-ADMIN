/**
 * Roles and what each section allows. Safe to import anywhere (also in middleware).
 *
 *   super_admin  CEO: everything + approves payroll, manages users and roles
 *   admin        Accountant: employees, attendance, Theka, guards; prepares and submits payroll
 *   supervisor   Floor lead: allots work to any worker; sees attendance without pay data
 *   guard        Gate Desk, and recording stock IN / OUT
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
/** Read access to employees/attendance through the API (supervisors get no pay data). */
export const STAFF_READ_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Orders (/orders): view orders and the delivery summary. Guards have no access. */
export const ORDER_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Products & Inventory (/inventory): everyone on the panel sees products and stock. */
export const INVENTORY_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Add / edit / import products and categories. */
export const INVENTORY_MANAGE_ROLES: AppRole[] = ["super_admin", "admin"];
/** Stock IN / OUT: record, edit and delete entries (and see stock). */
export const STOCK_EDIT_ROLES: AppRole[] = ["super_admin", "admin", "supervisor"];
/** Stock IN / OUT: record new entries only. Guards use the simple form at /gate/stock. */
export const STOCK_ENTRY_ROLES: AppRole[] = ["super_admin", "admin", "supervisor", "guard"];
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
