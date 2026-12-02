import type { Metadata } from "next";
import { auth } from "@/auth";
import { gateBoard } from "@/lib/services/gate";
import { dayLabel } from "@/lib/dates";
import { PageHeader } from "@/components/ui/ui";
import { GateBoard } from "@/components/gate/GateBoard";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Gate Desk") };
export const dynamic = "force-dynamic";

/** Mark In / Pause / Resume / Out for every active employee. (Access is checked in the layout.) */
export default async function GatePage() {
  const session = await auth();
  const board = await gateBoard();

  return (
    <div className="animate-rise">
      <PageHeader title="Gate Desk" subtitle={`${dayLabel(board.today)} · all active employees`} />
      <GateBoard initial={board} />
    </div>
  );
}
