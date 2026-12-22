import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { Card, PageHeader, btn } from "@/components/ui/ui";
import { PoForm, type PoDraft } from "@/components/purchase/PoForm";
import { activePo, getRfq, listVendors } from "@/lib/services/purchase";
import { shiftDate, todayIST } from "@/lib/dates";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("New Purchase Order") };
export const dynamic = "force-dynamic";

/** New Purchase Order from an RFQ: the chosen vendor and their quote fill in the form. */
export default async function NewPoPage({ searchParams }: { searchParams: Promise<{ rfq?: string }> }) {
  await requireRole(PURCHASE_ROLES);
  const rfqNo = (await searchParams).rfq;
  const r = rfqNo ? await getRfq(rfqNo) : null;
  if (!r) notFound();
  const po = await activePo(String(r._id));
  if (po) redirect(`/purchase/orders/${po.poNo}`);
  if (r.status !== "awarded" || !r.award)
    return (
      <div className="animate-rise mx-auto max-w-xl space-y-5">
        <PageHeader title="New Purchase Order" />
        <Card>
          <div className="space-y-4 px-6 py-8 text-center text-sm text-ink-soft">
            <p>
              Choose the vendor on <b className="text-ink">{r.rfqNo}</b> first. The purchase order is made for the vendor you choose.
            </p>
            <Link href={`/purchase/rfq/${r.rfqNo}`} className={btn.primary}>
              Open {r.rfqNo}
            </Link>
          </div>
        </Card>
      </div>
    );

  const award = r.award;
  const rv = r.vendors.find((v) => v.vendorId === award.vendorId);
  const vendor = (await listVendors({ includeInactive: true })).find((v) => String(v._id) === award.vendorId);
  const q = rv?.quote ?? null;
  const today = todayIST();
  const draft: PoDraft = {
    rfqId: String(r._id),
    rfqNo: r.rfqNo,
    vendor: { name: vendor?.name ?? award.name, phone: vendor?.phone ?? rv?.phone ?? "", gstin: vendor?.gstin ?? null, address: vendor?.address ?? null, city: vendor?.city ?? null, contactPerson: vendor?.contactPerson ?? null },
    items: r.items.map((i) => ({ id: i.id, name: i.name, productCode: i.productCode, uom: i.uom, spec: i.spec, quantity: i.quantity, quoted: q?.rates[i.id] ?? null })),
    date: today,
    // The RFQ's "wanted by", else today + the vendor's delivery days
    deliveryBy: r.deliveryBy && r.deliveryBy >= today ? r.deliveryBy : q?.deliveryDays != null ? shiftDate(today, q.deliveryDays) : null,
    deliveryPlace: r.deliveryPlace,
    paymentTerms: q?.paymentTerms ?? r.paymentTerms,
    terms: r.terms,
    gstPercent: q?.gstPercent ?? 18,
    freight: q?.freight ?? 0,
  };
  return (
    <div className="animate-rise mx-auto max-w-6xl space-y-5">
      <PageHeader title="New Purchase Order" subtitle={`For ${draft.vendor.name}, from ${r.rfqNo}. Check the rates and terms, then create it and share it on WhatsApp.`} />
      <PoForm draft={draft} />
    </div>
  );
}
