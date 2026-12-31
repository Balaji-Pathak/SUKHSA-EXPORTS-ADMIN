import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { listCategories } from "@/lib/services/inventory";
import { INVENTORY_MANAGE_ROLES, PURCHASE_ROLES } from "@/lib/access";
import { PageHeader } from "@/components/ui/ui";
import { RfqForm } from "@/components/purchase/RfqForm";
import { listVendors, productOptions, vendorView } from "@/lib/services/purchase";
import { shiftDate, todayIST } from "@/lib/dates";
import { pageTitle } from "@/lib/company";
import { companyInfo } from "@/lib/services/settings";

export const metadata: Metadata = { title: pageTitle("New RFQ") };
export const dynamic = "force-dynamic";

/** Make a Request for Quotation: items, vendors and terms. Sharing comes next, on the RFQ's page. */
export default async function NewRfqPage() {
  const user = await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const today = todayIST();
  const [products, vendors, categories] = await Promise.all([productOptions(), listVendors(), listCategories()]);
  return (
    <div className="animate-rise mx-auto max-w-6xl space-y-5">
      <PageHeader title="New Request for Quotation" subtitle="Choose the items and the vendors to ask. After saving, share it with each vendor on WhatsApp." />
      <RfqForm
        rfq={null}
        products={products}
        categories={categories.map((c) => ({ _id: c._id, name: c.name, tracksStock: c.tracksStock, active: c.active }))}
        canCreateProduct={INVENTORY_MANAGE_ROLES.includes(user.role)}
        vendors={vendors.map(vendorView)}
        today={today}
        defaults={{ dueDate: shiftDate(today, 3), deliveryPlace: (await companyInfo()).deliveryPlace }}
      />
    </div>
  );
}
