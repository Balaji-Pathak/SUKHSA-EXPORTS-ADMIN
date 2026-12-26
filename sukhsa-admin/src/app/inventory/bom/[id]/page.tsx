import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ObjectId } from "mongodb";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { getBom } from "@/lib/services/boms";
import { productOptions } from "@/lib/services/purchase";
import { BomDetail } from "@/components/inventory/BomDetail";

export const metadata: Metadata = { title: pageTitle("BOM") };
export const dynamic = "force-dynamic";

/** One BOM and its parts (sub-BOM). */
export default async function BomDetailPage({ params }: { params: Promise<{ id: string }> }) {
  if (STONE_ORDERS) redirect("/inventory/products");
  const user = await requireRole(INVENTORY_ROLES);
  const { id } = await params;
  if (!ObjectId.isValid(id)) notFound();
  const canEdit = INVENTORY_MANAGE_ROLES.includes(user.role);
  const [data, products] = await Promise.all([getBom(id).catch(() => null), canEdit ? productOptions() : Promise.resolve([])]);
  if (!data) notFound();
  return <BomDetail bom={data.bom} prev={data.prev} next={data.next} products={products} canEdit={canEdit} />;
}
