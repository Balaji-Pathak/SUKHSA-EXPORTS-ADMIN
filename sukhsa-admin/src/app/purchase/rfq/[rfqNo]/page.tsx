import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { activePo, getRfq, lastPrices, listVendors, rfqView, vendorView } from "@/lib/services/purchase";
import { RfqDetail } from "@/components/purchase/RfqDetail";
import { todayIST } from "@/lib/dates";
import { pageTitle } from "@/lib/company";
import { companyInfo } from "@/lib/services/settings";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ rfqNo: string }> }): Promise<Metadata> {
  return { title: pageTitle((await params).rfqNo.toUpperCase()) };
}

/** One RFQ: share it with each vendor, enter their quotes, compare and choose the vendor. */
export default async function RfqPage({ params }: { params: Promise<{ rfqNo: string }> }) {
  const user = await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const r = await getRfq((await params).rfqNo);
  if (!r) notFound();
  const [vendors, last, po, info] = await Promise.all([listVendors({ includeInactive: true }), lastPrices(r), activePo(String(r._id)), companyInfo()]);
  const ids = new Set(r.vendors.map((v) => v.vendorId));
  return (
    <RfqDetail
      rfq={rfqView(r)}
      vendors={vendors.filter((v) => ids.has(String(v._id))).map(vendorView)}
      last={last}
      po={po ? { poNo: po.poNo, total: po.total } : null}
      today={todayIST()}
      company={{ name: info.name, address: info.address }}
      sender={user.name ?? null}
    />
  );
}
