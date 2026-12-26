import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { listBoms } from "@/lib/services/boms";
import { BomList } from "@/components/inventory/BomList";

export const metadata: Metadata = { title: pageTitle("BOM") };
export const dynamic = "force-dynamic";

/** BOM: every main part of the chakki and the parts it is made of. CEO and Admin edit; Supervisor views. */
export default async function BomPage() {
  // Stone orders (Sarvottam) don't build machines: no BOM
  if (STONE_ORDERS) redirect("/inventory/products");
  const user = await requireRole(INVENTORY_ROLES);
  const boms = await listBoms();
  return <BomList boms={boms} canEdit={INVENTORY_MANAGE_ROLES.includes(user.role)} />;
}
