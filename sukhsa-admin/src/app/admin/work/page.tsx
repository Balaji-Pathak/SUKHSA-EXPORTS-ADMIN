import Link from "next/link";
import type { Metadata } from "next";
import { CheckCircle2, ClipboardList, Clock, TriangleAlert } from "lucide-react";
import { listSupervisors } from "@/lib/services/supervisors";
import { listWork, workView } from "@/lib/services/work";
import { isValidDate, todayIST } from "@/lib/dates";
import { Card, DayPicker, EmptyState, PageHeader, StatCard } from "@/components/ui/ui";
import { WorkTable } from "@/components/work/Work";

export const metadata: Metadata = { title: "Work allotment · Sukhsa Exports" };
export const dynamic = "force-dynamic";

/** Admin / CEO: the work plan for any day (past, today or ahead). See, edit, mark done, delete. */
export default async function AdminWork({ searchParams }: { searchParams: Promise<{ date?: string; supervisor?: string; status?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const date = isValidDate(sp.date) ? sp.date : today;
  const status = sp.status === "planned" || sp.status === "done" ? sp.status : undefined;
  const [sups, all] = await Promise.all([listSupervisors(), listWork({ date, supervisorId: sp.supervisor || undefined, limit: 1000 })]);
  const items = status ? all.filter((t) => t.status === status) : all;
  const done = all.filter((t) => t.status === "done").length;
  const open = all.length - done;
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
        subtitle={supName ? `Work planned by ${supName}` : "Work planned by supervisors, by day. You can edit, mark done or delete any entry."}
        actions={<DayPicker date={date} basePath="/admin/work" params={{ supervisor: sp.supervisor, status }} allowFuture />}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={ClipboardList} label="Work planned" value={all.length} tone="ink" />
        <StatCard icon={CheckCircle2} label="Done" value={done} />
        {date < today ? (
          <StatCard icon={TriangleAlert} label="Not done" value={open} tone={open ? "red" : "ink"} />
        ) : (
          <StatCard icon={Clock} label="Still to do" value={open} tone="accent" />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ supervisor: undefined })} className={chip(!sp.supervisor)}>All supervisors</Link>
        {sups.map((s) => (
          <Link key={s.id} href={href({ supervisor: s.id })} className={chip(sp.supervisor === s.id)}>{s.name}</Link>
        ))}
        <span className="mx-1 h-5 w-px bg-line" />
        <Link href={href({ status: undefined })} className={chip(!status)}>Any status</Link>
        <Link href={href({ status: "planned" })} className={chip(status === "planned")}>Not done</Link>
        <Link href={href({ status: "done" })} className={chip(status === "done")}>Done</Link>
      </div>

      <Card>
        {items.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No work on this day">Supervisors plan work from their Work allotment page.</EmptyState>
        ) : (
          <WorkTable items={items.map(workView)} admin />
        )}
      </Card>
    </div>
  );
}
