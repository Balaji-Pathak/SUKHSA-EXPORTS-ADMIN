import type { ReactNode } from "react";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { AppShell } from "@/components/shell/AppShell";

/** Purchase: Requests for Quotation and Vendors. CEO and Admin only. */
export default async function PurchaseLayout({ children }: { children: ReactNode }) {
  const user = await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  return <AppShell user={user}>{children}</AppShell>;
}
