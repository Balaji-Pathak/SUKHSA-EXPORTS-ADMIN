import type { Metadata } from "next";
import { Logo } from "@/components/Logo";
import { OrderForm } from "@/components/orders/OrderForm";
import { StoneOrderForm } from "@/components/orders/StoneOrderForm";
import { COMPANY, pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { stoneCatalog, stoneLists } from "@/lib/services/stone-orders";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: pageTitle("Order Form"), description: `Place a product order with ${COMPANY.name}` };

/**
 * The vendor order form (public, no sign-in), replacing the Google Form.
 * One order, any number of products ("Add another product").
 */
export default async function PublicOrderPage() {
  return (
    <div className="bg-mesh min-h-dvh">
      <header className="border-b border-line bg-bg/85 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-5xl items-center px-4 sm:px-6">
          <Logo priority />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Order Form</h1>
          <p className="mt-1 text-sm text-ink-soft">Enter your name &amp; address and email once, then each product. Use <b>Add another product</b> for more products. Fields marked * are required.</p>
        </div>
        {STONE_ORDERS ? <StoneOrderForm mode="public" catalog={await stoneCatalog()} lists={await stoneLists()} /> : <OrderForm mode="public" options={await loadOrderOptions()} />}
      </main>
    </div>
  );
}
