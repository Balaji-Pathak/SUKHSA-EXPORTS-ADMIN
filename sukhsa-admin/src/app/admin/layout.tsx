import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { ADMIN_ROLES } from "@/lib/access";
import { ADMIN_AREA_PAGES } from "@/lib/page-access";
import { AppShell } from "@/components/shell/AppShell";

/** Accounts area: Admin (accountant) and Super Admin (CEO), and a Supervisor on pages the CEO turned on for them. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  // A Supervisor comes in only when the CEO turned an Admin page on for them; the request check opens just those pages
  const user = await requireRole(ADMIN_ROLES, ADMIN_AREA_PAGES);
  return <AppShell user={user}>{children}</AppShell>;
}
