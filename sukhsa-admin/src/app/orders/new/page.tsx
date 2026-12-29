import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/ui";
import { OrderForm } from "@/components/orders/OrderForm";
import { StoneOrderForm } from "@/components/orders/StoneOrderForm";
import { pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { stoneCatalog, stoneLists } from "@/lib/services/stone-orders";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: pageTitle("New order") };

/** Staff enter an order (e.g. one received by phone). Vendors use the public link /order-form. */
export default async function NewOrderPage() {
  return (
    <div className="animate-rise mx-auto max-w-5xl">
      <PageHeader title="New order" subtitle="Order details once, then add as many products as needed." />
      {STONE_ORDERS ? <StoneOrderForm mode="panel" catalog={await stoneCatalog()} lists={await stoneLists()} /> : <OrderForm mode="panel" options={await loadOrderOptions()} />}
    </div>
  );
}
