"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, Clock, Coffee, Hand, History, Pencil, Play, Timer, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, btn, field, table } from "@/components/ui/ui";
import { alertDialog, confirmDialog, promptDialog, toast } from "@/components/ui/dialogs";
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
  breakMin: number;
  pausedAt: string | null;
  status: "working" | "done";
  doneAt: string | null;
  remark: string | null;
  result: "early" | "on_time" | "late" | null;
  diffMin: number | null;
  handovers: { fromName: string; toName: string; at: string; reason: string }[];
}

export type GateState = "not_in" | "on_duty" | "paused" | "done";
export interface WorkerOption {
  id: string;
  name: string;
  empCode: string;
  gate: GateState;
  running: WorkItem | null;
}

const ON_TIME = 5;
/** Due time with gate breaks added (a break still running counts up to `at`). */
const effectiveDue = (w: WorkItem, at: number) =>
  new Date(w.dueAt).getTime() + w.breakMin * 60000 + (w.pausedAt ? Math.max(0, at - new Date(w.pausedAt).getTime()) : 0);
const judge = (dueMs: number, doneMs: number) => {
  const d = Math.round((doneMs - dueMs) / 60000);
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

/** Working (live; paused on a break; red when over time) or the done result. */
export function WorkStatus({ w }: { w: WorkItem }) {
  const now = useNow();
  if (w.status === "done") {
    return <Badge tone={w.result === "late" ? "red" : "green"}><CheckCircle2 className="size-3" /> {resultText(w.result, w.diffMin)}</Badge>;
  }
  if (w.pausedAt) return <Badge tone="amber"><Coffee className="size-3" /> Working · timer paused</Badge>;
  const over = now === null ? 0 : Math.round((now - effectiveDue(w, now)) / 60000);
  return over > 0 ? (
    <Badge tone="red"><Clock className="size-3" /> Working · {fmtMinutes(over)} over</Badge>
  ) : (
    <Badge tone="blue"><span className="size-1.5 animate-pulse rounded-full bg-current" /> Working</Badge>
  );
}

/** Time left with a progress bar. Gate breaks push the due time out. */
export function WorkTimer({ w }: { w: WorkItem }) {
  const now = useNow() ?? new Date(w.startAt).getTime();
  const start = new Date(w.startAt).getTime();
  const due = effectiveDue(w, now);
  const left = Math.round((due - now) / 60000);
  const pct = Math.min(100, Math.max(0, ((now - start) / (due - start)) * 100));
  return (
    <div className="min-w-44">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-ink-faint">{clockIST(w.startAt)} → {clockIST(new Date(due))}</span>
        <span className={`font-semibold tabular-nums ${w.pausedAt ? "text-accent" : left < 0 ? "text-red-600" : "text-ink"}`}>
          {w.pausedAt ? "Paused" : now < start ? "Starts soon" : left >= 0 ? `${fmtMinutes(left)} left` : `${fmtMinutes(-left)} over`}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full rounded-full transition-all ${w.pausedAt ? "bg-accent" : left < 0 ? "bg-red-500" : "bg-brand"}`} style={{ width: `${left < 0 ? 100 : pct}%` }} />
      </div>
      {w.breakMin > 0 && <div className="mt-0.5 text-[11px] text-ink-faint">+{fmtMinutes(w.breakMin)} break added</div>}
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

const since = (w: WorkItem) => `${clockIST(w.startAt)}${w.date !== todayIST() ? ` on ${dayLabel(w.date)}` : ""}`;

/**
 * A worker who already has running work: tell the supervisor why they can't get new work.
 * Their own work -> "mark it done first". Another supervisor's -> "ask them", with the option to take it over.
 * Returns true if the work was taken over.
 */
export async function explainBusy(worker: { name: string }, w: WorkItem, meId: string, refresh: () => void): Promise<boolean> {
  if (w.supervisorId === meId) {
    await alertDialog({ title: `${worker.name} already has work`, message: `You already gave ${worker.name} "${w.task}" at ${since(w)}. Mark that work done first.` });
    return false;
  }
  const take = await confirmDialog({
    title: `${worker.name} is busy`,
    message: `${w.supervisorName} gave ${worker.name} "${w.task}" at ${since(w)}. Ask ${w.supervisorName} to mark it done first.\n\nIf ${w.supervisorName} isn't here, you can take this work over and mark it done yourself.`,
    confirmLabel: "Take over",
    cancelLabel: "OK",
  });
  if (!take) return false;
  const reason = await promptDialog({
    title: `Take over ${worker.name}'s work?`,
    message: `"${w.task}" becomes yours. ${w.supervisorName} gets a notification with your reason.`,
    label: "Reason",
    placeholder: `e.g. ${w.supervisorName} went home`,
    required: true,
    confirmLabel: "Take over",
  });
  if (!reason) return false;
  try {
    await api(`/api/v1/work/${w.id}/takeover`, { method: "POST", body: { reason } });
    toast(`You took over ${worker.name}'s work`);
    refresh();
    return true;
  } catch (e) {
    toast((e as Error).message, "error");
    return false;
  }
}

/** Gate check before giving work to someone who isn't inside. */
async function gateOk(worker: WorkerOption) {
  if (worker.gate === "on_duty" || worker.gate === "paused") return true;
  return confirmDialog({
    title: worker.gate === "done" ? `${worker.name} has gone home` : `${worker.name} hasn't come in`,
    message:
      worker.gate === "done"
        ? `${worker.name} was marked Out at the gate today. Give work anyway?`
        : `${worker.name} hasn't been marked In at the gate today. Give work anyway?`,
    confirmLabel: "Give work anyway",
  });
}

/**
 * Supervisor: give a worker work with a time limit. With `fixed`, the worker is already chosen
 * (the row's button); otherwise the form has a worker list showing who is busy.
 */
export function AllotWork({ workers, meId, fixed, suggestions = [], primary = false }: { workers: WorkerOption[]; meId: string; fixed?: string; suggestions?: string[]; primary?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState(fixed ?? "");
  const [task, setTask] = useState("");
  const [start, setStart] = useState("");
  const [dur, setDur] = useState(300);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const worker = workers.find((w) => w.id === who) ?? null;

  const show = () => {
    setWho(fixed ?? "");
    setTask("");
    setStart(timeIST(new Date()));
    setDur(300);
    setError(null);
    setOpen(true);
  };
  /** Picking a busy worker from the list: alert straight away and clear the choice. */
  const pick = async (id: string) => {
    const w = workers.find((x) => x.id === id);
    if (w?.running) {
      setWho("");
      if (await explainBusy(w, w.running, meId, () => router.refresh())) setOpen(false);
      return;
    }
    setWho(id);
  };
  const due = useMemo(() => {
    if (!/^\d{2}:\d{2}$/.test(start)) return "";
    const [h, m] = start.split(":").map(Number);
    const t = h * 60 + m + dur;
    const label = new Date(Date.UTC(2000, 0, 1, Math.floor((t % 1440) / 60), t % 60)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
    return t >= 1440 ? `${label} (next day)` : label;
  }, [start, dur]);

  const submit = async () => {
    if (!worker) return setError("Choose a worker");
    if (!(await gateOk(worker))) return;
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: { employeeId: worker.id, task, startTime: start, durationMin: dur } });
        setOpen(false);
        toast(`Work given to ${worker.name}`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  const sorted = useMemo(() => [...workers].sort((a, b) => Number(!!a.running) - Number(!!b.running) || a.empCode.localeCompare(b.empCode)), [workers]);
  const gateLabel = (g: GateState) => (g === "on_duty" ? "inside" : g === "paused" ? "on break" : g === "done" ? "gone home" : "not in");

  return (
    <>
      <button type="button" onClick={show} className={primary ? btn.primary : `${btn.primary} px-3 py-1.5 text-xs`}>
        <Play className={primary ? "size-4" : "size-3.5"} /> Allot work
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Allot work" subtitle={worker && fixed ? `${worker.name} · ${worker.empCode}` : "Give a worker their work with a time limit"}>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
          {!fixed && (
            <label className="block">
              <span className={field.label}>Worker</span>
              <select value={who} onChange={(e) => void pick(e.target.value)} className={field.input} required>
                <option value="">Choose a worker…</option>
                {sorted.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.empCode} — {w.running ? `busy: ${w.running.task} (${w.running.supervisorId === meId ? "given by you" : `by ${w.running.supervisorName}`})` : `free · ${gateLabel(w.gate)}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className={field.label}>Work</span>
            <input value={task} onChange={(e) => setTask(e.target.value)} list="work-suggestions" placeholder="e.g. Chakki, Loha cutting…" className={field.input} data-autofocus={fixed ? "" : undefined} required minLength={2} maxLength={200} />
            <datalist id="work-suggestions">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <label className="block">
            <span className={field.label}>Start time</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={`${field.input} w-40`} required />
          </label>
          <DurationInput value={dur} onChange={setDur} />
          {worker && worker.gate !== "on_duty" && (
            <div className="rounded-xl bg-accent-soft px-3 py-2.5 text-sm text-accent">
              {worker.gate === "paused"
                ? `${worker.name} is on a break at the gate. The timer starts when they're back.`
                : worker.gate === "done"
                  ? `${worker.name} has gone home (marked Out at the gate).`
                  : `${worker.name} hasn't been marked In at the gate today.`}
            </div>
          )}
          <div className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink-soft">
            <Timer className="mr-1 inline size-4 text-brand" /> Due by <b className="text-ink">{due || "—"}</b> · {fmtMinutes(dur)}. Gate breaks are added on top. {worker ? worker.name : "The worker"} shows as <b className="text-ink">Working</b> until you mark it done.
          </div>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || dur < 5 || task.trim().length < 2 || !worker} className={btn.primary}>{pending ? "Saving…" : "Start work"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** Row button for a worker whose work another supervisor gave. */
export function BusyButton({ worker, w, meId }: { worker: { name: string }; w: WorkItem; meId: string }) {
  const router = useRouter();
  return (
    <button type="button" onClick={() => void explainBusy(worker, w, meId, () => router.refresh())} className={`${btn.secondary} px-3 py-1.5 text-xs`} title={`Given by ${w.supervisorName}`}>
      <Hand className="size-3.5" /> Busy
    </button>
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
                {dayLabel(i.date)} · {clockIST(i.startAt)} · {fmtMinutes(i.durationMin)} given · by {i.supervisorName}{i.remark ? ` · “${i.remark}”` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const REMARKS = ["Done well", "Done within time", "Needs rework", "Helped by others"];

/** Finish running work with a remark (the supervisor who gave it, or Admin / CEO). */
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
    const at = new Date(`${today}T${done}:00+05:30`).getTime();
    if (at < new Date(w.startAt).getTime()) return null;
    return judge(effectiveDue(w, at), at);
  }, [done, today, w]);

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
            <div className="mt-0.5 text-xs text-ink-faint">
              Given by {w.supervisorName} at {since(w)} · {fmtMinutes(w.durationMin)} given · due {clockIST(w.dueAt)}
              {w.breakMin > 0 && ` (+${fmtMinutes(w.breakMin)} break)`}
              {w.pausedAt && " · on a break now"}
            </div>
            {w.handovers.length > 0 && (
              <div className="mt-1 text-xs text-ink-faint">
                {w.handovers.map((h, i) => <div key={i}>Taken over from {h.fromName} at {clockIST(h.at)}: {h.reason}</div>)}
              </div>
            )}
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
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500} required placeholder="How did the work go?" className={field.input} data-autofocus="" />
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
    setF({ task: w.task, date: w.date, startTime: timeIST(w.startAt), durationMin: w.durationMin, status: w.status, doneDate: todayIST(doneAt), doneTime: timeIST(doneAt), remark: w.remark ?? "" });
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
      <Modal open={open} onClose={() => setOpen(false)} title="Edit work" subtitle={`${w.employeeName} · ${w.empCode} · given by ${w.supervisorName}`}>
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
          {w.breakMin > 0 && <p className="text-xs text-ink-faint">{fmtMinutes(w.breakMin)} of gate breaks are added to the due time.</p>}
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

/**
 * List of work. `manage` (Admin, CEO): Mark done, Edit, Delete on every row.
 * `meId` (supervisor): Mark done on the rows they gave.
 */
export function WorkTable({ items, manage = false, meId }: { items: WorkItem[]; manage?: boolean; meId?: string }) {
  const actions = manage || !!meId;
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>Worker</th>
            <th className={table.th}>Work</th>
            <th className={table.th}>Given by</th>
            <th className={table.th}>Start</th>
            <th className={table.th}>Time given</th>
            <th className={table.th}>Finished</th>
            <th className={table.th}>Status</th>
            <th className={table.th}>Remark</th>
            {actions && <th className={`${table.th} sticky right-0 bg-surface`}></th>}
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.id} className={table.row}>
              <td className={table.tdStrong}>{w.employeeName} <span className="font-normal text-ink-faint">· {w.empCode}</span></td>
              <td className={`${table.td} max-w-48 truncate font-medium text-ink`} title={w.task}>{w.task}</td>
              <td className={table.td} title={w.handovers.map((h) => `Taken over from ${h.fromName}: ${h.reason}`).join("\n") || undefined}>
                {meId && w.supervisorId === meId ? "You" : w.supervisorName}
                {w.handovers.length > 0 && <span className="text-ink-faint"> · taken over</span>}
              </td>
              <td className={table.td}>{clockIST(w.startAt)}</td>
              <td className={table.td}>
                {fmtMinutes(w.durationMin)} <span className="text-ink-faint">· due {clockIST(w.dueAt)}{w.breakMin > 0 ? ` +${fmtMinutes(w.breakMin)} break` : ""}</span>
              </td>
              <td className={table.td}>{w.doneAt ? clockIST(w.doneAt) : "—"}</td>
              <td className={table.td}><WorkStatus w={w} /></td>
              <td className={`${table.td} max-w-48 truncate`} title={w.remark ?? ""}>{w.remark ?? "—"}</td>
              {actions && (
                <td className={`${table.td} sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]`}>
                  <div className="flex items-center justify-end gap-1">
                    {w.status === "working" && (manage || w.supervisorId === meId) && <MarkDoneButton w={w} />}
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
