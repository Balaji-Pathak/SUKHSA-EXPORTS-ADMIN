import type { ReactNode } from "react";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type LeaveRequest, type Order, type PayrollRun, type Product } from "@/lib/schema";
import { CRITICAL } from "@/lib/inventory/stock-filters";
import { todayIST } from "@/lib/dates";
import type { AppRole } from "@/lib/access";
import { AppFrame } from "./AppFrame";
import { getPageAccess } from "@/lib/services/page-access";

/**
 * Server wrapper: adds live menu badges (e.g. payroll waiting for the CEO) to the shared layout.
 * The counts are not awaited here: the page renders straight away and the badges stream in when ready.
 */
export async function AppShell({ user, children }: { user: { name?: string | null; email?: string | null; role: AppRole }; children: ReactNode }) {
  const badges = loadBadges(user.role).catch((e) => {
    console.error("[menu] badge counts failed:", e);
    return {} as Record<string, number>;
  });
  // Pages the CEO turned off or on for this role (Settings › Page access): read from memory, quick
  const access = user.role === "admin" || user.role === "supervisor" ? await getPageAccess() : undefined;
  return (
    <AppFrame user={{ name: user.name, email: user.email, role: user.role }} badges={badges} access={access}>
      {children}
    </AppFrame>
  );
}

async function loadBadges(role: AppRole) {
  const badges: Record<string, number> = {};
  const user = { role };
  if (user.role !== "guard") {
    // The menu badges, counted in parallel (one round trip instead of two in a row).
    const db = await getDb();
    const runs = db.collection<PayrollRun>(COLLECTIONS.payrollRuns);
    const [payroll, orders, lowStock, waitingOrders, waitingLeaves] = await Promise.all([
      user.role === "super_admin"
        ? runs.countDocuments({ status: "submitted" })
        : user.role === "admin"
          ? // Admin: months the CEO sent back, or approved and waiting to be paid.
            runs.countDocuments({ status: { $in: ["rejected", "approved"] } })
          : Promise.resolve(0),
      // Orders with a product past its expected delivery date (its earliest pending date is before today).
      db.collection<Order>(COLLECTIONS.orders).countDocuments({ nextDelivery: { $lt: todayIST() } }),
      // Products below their critical stock level (the same number as Needs attention on the overview).
      db.collection<Product>(COLLECTIONS.products).countDocuments(CRITICAL),
      // Orders a Supervisor entered, waiting for an Admin or the CEO to approve them.
      user.role === "supervisor" ? Promise.resolve(0) : db.collection<Order>(COLLECTIONS.orders).countDocuments({ "approval.status": "pending" }),
      // Leave requests waiting for Admin or the CEO to approve them.
      user.role === "supervisor" ? Promise.resolve(0) : db.collection<LeaveRequest>(COLLECTIONS.leaves).countDocuments({ status: "pending" }),
    ]);
    if (user.role !== "supervisor") badges.leaves = waitingLeaves;
    if (user.role === "super_admin") badges.approvals = payroll + waitingOrders;
    if (user.role === "admin") badges.payroll = payroll;
    // Admin has no Approvals page: their Orders badge also counts orders waiting for approval.
    badges.orders = orders + (user.role === "admin" ? waitingOrders : 0);
    badges.lowStock = lowStock;
  }
  return badges;
}
