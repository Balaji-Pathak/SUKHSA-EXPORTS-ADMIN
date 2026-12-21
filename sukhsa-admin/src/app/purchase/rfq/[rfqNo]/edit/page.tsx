import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { PageHeader } from "@/components/ui/ui";
import { RfqForm } from "@/components/purchase/RfqForm";
import { getRfq, listVendors, productOptions, rfqView, vendorView } from "@/lib/services/purchase";
import { todayIST } from "@/lib/dates";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Edit RFQ") };
export const dynamic = "force-dynamic";

/** Edit an open RFQ (a chosen or cancelled one can't be changed). */
export default async function EditRfqPage({ params }: { params: Promise<{ rfqNo: string }> }) {
  await requireRole(PURCHASE_ROLES);
  const r = await getRfq((await params).rfqNo);
  if (!r) notFound();
  if (r.status !== "open") redirect(`/purchase/rfq/${r.rfqNo}`);
  const [products, vendors] = await Promise.all([productOptions(), listVendors({ includeInactive: true })]);
  const view = rfqView(r);
  return (
    <div className="animate-rise mx-auto max-w-6xl space-y-5">
      <PageHeader title={`Edit ${r.rfqNo}`} subtitle="Vendors who already got the RFQ should be sent the new copy after saving." />
      <RfqForm rfq={view} products={products} vendors={vendors.map(vendorView)} today={todayIST()} defaults={{ dueDate: r.dueDate, deliveryPlace: r.deliveryPlace }} />
    </div>
  );
}
