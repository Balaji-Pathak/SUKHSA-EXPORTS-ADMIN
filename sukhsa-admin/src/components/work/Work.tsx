"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, Clock, History, Pencil, Play, Timer, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { clockIST, dayLabel, fmtMinutes, timeIST, todayIST } from "@/lib/dates";

/** Same shape as workView() on the server. */
export interface WorkItem {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  supervisorId: string;
  supervisorName: string;
  task: string;
  date: string;
  startAt: string;
  durationMin: number;
  dueAt: string;
  status: "working" | "done";
  doneAt: string | null;
  remark: string | null;
  result: "early" | "on_time" | "late" | null;
  diffMin: number | null;
}

const ON_TIME = 5;
const judge = (dueAt: string, doneAt: Date) => {
  const d = Math.round((doneAt.getTime() - new Date(dueAt).getTime()) / 60000);
  return { diffMin: d, result: (d < -ON_TIME ? "early" : d > ON_TIME ? "late" : "on_time") as WorkItem["result"] };
};

/** Re-render every `ms` so timers stay live. Null until mounted (server and browser render the same). */
function useNow(ms = 15000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function resultText(r: WorkItem["result"], diffMin: number | null) {
  const d = Math.abs(diffMin ?? 0);
  if (r === "early") return `Done within time · ${fmtMinutes(d)} early`;
  if (r === "on_time") return "Done on time";
  if (r === "late") return `Done ${fmtMinutes(d)} late`;
  return "";
}

/** Working (live, turns red when over time) or the done result. */
export function WorkStatus({ w }: { w: WorkItem }) {
  const now = useNow();
  if (w.status === "done") {
    return <Badge tone={w.result === "late" ? "red" : "green"}><CheckCircle2 className="size-3" /> {resultText(w.result, w.diffMin)}</Badge>;
  }
  const over = now === null ? 0 : Math.round((now - new Date(w.dueAt).getTime()) / 60000);
  return over > 0 ? (
    <Badge tone="red"><Clock className="size-3" /> Working · {fmtMinutes(over)} over</Badge>
  ) : (
    <Badge tone="blue"><span className="size-1.5 animate-pulse rounded-full bg-current" /> Working</Badge>
  );
}

/** Time left with a progress bar. */
export function WorkTimer({ w }: { w: WorkItem }) {
  const now = useNow() ?? new Date(w.startAt).getTime();
  const start = new Date(w.startAt).getTime();
  const due = new Date(w.dueAt).getTime();
  const left = Math.round((due - now) / 60000);
  const pct = Math.min(100, Math.max(0, ((now - start) / (due - start)) * 100));
  const notStarted = now < start;
  return (
    <div className="min-w-40">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-ink-faint">{clockIST(w.startAt)} → {clockIST(w.dueAt)}</span>
        <span className={`font-semibold tabular-nums ${left < 0 ? "text-red-600" : "text-ink"}`}>
          {notStarted ? "Starts soon" : left >= 0 ? `${fmtMinutes(left)} left` : `${fmtMinutes(-left)} over`}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full rounded-full transition-all ${left < 0 ? "bg-red-500" : "bg-brand"}`} style={{ width: `${left < 0 ? 100 : pct}%` }} />
      </div>
    </div>
  );
}

const QUICK = [60, 120, 180, 240, 300, 480];

function DurationInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const h = Math.floor(value / 60);
  const m = value % 60;
  return (
    <div>
      <span className={field.label}>Time given</span>
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => onChange(q)}
            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${value === q ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`}>
            {q / 60} hr{q > 60 ? "s" : ""}
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input type="number" min={0} max={24} value={h} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0) * 60 + m)} className={`${field.input} w-20`} aria-label="Hours" />
        <span className="text-sm text-ink-soft">hrs</span>
        <input type="number" min={0} max={59} step={5} value={m} onChange={(e) => onChange(h * 60 + Math.min(59, Math.max(0, Number(e.target.value) || 0)))} className={`${field.input} w-20`} aria-label="Minutes" />
        <span className="text-sm text-ink-soft">min</span>
      </div>
    </div>
  );
}

/** Supervisor: give a worker a task with a time limit. */
export function AllotWorkButton({ worker, suggestions = [] }: { worker: { id: string; name: string; empCode: string }; suggestions?: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [task, setTask] = useState("");
  const [start, setStart] = useState("");
  const [dur, setDur] = useState(300);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const show = () => {
    setTask("");
    setStart(timeIST(new Date()));
    setDur(300);
    setError(null);
    setOpen(true);
  };
  const due = useMemo(() => {
    if (!/^\d{2}:\d{2}$/.test(start)) return "";
    const [h, m] = start.split(":").map(Number);
    const t = h * 60 + m + dur;
    const dd = Math.floor(t / 1440);
    const hh = Math.floor((t % 1440) / 60);
    const mm = t % 60;
    const label = new Date(Date.UTC(2000, 0, 1, hh, mm)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
    return dd ? `${label} (next day)` : label;
  }, [start, dur]);

  const submit = () =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: { employeeId: worker.id, task, startTime: start, durationMin: dur } });
        setOpen(false);
        toast(`Work allotted to ${worker.name}`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      <button type="button" onClick={show} className={`${btn.primary} px-3 py-1.5 text-xs`}>
        <Play className="size-3.5" /> Allot work
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Allot work" subtitle={`${worker.name} · ${worker.empCode}`}>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
          <label className="block">
            <span className={field.label}>Work</span>
            <input value={task} onChange={(e) => setTask(e.target.value)} list="work-suggestions" placeholder="e.g. Chakki, Loha cutting…" className={field.input} data-autofocus required minLength={2} maxLength={200} />
            <datalist id="work-suggestions">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <label className="block">
            <span className={field.label}>Start time</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={`${field.input} w-40`} required />
          </label>
          <DurationInput value={dur} onChange={setDur} />
          <div className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink-soft">
            <Timer className="mr-1 inline size-4 text-brand" /> Due by <b className="text-ink">{due || "—"}</b> · {fmtMinutes(dur)}. {worker.name} shows as <b className="text-ink">Working</b> until you mark it done.
          </div>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || dur < 5 || task.trim().length < 2} className={btn.primary}>{pending ? "Saving…" : "Start work"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** A worker's recent work, shown when marking done. */
function WorkHistory({ employeeId, skip }: { employeeId: string; skip?: string }) {
  const [items, setItems] = useState<WorkItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ items: WorkItem[] }>(`/api/v1/work?employeeId=${encodeURIComponent(employeeId)}&limit=11`)
      .then((r) => alive && setItems(r.items.filter((i) => i.id !== skip).slice(0, 10)))
      .catch(() => alive && setItems([]));
    return () => { alive = false; };
  }, [employeeId, skip]);
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><History className="size-4 text-ink-faint" /> Work history</div>
      {items === null ? (
        <div className="text-sm text-ink-faint">Loading…</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-ink-faint">No earlier work.</div>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {items.map((i) => (
            <li key={i.id} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink">{i.task}</span>
                <WorkStatus w={i} />
              </div>
              <div className="mt-0.5 text-xs text-ink-faint">
                {dayLabel(i.date)} · {clockIST(i.startAt)} · {fmtMinutes(i.durationMin)} given{i.remark ? ` · “${i.remark}”` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const REMARKS = ["Done well", "Done within time", "Needs rework", "Helped by others"];

/** Supervisor: finish a running task with a remark. */
export function MarkDoneButton({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState("");
  const [remark, setRemark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const show = () => {
    setDone(timeIST(new Date()));
    setRemark("");
    setError(null);
    setOpen(true);
  };
  const today = todayIST();
  const preview = useMemo(() => {
    if (!/^\d{2}:\d{2}$/.test(done)) return null;
    const at = new Date(`${today}T${done}:00+05:30`);
    return at < new Date(w.startAt) ? null : judge(w.dueAt, at);
  }, [done, today, w.dueAt, w.startAt]);

  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const r = await api<WorkItem>(`/api/v1/work/${w.id}/done`, { method: "POST", body: { remark, date: today, doneTime: done } });
        setOpen(false);
        toast(`${w.employeeName}: ${resultText(r.result, r.diffMin)}`, r.result === "late" ? "info" : "success");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      <button type="button" onClick={show} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
        <ClipboardCheck className="size-3.5" /> Mark done
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Mark work done" subtitle={`${w.employeeName} · ${w.empCode}`}>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
          <div className="rounded-xl border border-line p-3">
            <div className="font-semibold text-ink">{w.task}</div>
            <div className="mt-0.5 text-xs text-ink-faint">Started {clockIST(w.startAt)}{w.date !== today ? ` (${dayLabel(w.date)})` : ""} · {fmtMinutes(w.durationMin)} given · due {clockIST(w.dueAt)}</div>
          </div>
          <label className="block">
            <span className={field.label}>Finished at</span>
            <input type="time" value={done} onChange={(e) => setDone(e.target.value)} className={`${field.input} w-40`} required />
          </label>
          {preview && (
            <div className={`rounded-xl px-3 py-2.5 text-sm font-semibold ${preview.result === "late" ? "bg-red-500/10 text-red-600" : "bg-brand-soft text-brand"}`}>
              {resultText(preview.result, preview.diffMin)}
            </div>
          )}
          <label className="block">
            <span className={field.label}>Remark <span className="text-red-600">*</span></span>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {REMARKS.map((r) => (
                <button key={r} type="button" onClick={() => setRemark((v) => (v ? `${v}. ${r}` : r))} className="rounded-lg border border-line px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40">{r}</button>
              ))}
            </div>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500} required placeholder="How did the work go?" className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || !remark.trim() || !preview} className={btn.primary}>{pending ? "Saving…" : "Mark done"}</button>
          </div>
          <div className="border-t border-line pt-4"><WorkHistory employeeId={w.employeeId} skip={w.id} /></div>
        </form>
      </Modal>
    </>
  );
}

/** Admin / CEO: correct a task. */
function EditWork({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ task: "", date: "", startTime: "", durationMin: 60, status: "working" as WorkItem["status"], doneDate: "", doneTime: "", remark: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string | number) => setF((x) => ({ ...x, [k]: v }));

  const show = () => {
    const doneAt = w.doneAt ? new Date(w.doneAt) : new Date();
    setF({
      task: w.task,
      date: w.date,
      startTime: timeIST(w.startAt),
      durationMin: w.durationMin,
      status: w.status,
      doneDate: todayIST(doneAt),
      doneTime: timeIST(doneAt),
      remark: w.remark ?? "",
    });
    setError(null);
    setOpen(true);
  };
  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const body: Record<string, unknown> = { task: f.task, date: f.date, startTime: f.startTime, durationMin: f.durationMin, status: f.status, remark: f.remark || null };
        if (f.status === "done") Object.assign(body, { doneDate: f.doneDate, doneTime: f.doneTime });
        await api(`/api/v1/work/${w.id}`, { method: "PATCH", body });
        setOpen(false);
        toast("Work updated");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      <button type="button" onClick={show} className={btn.ghost} aria-label="Edit"><Pencil className="size-3.5" /> Edit</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Edit work" subtitle={`${w.employeeName} · ${w.empCode} · allotted by ${w.supervisorName}`}>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
          <label className="block">
            <span className={field.label}>Work</span>
            <input value={f.task} onChange={(e) => set("task", e.target.value)} className={field.input} required minLength={2} maxLength={200} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className={field.label}>Start date</span><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} className={field.input} required /></label>
            <label className="block"><span className={field.label}>Start time</span><input type="time" value={f.startTime} onChange={(e) => set("startTime", e.target.value)} className={field.input} required /></label>
          </div>
          <DurationInput value={f.durationMin} onChange={(n) => set("durationMin", n)} />
          <label className="block">
            <span className={field.label}>Status</span>
            <select value={f.status} onChange={(e) => set("status", e.target.value)} className={field.input}>
              <option value="working">Working</option>
              <option value="done">Done</option>
            </select>
          </label>
          {f.status === "done" && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className={field.label}>Finished date</span><input type="date" value={f.doneDate} onChange={(e) => set("doneDate", e.target.value)} className={field.input} required /></label>
              <label className="block"><span className={field.label}>Finished time</span><input type="time" value={f.doneTime} onChange={(e) => set("doneTime", e.target.value)} className={field.input} required /></label>
            </div>
          )}
          <label className="block">
            <span className={field.label}>Remark</span>
            <textarea value={f.remark} onChange={(e) => set("remark", e.target.value)} rows={2} maxLength={500} className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || f.durationMin < 5} className={btn.primary}>{pending ? "Saving…" : "Save changes"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function DeleteWork({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete this work?", message: `${w.employeeName} · “${w.task}” on ${dayLabel(w.date)}. It is kept in the activity log.`, tone: "danger", confirmLabel: "Delete" });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/work/${w.id}`, { method: "DELETE" });
        toast("Work deleted");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={remove} className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10" aria-label="Delete">
      <Trash2 className="size-3.5" />
    </button>
  );
}

/** List of work. `manage` adds Edit / Delete (Admin, CEO); `markDone` adds the supervisor's button. */
export function WorkTable({ items, manage = false, markDone = false, showSupervisor = false }: { items: WorkItem[]; manage?: boolean; markDone?: boolean; showSupervisor?: boolean }) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>Worker</th>
            <th className={table.th}>Work</th>
            {showSupervisor && <th className={table.th}>Supervisor</th>}
            <th className={table.th}>Start</th>
            <th className={table.th}>Time given</th>
            <th className={table.th}>Finished</th>
            <th className={table.th}>Status</th>
            <th className={table.th}>Remark</th>
            {(manage || markDone) && <th className={`${table.th} sticky right-0 bg-surface`}></th>}
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.id} className={table.row}>
              <td className={table.tdStrong}>{w.employeeName} <span className="font-normal text-ink-faint">· {w.empCode}</span></td>
              <td className={`${table.td} max-w-48 truncate font-medium text-ink`} title={w.task}>{w.task}</td>
              {showSupervisor && <td className={table.td}>{w.supervisorName}</td>}
              <td className={table.td}>{clockIST(w.startAt)}</td>
              <td className={table.td}>{fmtMinutes(w.durationMin)} <span className="text-ink-faint">· due {clockIST(w.dueAt)}</span></td>
              <td className={table.td}>{w.doneAt ? clockIST(w.doneAt) : "—"}</td>
              <td className={table.td}><WorkStatus w={w} /></td>
              <td className={`${table.td} max-w-48 truncate`} title={w.remark ?? ""}>{w.remark ?? "—"}</td>
              {(manage || markDone) && (
                <td className={`${table.td} sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]`}>
                  <div className="flex items-center justify-end gap-1">
                    {markDone && w.status === "working" && <MarkDoneButton w={w} />}
                    {manage && <EditWork w={w} />}
                    {manage && <DeleteWork w={w} />}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
