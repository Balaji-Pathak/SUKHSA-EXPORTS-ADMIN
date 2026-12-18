import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { INVENTORY_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Store: Record Stock and Tools & Equipment. CEO, Admin and Supervisors (not guards). */
export default async function StoreLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(INVENTORY_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
