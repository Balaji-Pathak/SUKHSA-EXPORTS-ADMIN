import type { Metadata } from "next";
import Link from "next/link";
import { DoorOpen, ShieldCheck } from "lucide-react";
import { auth } from "@/auth";
import { gateBoard } from "@/lib/services/gate";
import { btn } from "@/components/ui/ui";
import { GateBoard } from "@/components/gate/GateBoard";
import { CopyGuardLink, LiveClock } from "@/components/gate/LiveClock";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Gate Desk") };
export const dynamic = "force-dynamic";

/**
 * Mark In / Pause / Resume / Out for every active employee. (Access is checked in the layout.)
 * Header: title and the guard tools on the left (staff only; Manage guards for Admin / CEO), the live clock on the right.
 */
export default async function GatePage() {
  const [session, board] = await Promise.all([auth(), gateBoard()]);
  const role = session?.user?.role;
  const staff = role !== "guard";
  const canManage = role === "admin" || role === "super_admin";

  return (
    <div className="animate-rise space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface shadow-soft">
        {/* soft brand glow behind the clock */}
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-brand/10 blur-3xl" />
        <div className="relative grid gap-6 p-6 sm:p-7 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">
              <DoorOpen className="size-3.5" /> {staff ? "HR Management" : "Gate"}
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Gate Desk</h1>
            <p className="mt-1 text-sm text-ink-soft">Mark In, Break and Out for every active employee.</p>
            {staff && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <CopyGuardLink />
                {canManage && (
                  <Link href="/admin/guards" className={btn.secondary}>
                    <ShieldCheck className="size-4" /> Manage guards
                  </Link>
                )}
              </div>
            )}
          </div>
          <div className="border-t border-line pt-5 md:border-l md:border-t-0 md:pl-8 md:pt-0">
            <LiveClock />
          </div>
        </div>
      </section>
      <GateBoard initial={board} />
    </div>
  );
}
