import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { INVENTORY_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Products & Inventory: CEO and Admin manage; Supervisors can look up products and stock. */
export default async function InventoryLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(INVENTORY_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
