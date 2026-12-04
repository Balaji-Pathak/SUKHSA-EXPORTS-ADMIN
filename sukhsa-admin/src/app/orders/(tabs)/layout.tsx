import type { ReactNode } from "react";
import { OrdersHeader } from "@/components/orders/OrdersHeader";

/**
 * Shared by the three Orders tabs (Orders, Order summary, Product models). "(tabs)" is a route group: it doesn't
 * change the URLs. Next.js keeps a layout on screen while moving between pages under it, so the header, the cards
 * and the tabs stay put and only the list below changes (with its own loading placeholder).
 * One order's page, its edit page and New order are outside the group and don't get this header.
 */
export default function OrdersTabsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-5">
      <div className="animate-rise space-y-5">
        <OrdersHeader />
      </div>
      {children}
    </div>
  );
}
