import Link from "next/link";
import { AlarmClock, CalendarCheck2, CalendarClock, CheckCircle2, PackageMinus, Plus } from "lucide-react";
import { auth } from "@/auth";
import { orderFigures } from "@/lib/services/orders";
import { todayIST } from "@/lib/dates";
import { DUE_SOON_DAYS } from "@/lib/orders/fields";
import { isPartialOrder, orderStats, pendingPcs } from "@/lib/orders/order-stats";
import { PageHeader, StatCard, btn } from "@/components/ui/ui";
import { CopyFormLink } from "./OrderActions";
import { ImportSheetModelsButton, ModelEditorButton } from "./ModelEditor";
import { GroupLink, PartialLink, OrdersTabs, TabActions, TabSubtitle } from "./OrdersNav";

const pcs = (n: number) => `${n.toLocaleString("en-IN")} pcs`;

/**
 * The top of every Orders tab (Orders, Order summary, Product models): title, the cards, then the tabs.
 * Rendered once by the tabs' shared layout (app/orders/(tabs)/layout.tsx), so switching tabs only loads the list
 * below. The figures are read again when the Orders section is opened or the page is refreshed (router.refresh()
 * after a save also refreshes them). Each card opens Order summary filtered to it;
 * "Due orders" (partly sent, the rest still to send) opens the order list filtered to them.
 */
export async function OrdersHeader() {
  const [figures, session] = await Promise.all([orderFigures(), auth()]);
  const s = orderStats(figures, todayIST());
  const partial = figures.filter(isPartialOrder);
  const role = session?.user?.role;
  const canManage = role === "admin" || role === "super_admin";
  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={<TabSubtitle />}
        actions={
          <TabActions
            orders={
              <>
                <CopyFormLink />
                <Link href="/orders/new" className={btn.primary}><Plus className="size-4" /> New order</Link>
              </>
            }
            models={canManage ? <><ImportSheetModelsButton /><ModelEditorButton /></> : null}
          />
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <PartialLink>
          <StatCard icon={PackageMinus} label="Partially delivered" value={partial.length} hint={partial.length ? `${pcs(pendingPcs(partial))} still to send` : "None part-done"} tone={partial.length ? "accent" : "ink"} />
        </PartialLink>
        <GroupLink group="overdue">
          <StatCard icon={AlarmClock} label="Overdue" value={s.overdue.orders} hint={`${pcs(s.overdue.pcs)} pending`} tone={s.overdue.orders ? "red" : "ink"} />
        </GroupLink>
        <GroupLink group="soon">
          <StatCard icon={CalendarClock} label={`Due in ${DUE_SOON_DAYS} days`} value={s.soon.orders} hint={`${pcs(s.soon.pcs)} pending`} tone="accent" />
        </GroupLink>
        <GroupLink group="upcoming">
          <StatCard icon={CalendarCheck2} label="Upcoming" value={s.upcoming.orders} hint={`${pcs(s.upcoming.pcs)} pending`} />
        </GroupLink>
        <GroupLink group="delivered">
          <StatCard icon={CheckCircle2} label="Delivered" value={s.delivered.orders} hint={`${pcs(s.delivered.pcs)} delivered`} tone="ink" />
        </GroupLink>
      </div>
      <OrdersTabs />
    </>
  );
}
