import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { ORDER_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Orders: CEO, Admin and Supervisor. Guards are sent back to the Gate Desk. */
export default async function OrdersLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(ORDER_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
