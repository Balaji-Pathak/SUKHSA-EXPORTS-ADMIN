import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { listVendors, vendorView } from "@/lib/services/purchase";
import { VendorsPanel } from "@/components/purchase/VendorsPanel";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Vendors") };
export const dynamic = "force-dynamic";

/** Purchase › Vendors: the suppliers RFQs are sent to, with their WhatsApp numbers. */
export default async function VendorsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const all = (await searchParams).show === "all";
  return <VendorsPanel vendors={(await listVendors({ includeInactive: all })).map(vendorView)} showAll={all} />;
}
