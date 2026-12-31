import type { Metadata } from "next";
import { auth } from "@/auth";
import { ceoOverview } from "@/lib/services/ceo";
import { businessOverview } from "@/lib/services/business";
import { dayLabel } from "@/lib/dates";
import { PageHeader } from "@/components/ui/ui";
import { OverviewBoard } from "@/components/overview/OverviewBoard";
import { getLayout } from "@/lib/services/dashboard-layout";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Overview") };
export const dynamic = "force-dynamic";

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/**
 * Supervisor home: the same overview as the CEO and Admin (gate, production, orders, stock alerts),
 * with no pay figures. Links go to the Supervisor's own pages. Work allotment is at /supervisor/work.
 */
export default async function SupervisorOverview() {
  const [p, b, session] = await Promise.all([ceoOverview(), businessOverview(), auth()]);
  const layout = await getLayout(session!.user.id, "supervisor");
  const first = (session?.user?.name ?? session?.user?.email ?? "").split(/[\s@]/)[0];
  return (
    <div className="animate-rise space-y-1">
      <PageHeader title={`${greeting()}, ${first}`} subtitle={`${COMPANY.name} overview · ${dayLabel(p.today)}`} />
      <OverviewBoard p={p} b={b} approvals={false} layout={layout.items} custom={layout.custom} supervisor />
    </div>
  );
}
