import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getOrder, orderView } from "@/lib/services/orders";
import { pageTitle } from "@/lib/company";
import { PageHeader } from "@/components/ui/ui";
import { OrderForm } from "@/components/orders/OrderForm";
import { StoneOrderForm } from "@/components/orders/StoneOrderForm";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { stoneCatalog, stoneLists } from "@/lib/services/stone-orders";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ orderNo: string }> }): Promise<Metadata> {
  return { title: pageTitle(`Edit ${(await params).orderNo} · Orders`) };
}

/** Edit an order (CEO, Admin, Supervisor; guards never reach /orders): the order form with everything filled in. */
export default async function EditOrderPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const o = await getOrder(orderNo).catch(() => null);
  if (!o) notFound();
  const v = orderView(o);
  return (
    <div className="animate-rise mx-auto max-w-5xl">
      <Link href={`/orders/${o.orderNo}`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-brand">
        <ArrowLeft className="size-4" /> Back to {o.orderNo}
      </Link>
      <PageHeader title={`Edit order ${o.orderNo}`} subtitle="Change the name &amp; address, email or any product; add or remove products. Delivered products stay delivered." />
      {STONE_ORDERS ? (
        <StoneOrderForm mode="panel" catalog={await stoneCatalog()} lists={await stoneLists()} edit={{ id: v.id, orderNo: v.orderNo, address: v.address, email: v.email ?? "", items: v.items }} />
      ) : (
      <OrderForm
        options={await loadOrderOptions()}
        mode="panel"
        edit={{
          id: v.id,
          orderNo: v.orderNo,
          address: v.address,
          email: v.email ?? "",
          items: v.items.map((it) => ({ ...it, variant: it.variant ?? "", glass: it.glass ?? null, modelCode: it.modelCode ?? null, specialRequirements: it.specialRequirements ?? null, note: it.note ?? "" })),
        }}
      />
      )}
    </div>
  );
}
