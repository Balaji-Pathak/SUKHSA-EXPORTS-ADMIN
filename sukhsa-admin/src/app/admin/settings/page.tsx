import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/ui";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { SettingsMore } from "@/components/admin/SettingsMore";
import { PageAccessForm } from "@/components/admin/PageAccessForm";
import { getPageAccess } from "@/lib/services/page-access";
import { auth } from "@/auth";
import { getConfig, getLogo, getSettings } from "@/lib/services/settings";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Settings", " Admin") };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [settings, config, logo, session] = await Promise.all([getSettings(), getConfig(), getLogo(), auth()]);
  // Page access: the CEO only (Admin never sees or changes who can open what)
  const access = session?.user?.role === "super_admin" ? await getPageAccess() : null;
  return (
    <div className="animate-rise">
      <PageHeader title="Settings" subtitle={`${COMPANY.name} switches, logo, company details and lists. Months already submitted keep the switches they were submitted with; saved entries keep what they saved.`} />
      <div className="flex flex-col gap-4">
        <SettingsForm initial={settings} />
        <SettingsMore initial={config} hasLogo={!!logo} stoneOrders={STONE_ORDERS} productionSetup={WORK_MANAGEMENT} />
        {access && <PageAccessForm initial={access} />}
      </div>
    </div>
  );
}
