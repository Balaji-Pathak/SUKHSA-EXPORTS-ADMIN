import type { Metadata } from "next";
import { AlarmClock, CheckCircle2, ClipboardList, Coffee, Hammer, Users } from "lucide-react";
import { auth } from "@/auth";
import { gateBoard } from "@/lib/services/gate";
import { listWork, runningWork, workView } from "@/lib/services/work";
import { isValidDate, todayIST } from "@/lib/dates";
import { Badge, Card, CardHeader, DayPicker, EmptyState, PageHeader, StatCard, table } from "@/components/ui/ui";
import { AllotWork, BusyButton, MarkDoneButton, WorkStatus, WorkTable, WorkTimer, type WorkerOption } from "@/components/work/Work";

export const metadata: Metadata = { title: "Work allotment · Sukhsa Exports" };
export const dynamic = "force-dynamic";

const GATE = {
  not_in: { label: "Not in", tone: "gray" as const },
  on_duty: { label: "Inside", tone: "green" as const },
  paused: { label: "On break", tone: "amber" as const },
  done: { label: "Gone home", tone: "gray" as const },
};

/**
 * Supervisor home. Any supervisor gives any worker work with a time limit, sees who is busy
 * (and who gave it), and marks their own work done with a remark.
 */
export default async function WorkAllotment({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const date = isValidDate(sp.date) && sp.date <= today ? sp.date : today;
  const session = await auth();
  const meId = session!.user.id;
  const [board, running, dayWork, recent] = await Promise.all([gateBoard(), runningWork(), listWork({ date, limit: 500 }), listWork({ limit: 200 })]);
  const runningBy = new Map(running.map((t) => [t.employeeId, workView(t)]));
  const workers: WorkerOption[] = board.rows.map((r) => ({ id: r.employeeId, name: r.name, empCode: r.empCode, gate: r.state, running: runningBy.get(r.employeeId) ?? null }));
  const suggestions = [...new Set(recent.map((t) => t.task))].slice(0, 30);
  const doneDay = dayWork.filter((t) => t.status === "done");
  const lateDay = doneDay.filter((t) => t.result === "late").length;
  const mine = running.filter((t) => t.supervisorId === meId).length;
  const freeInside = workers.filter((w) => !w.running && (w.gate === "on_duty" || w.gate === "paused")).length;
  // Busy first (yours, then others'), then free workers who are inside, then the rest.
  const rank = (w: WorkerOption) => (w.running ? (w.running.supervisorId === meId ? 0 : 1) : w.gate === "on_duty" || w.gate === "paused" ? 2 : 3);
  const rows = [...workers].sort((a, b) => rank(a) - rank(b) || a.empCode.localeCompare(b.empCode));

  return (
    <div className="animate-rise space-y-6">
      <PageHeader
        title="Work allotment"
        subtitle="Give any worker their work with a time limit. Mark it done with a remark when it's finished."
        actions={workers.length ? <AllotWork workers={workers} meId={meId} suggestions={suggestions} primary /> : undefined}
      />

      {workers.length === 0 ? (
        <Card>
          <EmptyState icon={Users} title="No active workers yet">Accounts (Admin) adds workers under Employees.</EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Hammer} label="Working now" value={running.length} hint={`${mine} given by you`} />
            <StatCard icon={Users} label="Free & inside" value={freeInside} hint={`${board.counts.inside + board.counts.paused} inside the gate`} tone="ink" />
            <StatCard icon={CheckCircle2} label={date === today ? "Done today" : "Done that day"} value={doneDay.length} tone="ink" />
            <StatCard icon={AlarmClock} label="Finished late" value={lateDay} tone={lateDay ? "red" : "ink"} />
          </div>

          <Card>
            <CardHeader title="Workers right now" />
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>Worker</th>
                    <th className={table.th}>Gate</th>
                    <th className={table.th}>Work</th>
                    <th className={table.th}>Time</th>
                    <th className={table.th}>Status</th>
                    <th className={`${table.th} sticky right-0 bg-surface`}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const w = r.running;
                    const g = GATE[r.gate];
                    const mine2 = w?.supervisorId === meId;
                    return (
                      <tr key={r.id} className={table.row}>
                        <td className={table.tdStrong}>{r.name} <span className="font-normal text-ink-faint">· {r.empCode}</span></td>
                        <td className={table.td}><Badge tone={g.tone}>{r.gate === "paused" && <Coffee className="size-3" />}{g.label}</Badge></td>
                        <td className={`${table.td} max-w-60`}>
                          {w ? (
                            <>
                              <div className="truncate font-medium text-ink" title={w.task}>{w.task}</div>
                              <div className="text-xs text-ink-faint">{mine2 ? "Given by you" : `Given by ${w.supervisorName}`}</div>
                            </>
                          ) : (
                            <span className="text-ink-faint">No work given</span>
                          )}
                        </td>
                        <td className={table.td}>{w ? <WorkTimer w={w} /> : "—"}</td>
                        <td className={table.td}>{w ? <WorkStatus w={w} /> : <Badge>Free</Badge>}</td>
                        <td className={`${table.td} sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]`}>
                          {!w ? (
                            <AllotWork workers={workers} meId={meId} fixed={r.id} suggestions={suggestions} />
                          ) : mine2 ? (
                            <MarkDoneButton w={w} />
                          ) : (
                            <BusyButton worker={r} w={w} meId={meId} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader title="Work history" action={<DayPicker date={date} basePath="/supervisor" />} />
            {dayWork.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No work given on this day" />
            ) : (
              <WorkTable items={dayWork.map(workView)} meId={meId} />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
