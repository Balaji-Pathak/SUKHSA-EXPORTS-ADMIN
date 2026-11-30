import { redirect } from "next/navigation";

/** The PF & ESI statement is now the Payroll page itself; keep old links working. */
export default async function PfEsiRedirect({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  redirect(`/admin/payroll${month ? `?month=${encodeURIComponent(month)}` : ""}`);
}
