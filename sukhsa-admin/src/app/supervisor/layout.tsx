import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { SUPERVISOR_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Supervisor area: work allotment for every worker, today at the gate, attendance (no pay data). */
export default async function SupervisorLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(SUPERVISOR_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
