import type { Metadata } from "next";
import { auth } from "@/auth";
import { ceoOverview } from "@/lib/services/ceo";
import { businessOverview } from "@/lib/services/business";
import { dayLabel } from "@/lib/dates";
import { PageHeader } from "@/components/ui/ui";
import { OverviewBoard } from "@/components/overview/OverviewBoard";
import { getLayout } from "@/lib/services/dashboard-layout";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("CEO Overview") };
export const dynamic = "force-dynamic";

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The CEO's overview: payroll approvals first (in Needs attention), then every area in the sidebar's order. */
export default async function CeoOverview() {
  const [p, b, session] = await Promise.all([ceoOverview(), businessOverview(), auth()]);
  const layout = await getLayout(session!.user.id, session!.user.role);
  const first = (session?.user?.name ?? session?.user?.email ?? "").split(/[\s@]/)[0];
  return (
    <div className="animate-rise space-y-1">
      <PageHeader title={`${greeting()}, ${first}`} subtitle={`Company overview · ${dayLabel(p.today)}`} />
      <OverviewBoard p={p} b={b} approvals layout={layout.items} custom={layout.custom} />
    </div>
  );
}
