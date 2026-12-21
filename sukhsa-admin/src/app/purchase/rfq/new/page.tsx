import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { PageHeader } from "@/components/ui/ui";
import { RfqForm } from "@/components/purchase/RfqForm";
import { listVendors, productOptions, vendorView } from "@/lib/services/purchase";
import { shiftDate, todayIST } from "@/lib/dates";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("New RFQ") };
export const dynamic = "force-dynamic";

/** Make a Request for Quotation: items, vendors and terms. Sharing comes next, on the RFQ's page. */
export default async function NewRfqPage() {
  await requireRole(PURCHASE_ROLES);
  const today = todayIST();
  const [products, vendors] = await Promise.all([productOptions(), listVendors()]);
  return (
    <div className="animate-rise mx-auto max-w-6xl space-y-5">
      <PageHeader title="New Request for Quotation" subtitle="Choose the items and the vendors to ask. After saving, share it with each vendor on WhatsApp." />
      <RfqForm
        rfq={null}
        products={products}
        vendors={vendors.map(vendorView)}
        today={today}
        defaults={{ dueDate: shiftDate(today, 3), deliveryPlace: [COMPANY.name, ...(COMPANY.slip?.address ?? [])].join(", ") }}
      />
    </div>
  );
}
