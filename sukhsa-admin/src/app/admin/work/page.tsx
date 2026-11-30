import Link from "next/link";
import type { Metadata } from "next";
import { AlarmClock, CheckCircle2, ClipboardList, Hammer, Timer } from "lucide-react";
import { listSupervisors } from "@/lib/services/teams";
import { listWork, workView } from "@/lib/services/work";
import { isValidDate, todayIST } from "@/lib/dates";
import { Card, DayPicker, EmptyState, PageHeader, StatCard } from "@/components/ui/ui";
import { WorkTable } from "@/components/work/Work";

export const metadata: Metadata = { title: "Work allotment · Sukhsa Exports" };
export const dynamic = "force-dynamic";

/** Admin / CEO: every supervisor's allotted work for a day. View, edit, delete. */
export default async function AdminWork({ searchParams }: { searchParams: Promise<{ date?: string; supervisor?: string; status?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const date = isValidDate(sp.date) && sp.date <= today ? sp.date : today;
  const status = sp.status === "working" || sp.status === "done" ? sp.status : undefined;
  const [sups, all] = await Promise.all([listSupervisors(), listWork({ date, supervisorId: sp.supervisor || undefined, limit: 500 })]);
  const items = status ? all.filter((t) => t.status === status) : all;
  const working = all.filter((t) => t.status === "working").length;
  const done = all.filter((t) => t.status === "done");
  const late = done.filter((t) => t.result === "late").length;
  const onTime = done.length - late;
  const supName = sups.find((s) => s.id === sp.supervisor)?.name;

  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ date, supervisor: sp.supervisor, status, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/admin/work?${q}`;
  };
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

  return (
    <div className="animate-rise space-y-6">
      <PageHeader
        title="Work allotment"
        subtitle={supName ? `Work given by ${supName}` : "Work given by supervisors to their teams. You can edit or delete any entry."}
        actions={<DayPicker date={date} basePath="/admin/work" params={{ supervisor: sp.supervisor, status }} />}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ClipboardList} label="Work allotted" value={all.length} tone="ink" />
        <StatCard icon={Hammer} label="Working now" value={working} />
        <StatCard icon={CheckCircle2} label="Done in time" value={onTime} tone="ink" />
        <StatCard icon={AlarmClock} label="Done late" value={late} tone={late ? "red" : "ink"} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ supervisor: undefined })} className={chip(!sp.supervisor)}>All supervisors</Link>
        {sups.map((s) => (
          <Link key={s.id} href={href({ supervisor: s.id })} className={chip(sp.supervisor === s.id)}>{s.name}</Link>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <Link href={href({ status: undefined })} className={chip(!status)}>Any status</Link>
        <Link href={href({ status: "working" })} className={chip(status === "working")}>Working</Link>
        <Link href={href({ status: "done" })} className={chip(status === "done")}>Done</Link>
      </div>

      <Card>
        {items.length === 0 ? (
          <EmptyState icon={Timer} title="No work on this day">Supervisors allot work from their Work allotment page.</EmptyState>
        ) : (
          <WorkTable items={items.map(workView)} manage showSupervisor />
        )}
      </Card>
    </div>
  );
}
