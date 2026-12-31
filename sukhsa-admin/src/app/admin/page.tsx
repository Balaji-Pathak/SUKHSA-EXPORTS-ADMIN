import type { Metadata } from "next";
import { auth } from "@/auth";
import { ceoOverview } from "@/lib/services/ceo";
import { businessOverview } from "@/lib/services/business";
import { getOverview } from "@/lib/services/overview";
import { currentMonthIST, dayLabel } from "@/lib/dates";
import { PageHeader } from "@/components/ui/ui";
import { OverviewBoard } from "@/components/overview/OverviewBoard";
import { getLayout } from "@/lib/services/dashboard-layout";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Overview", " Admin") };
export const dynamic = "force-dynamic";

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/**
 * Admin's overview: the same condensed board as the CEO's (sidebar order), without approving payroll.
 * Past months are on the Attendance and Payroll pages (each has its own month picker).
 */
export default async function Overview() {
  const [p, b, hr, session] = await Promise.all([ceoOverview(), businessOverview(), getOverview(currentMonthIST()), auth()]);
  const layout = await getLayout(session!.user.id, session!.user.role);
  const first = (session?.user?.name ?? session?.user?.email ?? "").split(/[\s@]/)[0];
  return (
    <div className="animate-rise space-y-1">
      <PageHeader title={`${greeting()}, ${first}`} subtitle={`${COMPANY.name} overview · ${dayLabel(p.today)}`} />
      <OverviewBoard p={p} b={b} approvals={false} shortShifts={hr.alerts.shortShiftsThisMonth} layout={layout.items} custom={layout.custom} />
    </div>
  );
}
