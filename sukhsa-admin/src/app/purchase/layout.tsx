import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Purchase: Requests for Quotation and Vendors. CEO and Admin only. */
export default async function PurchaseLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(PURCHASE_ROLES);
  return <AppShell user={user}>{children}</AppShell>;
}
