import type { Metadata } from "next";
import Link from "next/link";
import { COMPANY, pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Terms of use") };

export default function Terms() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 px-4 py-12 text-sm leading-relaxed text-ink-soft">
      <h1 className="text-2xl font-bold text-ink">Terms of use</h1>
      <p>This panel is for authorised {COMPANY.name} staff only. Access is granted and removed by the company&apos;s Super Admin.</p>
      <p>Use it only for company work: attendance, payroll and related records. Keep your sign-in to yourself and sign out on shared devices.</p>
      <p>Every change is recorded in the activity log. Misuse may lead to access being removed.</p>
      <p className="pt-4"><Link href="/" className="font-semibold text-brand">← Back</Link></p>
    </main>
  );
}
