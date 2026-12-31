/**
 * Page access (Settings › Page access, CEO only): which pages the Admin and the Supervisor can open.
 * Safe to import anywhere (menu, middleware, API checks): no database here.
 *
 *   - Every page starts as it is today (the "on" list below), so nothing changes until the CEO switches something.
 *   - The CEO can turn any listed page OFF for Admin or Supervisor: it leaves the menu and can't be opened.
 *   - For the Supervisor the CEO can also turn ON a few pages with no private employee details
 *     (Gate Desk, Categories, To Reorder, No Movement, Purchase). Employees, Payroll, Sheets, letters and
 *     the System pages are never offered to the Supervisor.
 *   - The CEO always sees everything; overviews, Approvals and Users & roles are not managed here.
 */
import { COMPANY } from "@/lib/company";

export type ManagedRole = "admin" | "supervisor";
export const MANAGED_ROLES: ManagedRole[] = ["admin", "supervisor"];

export interface PageDef {
  key: string;
  label: string;
  group: string;
  /** Its addresses for each role that can have it (a role without paths can't have this page) */
  paths: Partial<Record<ManagedRole, string[]>>;
  /** Roles that have it today (the default) */
  on: ManagedRole[];
  /** Data addresses only this page (and pages listing the same ones) use: closed when all of them are off, opened when one is turned on */
  api?: string[];
}

/** The Purchase pages (one lock for the whole Purchase area). */
export const PURCHASE_PAGES = ["rfq", "purchase-orders", "vendors"];
const PURCHASE_API = ["/api/v1/rfqs", "/api/v1/purchase-orders", "/api/v1/vendors"];

const ALL: (PageDef & { when?: boolean })[] = [
  { key: "gate", label: "Gate Desk", group: "HR Management", paths: { admin: ["/gate"], supervisor: ["/gate"] }, on: ["admin"] },
  { key: "employees", label: "Employees", group: "HR Management", paths: { admin: ["/admin/employees"] }, on: ["admin"] },
  { key: "attendance", label: "Attendance", group: "HR Management", paths: { admin: ["/admin/attendance"], supervisor: ["/supervisor/attendance", "/supervisor/employees"] }, on: ["admin", "supervisor"] },
  { key: "leaves", label: "Leaves & Letters", group: "HR Management", paths: { admin: ["/admin/leaves"], supervisor: ["/supervisor/leaves"] }, on: ["admin", "supervisor"] },
  { key: "payroll", label: "Payroll", group: "HR Management", paths: { admin: ["/admin/payroll"] }, on: ["admin"] },
  { key: "sheets", label: "Sheets & Export", group: "HR Management", paths: { admin: ["/admin/sheets"] }, on: ["admin"] },

  { key: "work", label: "Work allotment", group: "Production", paths: { admin: ["/admin/work"], supervisor: ["/supervisor/work"] }, on: ["admin", "supervisor"] },
  { key: "theka", label: "Theka work", group: "Production", paths: { admin: ["/admin/theka"], supervisor: ["/supervisor/theka"] }, on: ["admin", "supervisor"] },
  { key: "production-cost", label: "Daily Production", group: "Production", paths: { admin: ["/admin/production-cost"], supervisor: ["/supervisor/production-cost"] }, on: ["admin", "supervisor"], when: !!COMPANY.productionCost },
  { key: "work-management", label: "Daily Production", group: "Production", paths: { admin: ["/admin/work-management"] }, on: ["admin"], when: !!COMPANY.workManagement },
  { key: "production-setup", label: "Production Setup", group: "Production", paths: { admin: ["/admin/production-setup"] }, on: ["admin"], when: !!COMPANY.workManagement },

  { key: "orders", label: "Orders", group: "Orders", paths: { admin: ["/orders"], supervisor: ["/orders"] }, on: ["admin", "supervisor"] },

  { key: "products", label: "Products", group: "Products & Inventory", paths: { admin: ["/inventory/products", "/inventory/import"], supervisor: ["/inventory/products"] }, on: ["admin", "supervisor"] },
  { key: "product-master", label: "Product Master", group: "Products & Inventory", paths: { admin: ["/inventory/product-master"], supervisor: ["/inventory/product-master"] }, on: ["admin", "supervisor"] },
  { key: "bom", label: "BOM", group: "Products & Inventory", paths: { admin: ["/inventory/bom"], supervisor: ["/inventory/bom"] }, on: ["admin", "supervisor"], when: !COMPANY.stoneOrders },
  { key: "categories", label: "Categories", group: "Products & Inventory", paths: { admin: ["/inventory/categories"], supervisor: ["/inventory/categories"] }, on: ["admin"] },
  { key: "record", label: "Record Stock", group: "Products & Inventory", paths: { admin: ["/inventory/record"], supervisor: ["/inventory/record"] }, on: ["admin", "supervisor"] },
  { key: "stock", label: "Stock Levels", group: "Products & Inventory", paths: { admin: ["/inventory/stock"], supervisor: ["/inventory/stock"] }, on: ["admin", "supervisor"] },
  { key: "movements", label: "Stock History", group: "Products & Inventory", paths: { admin: ["/inventory/movements"], supervisor: ["/inventory/movements"] }, on: ["admin", "supervisor"] },
  { key: "rejected", label: "Rejected Stock", group: "Products & Inventory", paths: { admin: ["/inventory/rejected"], supervisor: ["/inventory/rejected"] }, on: ["admin", "supervisor"] },
  { key: "reorder", label: "To Reorder", group: "Products & Inventory", paths: { admin: ["/inventory/reorder"], supervisor: ["/inventory/reorder"] }, on: ["admin"] },
  { key: "no-movement", label: "No Movement – 60 Days", group: "Products & Inventory", paths: { admin: ["/inventory/no-movement"], supervisor: ["/inventory/no-movement"] }, on: ["admin"] },

  { key: "store-record", label: "Record Stock (Store)", group: "Store", paths: { admin: ["/store/record"], supervisor: ["/store/record"] }, on: ["admin", "supervisor"] },
  { key: "tools", label: "Tools & Equipment", group: "Store", paths: { admin: ["/store/tools"], supervisor: ["/store/tools"] }, on: ["admin", "supervisor"] },

  { key: "rfq", label: "Requests for Quotation", group: "Purchase", paths: { admin: ["/purchase/rfq"], supervisor: ["/purchase/rfq"] }, on: ["admin"], api: PURCHASE_API },
  { key: "purchase-orders", label: "Purchase Orders", group: "Purchase", paths: { admin: ["/purchase/orders"], supervisor: ["/purchase/orders"] }, on: ["admin"], api: PURCHASE_API },
  { key: "vendors", label: "Vendors", group: "Purchase", paths: { admin: ["/purchase/vendors"], supervisor: ["/purchase/vendors"] }, on: ["admin"], api: PURCHASE_API },

  { key: "guards", label: "Guards", group: "System", paths: { admin: ["/admin/guards"] }, on: ["admin"], api: ["/api/v1/guards"] },
  { key: "activity", label: "Activity log", group: "System", paths: { admin: ["/admin/activity"] }, on: ["admin"] },
  { key: "settings", label: "Settings", group: "System", paths: { admin: ["/admin/settings"] }, on: ["admin"] },
];

export const PAGES: PageDef[] = ALL.filter((p) => p.when !== false).map(({ when: _w, ...p }) => p);

/** What the CEO changed from the default. A key in both lists can't happen (saving keeps only real changes). */
export interface PageAccess {
  /** Pages turned off, per role */
  off: Record<ManagedRole, string[]>;
  /** Pages turned on that the role doesn't have by default (Supervisor only) */
  on: Record<ManagedRole, string[]>;
}
export const NO_CHANGES: PageAccess = { off: { admin: [], supervisor: [] }, on: { admin: [], supervisor: [] } };

export const isManaged = (role: string): role is ManagedRole => role === "admin" || role === "supervisor";
/** The Supervisor can be given a page only if it has an address for them; the Admin already has every page it can have. */
export const canHave = (p: PageDef, role: ManagedRole) => !!p.paths[role]?.length;
export const grantable = (p: PageDef, role: ManagedRole) => canHave(p, role) && !p.on.includes(role);

export function hasPage(access: PageAccess, role: ManagedRole, p: PageDef) {
  if (!canHave(p, role)) return false;
  return p.on.includes(role) ? !access.off[role].includes(p.key) : access.on[role].includes(p.key);
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");

/** The page an address belongs to for this role (longest match), or null when it isn't a managed page. */
export function pageAt(role: ManagedRole, path: string): PageDef | null {
  let best: { p: PageDef; len: number } | null = null;
  for (const p of PAGES)
    for (const pre of p.paths[role] ?? []) if (under(path, pre) && (!best || pre.length > best.len)) best = { p, len: pre.length };
  return best?.p ?? null;
}

/**
 * For a page address: "deny" = turned off for this role, "grant" = turned on beyond the default, null = no change (the usual rules).
 * /purchase itself opens the first Purchase page, so it follows those pages.
 */
export function pageRule(access: PageAccess, role: ManagedRole, path: string): "deny" | "grant" | null {
  const p = path === "/purchase" ? PAGES.find((x) => x.group === "Purchase" && hasPage(access, role, x)) ?? pageAt(role, "/purchase/rfq") : pageAt(role, path);
  if (!p) return null;
  const has = hasPage(access, role, p);
  // Off = blocked. Not given (and never was) = the usual rules decide, as before.
  if (!has) return p.on.includes(role) ? "deny" : null;
  return p.on.includes(role) ? null : "grant";
}

/** For a data address (API): closed when every page using it is off, opened when one using it is turned on. */
export function apiRule(access: PageAccess, role: ManagedRole, path: string): "deny" | "grant" | null {
  const users = PAGES.filter((p) => canHave(p, role) && p.api?.some((a) => under(path, a)));
  if (!users.length) return null;
  const any = users.some((p) => hasPage(access, role, p));
  if (!any) return users.some((p) => p.on.includes(role)) ? "deny" : null;
  return users.some((p) => p.on.includes(role)) ? null : "grant";
}

/** For pages and layouts that check a role list: let a Supervisor in when the CEO turned one of these pages on. */
export const grantedAny = (access: PageAccess, role: string, keys: string[]) =>
  isManaged(role) && keys.some((k) => access.on[role].includes(k));

/** Keep only real changes: offs of default pages, ons of pages the role can be given. Unknown keys are dropped. */
export function cleanAccess(a: PageAccess): PageAccess {
  const out: PageAccess = { off: { admin: [], supervisor: [] }, on: { admin: [], supervisor: [] } };
  for (const role of MANAGED_ROLES) {
    for (const p of PAGES) {
      if (p.on.includes(role) && a.off?.[role]?.includes(p.key)) out.off[role].push(p.key);
      if (grantable(p, role) && a.on?.[role]?.includes(p.key)) out.on[role].push(p.key);
    }
  }
  return out;
}
