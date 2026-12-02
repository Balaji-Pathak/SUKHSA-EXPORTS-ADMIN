import type { Metadata } from "next";
import Link from "next/link";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Privacy policy") };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-12 text-sm leading-relaxed text-ink-soft">
      <h1 className="text-2xl font-bold text-ink">Privacy policy</h1>
      <p>The {COMPANY.name} Admin Panel is an internal, company-owned system used only by approved {COMPANY.name} staff.</p>
      <h2 className="pt-2 font-bold text-ink">What we store</h2>
      <p>Staff names, email addresses and roles; employee records, attendance and payroll data; and an activity log of changes made in the panel.</p>
      <h2 className="pt-2 font-bold text-ink">Google sign-in and Google Sheets</h2>
      <p>
        Google sign-in is used only to confirm your email address against the approved user list. If an Admin connects the company Google account for Sheets, the panel
        requests access only to spreadsheets it creates itself (the <code>drive.file</code> permission). It cannot read or change any other file in Google Drive. The access token is stored encrypted and can be
        removed at any time with “Disconnect” on the Sheets &amp; Export page or under your Google account&apos;s third-party access settings.
      </p>
      <h2 className="pt-2 font-bold text-ink">Sharing</h2>
      <p>Data is not sold or shared with anyone outside {COMPANY.name}. It is stored in the company&apos;s own database and Google Drive.</p>
      <h2 className="pt-2 font-bold text-ink">Contact</h2>
      <p>Questions or removal requests: contact the {COMPANY.name} office administrator.</p>
      <p className="pt-4"><Link href="/" className="font-semibold text-brand">← Back</Link></p>
    </main>
  );
}
