import type { Metadata } from "next";
import { CalendarClock, CalendarDays, CalendarPlus, History, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { auth } from "@/auth";
import { listEmployees } from "@/lib/services/employees";
import { listWork, workView } from "@/lib/services/work";
import { dayLabel, isValidDate, shiftDate, todayIST } from "@/lib/dates";
import { Card, CardHeader, DayPicker, PageHeader } from "@/components/ui/ui";
import { AllotWorkButton, WorkTable, type EmployeeOption, type WorkItem } from "@/components/work/Work";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Work allotment") };
export const dynamic = "force-dynamic";

/**
 * Supervisor home: a simple production plan. Give any employee work for any day (today or ahead),
 * see it by Today / Tomorrow / Upcoming, and mark it done with a remark.
 */
export default async function WorkAllotment({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const today = todayIST();
  const tomorrow = shiftDate(today, 1);
  const yesterday = shiftDate(today, -1);
  const past = isValidDate(sp.date) && sp.date < today ? sp.date : yesterday;
  const session = await auth();
  const meId = session!.user.id;
  // The CEO (and Admin) can look in here too: they also get the completion controls (Not started / Partially done / Done).
  const admin = session!.user.role === "super_admin" || session!.user.role === "admin";

  const [employees, ahead, notDone, pastDay] = await Promise.all([
    listEmployees({ active: true }),
    listWork({ from: today, limit: 1000 }),
    listWork({ from: shiftDate(today, -30), to: yesterday, status: "planned", limit: 300 }),
    listWork({ date: past, limit: 300 }),
  ]);
  const options = employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode }));
  const view = (list: typeof ahead) => list.map(workView);
  const todays = view(ahead.filter((t) => t.date === today));
  const tomorrows = view(ahead.filter((t) => t.date === tomorrow));
  const upcoming = view(ahead.filter((t) => t.date > tomorrow));

  return (
    <div className="animate-rise space-y-6">
      <PageHeader
        title="Work allotment"
        subtitle="Plan work for any employee, for today or any day ahead. Mark it done with a remark."
        actions={<AllotWorkButton employees={options} />}
      />

      <Section icon={CalendarDays} title={`Today · ${dayLabel(today)}`} items={todays} meId={meId} admin={admin} employees={options} empty="No work planned for today." />
      <Section icon={CalendarPlus} title={`Tomorrow · ${dayLabel(tomorrow)}`} items={tomorrows} meId={meId} admin={admin} employees={options} empty="Nothing planned for tomorrow yet." />
      <Section icon={CalendarClock} title="Upcoming" items={upcoming} meId={meId} admin={admin} employees={options} showDate empty="Nothing planned further ahead." />
      {notDone.length > 0 && (
        <Section icon={TriangleAlert} title="Not done from earlier days" items={view(notDone).reverse()} meId={meId} admin={admin} employees={options} showDate empty="" />
      )}

      <Card>
        <CardHeader title="Past days" action={<DayPicker date={past} basePath="/supervisor/work" />} />
        {pastDay.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-ink-faint"><History className="size-4" /> No work on {dayLabel(past)}.</p>
        ) : (
          <WorkTable items={view(pastDay)} meId={meId} admin={admin} employees={options} />
        )}
      </Card>
    </div>
  );
}

function Section({ icon: Icon, title, items, meId, admin, employees, showDate = false, empty }: { icon: LucideIcon; title: string; items: WorkItem[]; meId: string; admin: boolean; employees: EmployeeOption[]; showDate?: boolean; empty: string }) {
  const done = items.filter((w) => w.status === "done").length;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink"><Icon className="size-4 text-brand" /> {title}</h2>
        {items.length > 0 && <span className="text-xs text-ink-faint">{items.length} {items.length === 1 ? "entry" : "entries"}{done ? ` · ${done} done` : ""}</span>}
      </div>
      {items.length === 0 ? <p className="px-5 py-6 text-sm text-ink-faint">{empty}</p> : <WorkTable items={items} meId={meId} admin={admin} employees={employees} showDate={showDate} />}
    </Card>
  );
}
