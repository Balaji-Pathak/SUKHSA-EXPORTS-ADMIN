import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/ui";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { getSettings } from "@/lib/services/settings";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Settings", " Admin") };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const settings = await getSettings();
  return (
    <div className="animate-rise">
      <PageHeader title="Settings" subtitle={`Switch ${COMPANY.name} features on or off. Months already submitted keep the switches they were submitted with.`} />
      <SettingsForm initial={settings} />
    </div>
  );
}
