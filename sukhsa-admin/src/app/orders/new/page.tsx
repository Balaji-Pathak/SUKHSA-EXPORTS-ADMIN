import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/ui";
import { OrderForm } from "@/components/orders/OrderForm";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("New order") };

/** Staff enter an order (e.g. one received by phone). Vendors use the public link /order-form. */
export default function NewOrderPage() {
  return (
    <div className="animate-rise mx-auto max-w-5xl">
      <PageHeader title="New order" subtitle="Order details once, then add as many products as needed." />
      <OrderForm mode="panel" />
    </div>
  );
}
