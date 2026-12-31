import type { Metadata } from "next";
import { Suspense } from "react";
import { Building2, CalendarClock, ListChecks, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/ui/ui";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { SettingsMore } from "@/components/admin/SettingsMore";
import { SettingsTabs, type SettingsTab } from "@/components/admin/SettingsTabs";
import { PageAccessForm } from "@/components/admin/PageAccessForm";
import { getPageAccess } from "@/lib/services/page-access";
import { auth } from "@/auth";
import { getConfig, getLogo, getSettings } from "@/lib/services/settings";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Settings", " Admin") };
export const dynamic = "force-dynamic";

/** Settings in tabs: Payroll & attendance · Company · Lists & setup · Page access (CEO only). */
export default async function SettingsPage() {
  const [settings, config, logo, session] = await Promise.all([getSettings(), getConfig(), getLogo(), auth()]);
  // Page access: the CEO only (Admin never sees or changes who can open what)
  const access = session?.user?.role === "super_admin" ? await getPageAccess() : null;
  const more = { initial: config, hasLogo: !!logo, stoneOrders: STONE_ORDERS, productionSetup: WORK_MANAGEMENT };

  const tabs: SettingsTab[] = [
    {
      id: "payroll",
      label: "Payroll & attendance",
      icon: <CalendarClock className="size-4" />,
      hint: "PF, ESI, PL and overtime switches, and the times a new attendance day starts with. Months already submitted keep the switches they were submitted with.",
      content: (
        <div className="flex flex-col gap-4">
          <SettingsForm initial={settings} />
          <SettingsMore {...more} show={["times"]} />
        </div>
      ),
    },
    {
      id: "company",
      label: "Company",
      icon: <Building2 className="size-4" />,
      hint: "Logo and company details printed on payslips, POs and RFQs.",
      content: <SettingsMore {...more} show={["logo", "company"]} />,
    },
    {
      id: "lists",
      label: "Lists & setup",
      icon: <ListChecks className="size-4" />,
      hint: "Where pick lists and Daily Production parts are kept. Saved entries keep what they saved.",
      content: <SettingsMore {...more} show={["links"]} />,
    },
    ...(access
      ? [
          {
            id: "access",
            label: "Page access",
            icon: <ShieldCheck className="size-4" />,
            hint: "Which pages Admin and Supervisor can open. Only you see this tab.",
            content: <PageAccessForm initial={access} />,
          },
        ]
      : []),
  ];

  return (
    <div className="animate-rise">
      <PageHeader title="Settings" subtitle={`${COMPANY.name} switches, logo, company details and lists.`} />
      <Suspense>
        <SettingsTabs tabs={tabs} />
      </Suspense>
    </div>
  );
}
