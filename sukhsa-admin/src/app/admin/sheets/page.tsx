import type { Metadata } from "next";
import { googleStatus } from "@/lib/services/google";
import { sheetsState } from "@/lib/sheets/google-sync";
import { monthsWithData } from "@/lib/sheets/layout";
import { PageHeader } from "@/components/ui/ui";
import { SheetsCenter } from "@/components/admin/SheetsCenter";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Sheets & Export") };
export const dynamic = "force-dynamic";

const WHY: Record<string, string> = {
  state: "the sign-in took too long or was opened twice. Please try again.",
  permission_not_granted: "Google didn't grant access to create spreadsheets. Tick the permission on Google's screen.",
  no_refresh_token: "Google didn't return lasting access. Try again (you may need to remove the app under myaccount.google.com → Security → Third-party access first).",
  redirect_uri_mismatch: "this address isn't registered in Google Cloud. See the setup steps.",
};

export default async function SheetsPage({ searchParams }: { searchParams: Promise<{ google?: string; why?: string }> }) {
  const sp = await searchParams;
  const [google, state, months] = await Promise.all([googleStatus(), sheetsState(), monthsWithData()]);
  const notice =
    sp.google === "connected"
      ? { kind: "ok" as const, text: "Google account connected. Use “Sync everything” to create the sheets." }
      : sp.google === "failed"
        ? { kind: "error" as const, text: `Couldn't connect Google: ${WHY[sp.why ?? ""] ?? sp.why ?? "unknown error"}` }
        : sp.google === "cancelled"
          ? { kind: "error" as const, text: "Google connection was cancelled." }
          : null;

  return (
    <div className="animate-rise">
      <PageHeader title="Sheets & Export" subtitle="Download Excel / CSV, import edited sheets, and keep Google Sheets up to date." />
      <SheetsCenter
        months={months}
        employees={state.employees.map((e) => ({ ...e, syncedAt: e.syncedAt ? new Date(e.syncedAt).toISOString() : null }))}
        google={google.connected ? { connected: true, email: google.email, connectedAt: new Date(google.connectedAt).toISOString(), problem: google.problem } : { connected: false }}
        masters={Object.fromEntries(Object.entries(state.masters).map(([k, v]) => [k, { ...v!, syncedAt: new Date(v!.syncedAt).toISOString() }]))}
        notice={notice}
      />
    </div>
  );
}
