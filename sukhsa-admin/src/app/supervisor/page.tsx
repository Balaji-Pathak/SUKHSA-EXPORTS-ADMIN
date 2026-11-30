import type { Metadata } from "next";
import { AlarmClock, CheckCircle2, ClipboardList, Coffee, Hammer, Users } from "lucide-react";
import { auth } from "@/auth";
import { teamEmployeeIds } from "@/lib/services/teams";
import { gateBoard } from "@/lib/services/gate";
import { listWork, runningFor, workView } from "@/lib/services/work";
import { isValidDate, todayIST } from "@/lib/dates";
import { Badge, Card, CardHeader, DayPicker, EmptyState, PageHeader, StatCard, table } from "@/components/ui/ui";
import { AllotWorkButton, MarkDoneButton, WorkStatus, WorkTable, WorkTimer } from "@/components/work/Work";

export const metadata: Metadata = { title: "Work allotment · Sukhsa Exports" };
export const dynamic = "force-dynamic";

const GATE = {
  not_in: { label: "Not in", tone: "gray" as const },
  on_duty: { label: "Inside", tone: "green" as const },
  paused: { label: "On break", tone: "amber" as const },
  done: { label: "Gone home", tone: "gray" as const },
};

/**
 * Supervisor home: give each worker in the team their work with a time limit,
 * watch who is working, and mark work done with a remark.
 */
export default async function WorkAllotment({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const date = isValidDate(sp.date) && sp.date <= today ? sp.date : today;
  const session = await auth();
  const me = session!.user;
  const team = await teamEmployeeIds(me.id);
  const [board, running, dayWork, recent] = await Promise.all([
    gateBoard(team),
    runningFor(team),
    listWork({ supervisorId: me.id, date, limit: 300 }),
    listWork({ supervisorId: me.id, limit: 150 }),
  ]);
  const runningBy = new Map(running.map((t) => [t.employeeId, workView(t)]));
  const suggestions = [...new Set(recent.map((t) => t.task))].slice(0, 30);
  const doneDay = dayWork.filter((t) => t.status === "done");
  const lateDay = doneDay.filter((t) => t.result === "late").length;

  return (
    <div className="animate-rise space-y-6">
      <PageHeader title="Work allotment" subtitle="Give your workers their work with a time limit. Mark it done with a remark when it's finished." />

      {team.length === 0 ? (
        <Card>
          <EmptyState icon={Users} title="No workers in your team yet">Ask Accounts (Admin) to add your workers to your team under Supervisors.</EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Users} label="Team" value={team.length} hint={`${board.counts.inside} inside now`} tone="ink" />
            <StatCard icon={Hammer} label="Working now" value={running.length} hint={`${team.length - running.length} free`} />
            <StatCard icon={CheckCircle2} label={date === today ? "Done today" : "Done that day"} value={doneDay.length} tone="ink" />
            <StatCard icon={AlarmClock} label="Finished late" value={lateDay} tone={lateDay ? "red" : "ink"} />
          </div>

          <Card>
            <CardHeader title="Your team right now" />
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>Worker</th>
                    <th className={table.th}>Gate</th>
                    <th className={table.th}>Work</th>
                    <th className={table.th}>Time</th>
                    <th className={table.th}>Status</th>
                    <th className={table.th}></th>
                  </tr>
                </thead>
                <tbody>
                  {board.rows.map((r) => {
                    const w = runningBy.get(r.employeeId);
                    const g = GATE[r.state];
                    return (
                      <tr key={r.employeeId} className={table.row}>
                        <td className={table.tdStrong}>{r.name} <span className="font-normal text-ink-faint">· {r.empCode}</span></td>
                        <td className={table.td}><Badge tone={g.tone}>{r.state === "paused" && <Coffee className="size-3" />}{g.label}</Badge></td>
                        <td className={`${table.td} max-w-56 truncate font-medium text-ink`} title={w?.task}>{w ? w.task : <span className="font-normal text-ink-faint">No work given</span>}</td>
                        <td className={table.td}>{w ? <WorkTimer w={w} /> : "—"}</td>
                        <td className={table.td}>{w ? <WorkStatus w={w} /> : <Badge>Free</Badge>}</td>
                        <td className={`${table.td} text-right`}>
                          {w ? <MarkDoneButton w={w} /> : <AllotWorkButton worker={{ id: r.employeeId, name: r.name, empCode: r.empCode }} suggestions={suggestions} />}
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
              <EmptyState icon={ClipboardList} title="No work allotted on this day" />
            ) : (
              <WorkTable items={dayWork.map(workView)} markDone />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
