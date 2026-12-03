"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarDays, CheckCircle2, CircleDashed, ClipboardList, History, PieChart, RotateCcw, Search, TriangleAlert, type LucideIcon } from "lucide-react";
import { Card, EmptyState, field } from "@/components/ui/ui";
import { dayLabel, shiftDate, todayIST } from "@/lib/dates";
import { WorkTable, type EmployeeOption, type WorkItem } from "./Work";
import { PROGRESS_LABEL, type WorkProgress } from "@/lib/work-progress";

export type Range = "all" | "today" | "tomorrow" | "week" | "upcoming" | "past" | "custom";
/** Status as people see it, worked out from the saved status and the work date. */
export type Stage = "upcoming" | "today" | "overdue" | "done";
export interface WorkFilters {
  range: Range;
  from: string;
  to: string;
  status: Stage | "";
  /** Completion: not started / partially done / done */
  prog: WorkProgress | "";
  sup: string;
  emp: string;
}

const PROGRESSES: WorkProgress[] = ["not_started", "partial", "done"];
const progressOf = (w: WorkItem): WorkProgress => w.progress ?? (w.status === "done" ? "done" : "not_started");

const RANGES: [Range, string][] = [
  ["all", "All dates"],
  ["today", "Today"],
  ["tomorrow", "Tomorrow"],
  ["week", "This week"],
  ["upcoming", "Upcoming"],
  ["past", "Past days"],
  ["custom", "Custom range"],
];
const STAGES: [Stage, string][] = [
  ["upcoming", "Planned (ahead)"],
  ["today", "To do today"],
  ["overdue", "Not done (earlier day)"],
  ["done", "Done"],
];

export function stageOf(w: WorkItem, today: string): Stage {
  if (w.status === "done") return "done";
  return w.date > today ? "upcoming" : w.date === today ? "today" : "overdue";
}

/** Monday–Sunday of the week holding `d`. */
function weekOf(d: string) {
  const [y, m, day] = d.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, day)).getUTCDay() + 6) % 7; // Monday = 0
  return { from: shiftDate(d, -dow), to: shiftDate(d, 6 - dow) };
}

function dateWindow(f: WorkFilters, today: string): { from?: string; to?: string } {
  switch (f.range) {
    case "today": return { from: today, to: today };
    case "tomorrow": { const t = shiftDate(today, 1); return { from: t, to: t }; }
    case "week": return weekOf(today);
    case "upcoming": return { from: shiftDate(today, 1) };
    case "past": return { to: shiftDate(today, -1) };
    case "custom": return { from: f.from || undefined, to: f.to || undefined };
    default: return {};
  }
}

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

/**
 * Admin / CEO work dashboard: every piece of work (past, today, ahead) with filters that work together
 * and update the list at once. The filters are kept in the address bar so a view can be shared or reloaded.
 */
export function WorkDashboard({
  items,
  initial,
  loadedFrom,
  supervisors,
  employees,
}: {
  items: WorkItem[];
  initial: WorkFilters;
  /** Earliest work date loaded from the server; a custom range before it reloads with older work. */
  loadedFrom: string;
  supervisors: { id: string; name: string }[];
  /** Active employees, for moving work to someone else in the Edit form */
  employees: EmployeeOption[];
}) {
  const router = useRouter();
  const [f, setF] = useState<WorkFilters>(initial);
  const [q, setQ] = useState("");
  const [loadingOlder, startOlder] = useTransition();
  const today = todayIST();
  const set = (p: Partial<WorkFilters>) => setF((x) => ({ ...x, ...p }));

  // Keep the filters in the address bar (no reload); fetch older work when a custom range needs it.
  useEffect(() => {
    const p = new URLSearchParams();
    if (f.range !== "all") p.set("range", f.range);
    if (f.range === "custom" && f.from) p.set("from", f.from);
    if (f.range === "custom" && f.to) p.set("to", f.to);
    if (f.status) p.set("status", f.status);
    if (f.prog) p.set("progress", f.prog);
    if (f.sup) p.set("supervisor", f.sup);
    if (f.emp) p.set("employee", f.emp);
    const url = `/admin/work${p.size ? `?${p}` : ""}`;
    if (f.range === "custom" && f.from && f.from < loadedFrom) startOlder(() => router.replace(url, { scroll: false }));
    else window.history.replaceState(window.history.state, "", url);
  }, [f, loadedFrom, router]);

  // Supervisors: everyone with the role, plus anyone who gave work but no longer has it.
  const supOptions = useMemo(() => {
    const m = new Map(supervisors.map((s) => [s.id, s.name]));
    for (const w of items) if (!m.has(w.supervisorId)) m.set(w.supervisorId, w.supervisorName);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [items, supervisors]);
  const empOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const w of items) m.set(w.employeeId, `${w.employeeName} · ${w.empCode}`);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  // Who-filters (supervisor, employee, search) apply to the summary too; date and status don't, so upcoming work always shows there.
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const byWho = items.filter(
    (w) =>
      (!f.sup || w.supervisorId === f.sup) &&
      (!f.emp || w.employeeId === f.emp) &&
      words.every((t) => `${w.description} ${w.employeeName} ${w.empCode} ${w.supervisorName} ${w.remark ?? ""}`.toLowerCase().includes(t)),
  );
  const win = dateWindow(f, today);
  const inWindow = byWho.filter((w) => (!win.from || w.date >= win.from) && (!win.to || w.date <= win.to) && (!f.status || stageOf(w, today) === f.status));
  const shown = inWindow.filter((w) => !f.prog || progressOf(w) === f.prog);
  // Completion counts follow the date / status / who filters, so they always add up to what is listed
  const progCount = (p: WorkProgress) => inWindow.filter((w) => progressOf(w) === p).length;
  const partly = byWho.filter((w) => progressOf(w) === "partial");
  const partlyPending = partly.reduce((s, w) => s + (w.pendingPieces ?? 0), 0);

  const count = (s: Stage) => byWho.filter((w) => stageOf(w, today) === s).length;
  const tomorrow = shiftDate(today, 1);
  const todayList = byWho.filter((w) => w.date === today);
  // Cards: when (Today, Upcoming, Overdue) and how far along (Not started, Partly done, Done). Click one to filter.
  const notStarted = byWho.filter((w) => progressOf(w) === "not_started");
  const notStartedLate = notStarted.filter((w) => w.date < today).length;
  const tomorrowCount = byWho.filter((w) => w.date === tomorrow).length;
  const summary: { icon: LucideIcon; label: string; value: number; hint: string; tone: string; on: boolean; go: Partial<WorkFilters> }[] = [
    { icon: CalendarDays, label: "Today", value: todayList.length, hint: `${todayList.filter((w) => w.status === "done").length} done · ${count("today")} to do`, tone: "bg-brand-soft text-brand", on: f.range === "today" && !f.status && !f.prog, go: { range: "today", status: "" } },
    { icon: CalendarClock, label: "Upcoming", value: byWho.filter((w) => w.date > today).length, hint: `${tomorrowCount} tomorrow (${dayLabel(tomorrow)})`, tone: "bg-surface-2 text-ink", on: f.range === "upcoming" && !f.status && !f.prog, go: { range: "upcoming", status: "" } },
    { icon: TriangleAlert, label: "Overdue", value: count("overdue"), hint: "Earlier days, not done", tone: count("overdue") ? "bg-red-500/10 text-red-600" : "bg-surface-2 text-ink", on: f.status === "overdue" && !f.prog, go: { range: "all", status: "overdue" } },
    { icon: CircleDashed, label: "Not started", value: notStarted.length, hint: notStartedLate ? `${notStartedLate} from earlier days` : "0 pieces done yet", tone: notStartedLate ? "bg-red-500/10 text-red-600" : "bg-surface-2 text-ink", on: f.prog === "not_started" && f.range === "all" && !f.status, go: { range: "all", status: "", prog: "not_started" } },
    { icon: PieChart, label: "Partly done", value: partly.length, hint: partly.length ? `${partlyPending} pieces pending` : "No work half-way", tone: partly.length ? "bg-accent-soft text-accent" : "bg-surface-2 text-ink", on: f.prog === "partial" && f.range === "all" && !f.status, go: { range: "all", status: "", prog: "partial" } },
    { icon: CheckCircle2, label: "Done", value: count("done"), hint: "All loaded days", tone: "bg-brand-soft text-brand", on: f.prog === "done" && f.range === "all" && !f.status, go: { range: "all", status: "", prog: "done" } },
  ];

  const ahead = shown.filter((w) => w.date > today).sort((a, b) => a.date.localeCompare(b.date) || a.empCode.localeCompare(b.empCode));
  const now = shown.filter((w) => w.date === today);
  const earlier = shown.filter((w) => w.date < today).sort((a, b) => b.date.localeCompare(a.date) || a.empCode.localeCompare(b.empCode));
  const filtered = f.range !== "all" || f.status || f.prog || f.sup || f.emp || words.length > 0;

  return (
    <div className="space-y-5">
      {/* Summary: click a card to see that work */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {summary.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => set(s.on ? { range: "all", status: "", prog: "" } : { prog: "", ...s.go })}
            className={`rounded-2xl border bg-surface p-4 text-left shadow-sm transition hover:border-brand/50 ${s.on ? "border-brand ring-2 ring-brand/20" : "border-line"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-ink-faint">{s.label}</div>
              <span className={`grid size-8 place-items-center rounded-lg ${s.tone}`}><s.icon className="size-4" /></span>
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-ink">{s.value}</div>
            <div className="mt-0.5 truncate text-xs text-ink-soft">{s.hint}</div>
          </button>
        ))}
      </div>

      {/* Filters: they all work together */}
      <Card className="space-y-4 p-4">
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-faint">Work date</div>
          <div className="flex flex-wrap items-center gap-2">
            {RANGES.map(([r, label]) => (
              <button key={r} type="button" onClick={() => set(r === "custom" ? { range: r, from: f.from || today, to: f.to || shiftDate(today, 7) } : { range: r })} className={chip(f.range === r)}>{label}</button>
            ))}
          </div>
          {f.range === "custom" && (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="block"><span className="mb-1 block text-xs text-ink-soft">From</span><input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} className={`${field.input} w-44`} /></label>
              <label className="block"><span className="mb-1 block text-xs text-ink-soft">To</span><input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} className={`${field.input} w-44`} /></label>
              {loadingOlder && <span className="pb-3 text-xs text-ink-faint">Loading older work…</span>}
            </div>
          )}
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-faint">Status</div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => set({ status: "" })} className={chip(!f.status)}>Any status</button>
            {STAGES.map(([s, label]) => (
              <button key={s} type="button" onClick={() => set({ status: f.status === s ? "" : s })} className={chip(f.status === s)}>{label} <span className="opacity-70">{count(s)}</span></button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-faint">Work completion</div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => set({ prog: "" })} className={chip(!f.prog)}>Any</button>
            {PROGRESSES.map((p) => (
              <button key={p} type="button" onClick={() => set({ prog: f.prog === p ? "" : p })} className={chip(f.prog === p)}>
                {PROGRESS_LABEL[p]} <span className="opacity-70">{progCount(p)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-faint">Given by</span>
            <select value={f.sup} onChange={(e) => set({ sup: e.target.value })} className={field.input}>
              <option value="">All supervisors</option>
              {supOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-faint">Employee</span>
            <select value={f.emp} onChange={(e) => set({ emp: e.target.value })} className={field.input}>
              <option value="">All employees</option>
              {empOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-faint">Search</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Work, employee, remark…" className={`${field.input} pl-9`} />
            </span>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-soft">
          <span>Showing <b className="text-ink">{shown.length}</b> of {items.length} work entries</span>
          {filtered && (
            <button type="button" onClick={() => { setF({ range: "all", from: "", to: "", status: "", prog: "", sup: "", emp: "" }); setQ(""); }} className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
              <RotateCcw className="size-3.5" /> Clear filters
            </button>
          )}
        </div>
      </Card>

      {shown.length === 0 ? (
        <Card>
          <EmptyState icon={ClipboardList} title="No work matches these filters">Try another date range or status, or clear the filters.</EmptyState>
        </Card>
      ) : (
        <>
          <Group icon={CalendarClock} title="Upcoming" items={ahead} employees={employees} />
          <Group icon={CalendarDays} title={`Today · ${dayLabel(today)}`} items={now} employees={employees} />
          <Group icon={History} title="Earlier days" items={earlier} pageSize={100} employees={employees} />
        </>
      )}
    </div>
  );
}

function Group({ icon: Icon, title, items, pageSize, employees }: { icon: LucideIcon; title: string; items: WorkItem[]; pageSize?: number; employees: EmployeeOption[] }) {
  const [limit, setLimit] = useState(pageSize ?? Infinity);
  if (items.length === 0) return null;
  // Never cut an employee's day in two: the page ends after the last work of that employee and day.
  let end = Math.min(limit, items.length);
  const dayOf = (w: WorkItem) => `${w.employeeId}|${w.date}`;
  while (end > 0 && end < items.length && dayOf(items[end]) === dayOf(items[end - 1])) end++;
  const list = items.slice(0, end);
  const people = new Set(items.map(dayOf)).size;
  return (
    <Card>
      <div className="flex items-center gap-2 border-b border-line px-5 py-3">
        <Icon className="size-4 text-brand" />
        <h2 className="text-sm font-bold text-ink">{title}</h2>
        <span className="text-xs text-ink-faint">· {items.length} {items.length === 1 ? "work" : "works"}{people !== items.length ? `, ${people} ${people === 1 ? "row" : "rows"}` : ""}</span>
      </div>
      <WorkTable items={list} admin showDate showAssigned employees={employees} />
      {items.length > list.length && (
        <div className="border-t border-line px-5 py-3 text-center">
          <button type="button" onClick={() => setLimit((n) => n + (pageSize ?? 100))} className="text-xs font-semibold text-brand hover:underline">
            Show more ({items.length - list.length} left)
          </button>
        </div>
      )}
    </Card>
  );
}
