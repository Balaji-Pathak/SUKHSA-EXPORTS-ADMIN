"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ClipboardCheck, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { clockIST, dayLabel, shiftDate, todayIST } from "@/lib/dates";
import { MAX_PIECES, PROGRESS_LABEL, pendingPieces, piecesFromDescription, resolveProgress, type WorkProgress } from "@/lib/work-progress";

/** Same shape as workView() on the server. */
export interface WorkItem {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  supervisorId: string;
  supervisorName: string;
  /** e.g. "Cutting Loha – 10 Pieces" (older records: work type – quantity) */
  description: string;
  date: string;
  status: "planned" | "done";
  remark: string | null;
  /** When the supervisor gave the work (ISO); older API responses may not have it */
  assignedAt?: string;
  /** Completion: not started / partially done / done, with pieces done out of the allotted total */
  progress?: WorkProgress;
  totalPieces?: number | null;
  completedPieces?: number;
  pendingPieces?: number | null;
  history?: { at: string; byName: string; progress: WorkProgress; completedPieces: number; totalPieces: number | null; remark: string | null }[];
}

const progressOfItem = (w: WorkItem): WorkProgress => w.progress ?? (w.status === "done" ? "done" : "not_started");

/** "12 / 20" with a bar and what is pending; "—" when no total was given. */
export function PiecesCell({ w }: { w: WorkItem }) {
  const total = w.totalPieces ?? null;
  const done = w.completedPieces ?? 0;
  const p = progressOfItem(w);
  if (!total) return <span className="text-ink-faint">{done ? `${done} done` : "—"}</span>;
  const pct = Math.min(100, Math.round((done / total) * 100));
  const pending = pendingPieces(done, total) ?? 0;
  return (
    <div className="min-w-28">
      <div className="flex items-baseline justify-between gap-2 tabular-nums">
        <span className="font-semibold text-ink">{done} / {total}</span>
        {pending > 0 ? <span className={`text-xs font-semibold ${p === "partial" ? "text-accent" : "text-ink-faint"}`}>{pending} pending</span> : <span className="text-xs font-semibold text-brand">all done</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full rounded-full ${p === "done" ? "bg-brand" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** "Today" / "Tomorrow" / "Yesterday", else "Wed, 2 Dec". */
export function relDay(date: string) {
  const today = todayIST();
  if (date === today) return "Today";
  if (date === shiftDate(today, 1)) return "Tomorrow";
  if (date === shiftDate(today, -1)) return "Yesterday";
  return dayLabel(date);
}

/** "1 Dec, 4:30 pm" in India time. */
export function assignedLabel(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}, ${clockIST(d)}`;
}

export interface EmployeeOption {
  id: string;
  name: string;
  empCode: string;
}

/** Done · To do (today) · Planned (ahead) · Not done (an earlier day). */
export function WorkStatus({ w }: { w: WorkItem }) {
  const today = todayIST();
  if (w.status === "done") return <Badge tone="green"><CheckCircle2 className="size-3" /> Done</Badge>;
  if (progressOfItem(w) === "partial") return <Badge tone="amber">Partly done{w.date < today ? " · late" : ""}</Badge>;
  if (w.date < today) return <Badge tone="red">Not done</Badge>;
  if (w.date === today) return <Badge tone="blue">To do</Badge>;
  return <Badge>Planned</Badge>;
}

/** Date field with Today / Tomorrow shortcuts. Supervisors can't pick a past day. */
function DateField({ value, onChange, allowPast = false }: { value: string; onChange: (d: string) => void; allowPast?: boolean }) {
  const today = todayIST();
  const tomorrow = shiftDate(today, 1);
  const chip = (on: boolean) => `rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`;
  return (
    <div>
      <span className={field.label}>Date</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onChange(today)} className={chip(value === today)}>Today</button>
        <button type="button" onClick={() => onChange(tomorrow)} className={chip(value === tomorrow)}>Tomorrow</button>
        <input type="date" value={value} min={allowPast ? undefined : today} onChange={(e) => onChange(e.target.value)} className={`${field.input} w-44`} required />
      </div>
      {value && <span className={field.hint}>{dayLabel(value)}</span>}
    </div>
  );
}

/** One free-text field: what to do and how much, in the supervisor's own words. */
function DescriptionField({ value, onChange, autoFocus = false }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="block">
      <span className={field.label}>Work description</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        placeholder="e.g. Cutting Loha – 10 Pieces"
        className={field.input}
        {...(autoFocus ? { "data-autofocus": "" } : {})}
        required
        minLength={2}
        maxLength={300}
      />
    </label>
  );
}

/** Allotted quantity: optional, needed to track partly done work. Filled from "20 pieces" in the description. */
function TotalPiecesField({ value, onChange, bad, min }: { value: string; onChange: (v: string) => void; bad?: boolean; min?: number }) {
  return (
    <label className="block">
      <span className={field.label}>Total pieces <span className="font-normal text-ink-faint">(allotted quantity, optional)</span></span>
      <input type="number" inputMode="numeric" min={min ?? 1} max={MAX_PIECES} step={1} value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. 20" className={`${field.input} w-40 ${bad ? "border-red-500" : ""}`} />
      <span className={`${field.hint} ${bad ? "!text-red-600" : ""}`}>{bad ? "Enter a whole number of 1 or more" : "Used to track pieces done and pending. Filled from the description when it says e.g. “20 pieces”."}</span>
    </label>
  );
}

/** Supervisor: plan work for any employee on any day from today on. */
export function AllotWorkButton({ employees, defaultDate }: { employees: EmployeeOption[]; defaultDate?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ employeeId: "", description: "", date: "", totalPieces: "" });
  /** The total is filled from the description ("20 pieces") until it is typed by hand */
  const [totalTyped, setTotalTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const setDescription = (v: string) =>
    setF((x) => ({ ...x, description: v, totalPieces: totalTyped ? x.totalPieces : String(piecesFromDescription(v) ?? "") }));

  const show = () => {
    setTotalTyped(false);
    setF({ employeeId: "", description: "", date: defaultDate ?? todayIST(), totalPieces: "" });
    setError(null);
    setOpen(true);
  };
  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: { employeeId: f.employeeId, description: f.description, date: f.date, totalPieces: f.totalPieces ? Number(f.totalPieces) : null } });
        const who = employees.find((e) => e.id === f.employeeId)?.name ?? "the employee";
        toast(`Work given to ${who} for ${dayLabel(f.date)}`);
        router.refresh();
        // "Save & add another": keep the date and description, pick the next employee
        if (again) setF((x) => ({ ...x, employeeId: "" }));
        else setOpen(false);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const totalBad = f.totalPieces !== "" && !(Number.isInteger(Number(f.totalPieces)) && Number(f.totalPieces) >= 1 && Number(f.totalPieces) <= MAX_PIECES);
  const valid = f.employeeId && f.description.trim().length >= 2 && f.date && !totalBad;

  return (
    <>
      <button type="button" onClick={show} className={`${btn.primary} shrink-0 whitespace-nowrap`}>
        <Plus className="size-4" /> Allot work
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Allot work" subtitle="Plan work for any employee, today or ahead">
        <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-4">
          <label className="block">
            <span className={field.label}>Employee</span>
            <select value={f.employeeId} onChange={(e) => set("employeeId", e.target.value)} className={field.input} required>
              <option value="">Choose an employee…</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.empCode}</option>)}
            </select>
          </label>
          <DescriptionField value={f.description} onChange={setDescription} />
          <TotalPiecesField value={f.totalPieces} onChange={(v) => { setTotalTyped(true); set("totalPieces", v); }} bad={totalBad} />
          <DateField value={f.date} onChange={(d) => set("date", d)} />
          <FormError message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="button" disabled={pending || !valid} onClick={() => save(true)} className={btn.secondary}>Save &amp; add another</button>
            <button type="submit" disabled={pending || !valid} className={btn.primary}>{pending ? "Saving…" : "Allot work"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** An employee's recent work, shown when marking done. */
function WorkHistory({ employeeId, skip }: { employeeId: string; skip: string }) {
  const [items, setItems] = useState<WorkItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ items: WorkItem[] }>(`/api/v1/work?employeeId=${encodeURIComponent(employeeId)}&to=${todayIST()}&limit=200`)
      .then((r) => alive && setItems(r.items.filter((i) => i.id !== skip).reverse().slice(0, 8)))
      .catch(() => alive && setItems([]));
    return () => { alive = false; };
  }, [employeeId, skip]);
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><History className="size-4 text-ink-faint" /> Recent work</div>
      {items === null ? (
        <div className="text-sm text-ink-faint">Loading…</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-ink-faint">No earlier work.</div>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-ink">{i.description}</span>
                <span className="block truncate text-xs text-ink-faint">{dayLabel(i.date)}{i.remark ? ` · “${i.remark}”` : ""}</span>
              </span>
              <WorkStatus w={i} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const REMARKS = ["Done well", "Done fully", "Needs rework", "Material short", "Machine problem"];

/**
 * Update a piece of work: Done (all pieces) or Partially done (pieces done so far, out of the allotted total),
 * with a remark. Supervisors, Admin and the CEO all use it; only Admin / CEO can reopen work (in Edit).
 */
function MarkDoneButton({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<"done" | "partial">("done");
  const [done, setDone] = useState("");
  const [totalIn, setTotalIn] = useState("");
  const [remark, setRemark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const partlyNow = progressOfItem(w) === "partial";

  const show = () => {
    setProgress(partlyNow ? "partial" : "done");
    setDone(partlyNow ? String(w.completedPieces ?? "") : "");
    setTotalIn(w.totalPieces ? String(w.totalPieces) : "");
    setRemark("");
    setError(null);
    setOpen(true);
  };

  const totalBad = totalIn !== "" && !(Number.isInteger(Number(totalIn)) && Number(totalIn) >= 1 && Number(totalIn) <= MAX_PIECES);
  const total = totalIn === "" || totalBad ? null : Number(totalIn);
  const result = resolveProgress(progress, progress === "partial" ? (done.trim() === "" ? null : Number(done)) : null, total);
  const ready = result.ok && !totalBad && remark.trim().length > 0;
  const willBeDone = result.ok && result.progress === "done";

  const submit = () =>
    run(async () => {
      setError(null);
      try {
        if (progress === "done") {
          await api(`/api/v1/work/${w.id}/done`, { method: "POST", body: { remark } });
        } else {
          // Partially done (Admin / CEO): pieces done, the total if it was missing, and the remark
          await api(`/api/v1/work/${w.id}`, {
            method: "PATCH",
            body: { progress, ...(result.ok ? { completedPieces: result.completedPieces } : {}), ...((total ?? null) !== (w.totalPieces ?? null) ? { totalPieces: total } : {}), remark },
          });
        }
        setOpen(false);
        toast(willBeDone ? `${w.employeeName}: marked done` : `${w.employeeName}: ${result.ok ? result.completedPieces : 0} of ${total} pieces done, ${pendingPieces(result.ok ? result.completedPieces : 0, total)} pending`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const choice = (p: "done" | "partial", label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={progress === p}
      onClick={() => setProgress(p)}
      className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${progress === p ? (p === "done" ? "border-brand bg-brand text-on-brand" : "border-accent bg-accent-soft text-accent") : "border-line text-ink-soft hover:border-brand/40"}`}
    >
      {label}
    </button>
  );

  return (
    <>
      <button type="button" onClick={show} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
        <ClipboardCheck className="size-3.5" /> {partlyNow ? "Update" : "Mark done"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={partlyNow ? "Update work" : "Mark work done"} subtitle={`${w.employeeName} · ${w.empCode} · ${dayLabel(w.date)}`}>
        <form onSubmit={(e) => { e.preventDefault(); if (ready) submit(); }} className="space-y-4">
          <div className="rounded-xl border border-line p-3">
            <div className="whitespace-pre-line font-semibold text-ink">{w.description}</div>
            <div className="mt-0.5 text-xs text-ink-faint">
              Given by {w.supervisorName}
              {w.totalPieces ? ` · ${w.totalPieces} pieces allotted` : ""}
              {partlyNow && w.totalPieces ? ` · ${w.completedPieces} done so far, ${w.pendingPieces} pending` : ""}
            </div>
          </div>

          <div>
            <span className={field.label}>Work status <span className="text-red-600">*</span></span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Work status">
              {choice("done", "Done")}
              {choice("partial", "Partially done")}
            </div>
          </div>

          {progress === "partial" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className={field.label}>Total pieces allotted <span className="text-red-600">*</span></span>
                <input type="number" inputMode="numeric" min={1} step={1} value={totalIn} onChange={(e) => setTotalIn(e.target.value)} disabled={!!w.totalPieces} placeholder="e.g. 40" className={`${field.input} ${totalBad ? "border-red-500" : ""}`} />
              </label>
              {(
                <label className="block">
                  <span className={field.label}>Pieces done <span className="text-red-600">*</span></span>
                  <input type="number" inputMode="numeric" min={1} max={total ?? undefined} step={1} value={done} onChange={(e) => setDone(e.target.value)} placeholder="e.g. 25" className={`${field.input} ${done !== "" && !result.ok ? "border-red-500" : ""}`} data-autofocus="" />
                </label>
              )}
            </div>
          )}

          {progress === "partial" && (done !== "" || total === null) && !result.ok && (
            <div className="flex items-start gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {result.error}</div>
          )}
          {result.ok && total && progress === "partial" ? (
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-brand-soft px-2 py-1.5"><div className="text-xs text-ink-soft">Done</div><b className="tabular-nums text-brand">{result.completedPieces}</b></div>
              <div className={`rounded-lg px-2 py-1.5 ${pendingPieces(result.completedPieces, total) ? "bg-accent-soft" : "bg-surface-2"}`}><div className="text-xs text-ink-soft">Pending</div><b className={`tabular-nums ${pendingPieces(result.completedPieces, total) ? "text-accent" : "text-ink"}`}>{pendingPieces(result.completedPieces, total)}</b></div>
              <div className="rounded-lg bg-surface-2 px-2 py-1.5"><div className="text-xs text-ink-soft">Allotted</div><b className="tabular-nums text-ink">{total}</b></div>
            </div>
          ) : null}
          {result.ok && result.autoDone && progress === "partial" && (
            <div className="flex items-start gap-2 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> All {total} pieces are done, so this will be saved as Done.</div>
          )}

          <label className="block">
            <span className={field.label}>Remark <span className="text-red-600">*</span></span>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {REMARKS.map((r) => (
                <button key={r} type="button" onClick={() => setRemark((v) => (v ? `${v}. ${r}` : r))} className="rounded-lg border border-line px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40">{r}</button>
              ))}
            </div>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500} required placeholder={progress === "partial" ? "Why is part of the work pending?" : "How did the work go?"} className={field.input} {...(progress === "done" ? { "data-autofocus": "" } : {})} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || !ready} className={btn.primary}>{pending ? "Saving…" : willBeDone ? "Mark done" : "Save progress"}</button>
          </div>
          {w.history && w.history.length > 0 && <div className="border-t border-line pt-4"><ProgressHistory items={w.history} /></div>}
          <div className="border-t border-line pt-4"><WorkHistory employeeId={w.employeeId} skip={w.id} /></div>
        </form>
      </Modal>
    </>
  );
}

/** Change the description and date; Admin / CEO can also reopen done work and pick past dates. */
/**
 * Replace the employee on a piece of work (e.g. they are absent). Lists active employees with how much work
 * each already has that day, so a free one is easy to pick. Description, date and remark stay as they are.
 */
function EmployeeField({ value, onChange, date, current, employees }: { value: string; onChange: (id: string) => void; date: string; current: WorkItem; employees: EmployeeOption[] }) {
  const [load, setLoad] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!date) return;
    let alive = true;
    setLoad(null);
    api<{ items: WorkItem[] }>(`/api/v1/work?date=${encodeURIComponent(date)}&limit=1000`)
      .then((r) => {
        if (!alive) return;
        const m = new Map<string, number>();
        for (const i of r.items) if (i.id !== current.id) m.set(i.employeeId, (m.get(i.employeeId) ?? 0) + 1);
        setLoad(m);
      })
      .catch(() => alive && setLoad(new Map()));
    return () => { alive = false; };
  }, [date, current.id]);

  const busy = (id: string) => (load ? (load.get(id) ?? 0) : null);
  const note = (id: string) => {
    const n = busy(id);
    return n === null ? "" : n === 0 ? " — free" : ` — ${n} work that day`;
  };
  // The current employee first (even if since deactivated), then free employees, then the rest, by name.
  const others = employees.filter((e) => e.id !== current.employeeId).sort((a, b) => (busy(a.id) ?? 0) - (busy(b.id) ?? 0) || a.name.localeCompare(b.name));
  const changed = value !== current.employeeId;
  const picked = employees.find((e) => e.id === value);
  return (
    <label className="block">
      <span className={field.label}>Employee</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={field.input}>
        <option value={current.employeeId}>{current.employeeName} · {current.empCode} (assigned now){note(current.employeeId)}</option>
        {others.map((e) => (
          <option key={e.id} value={e.id}>{e.name} · {e.empCode}{note(e.id)}</option>
        ))}
      </select>
      <span className={field.hint}>
        {changed && picked
          ? `This work moves from ${current.employeeName} to ${picked.name}. Description, date and remark stay the same.`
          : load === null
            ? "Checking who is free that day…"
            : "If the assigned employee is unavailable, pick someone else."}
      </span>
    </label>
  );
}

function ProgressHistory({ items }: { items: NonNullable<WorkItem["history"]> }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink"><History className="size-4 text-ink-faint" /> Progress history</div>
      <ul className="max-h-40 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {[...items].reverse().map((h, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-xs">
            <span className="font-semibold text-ink">
              {PROGRESS_LABEL[h.progress]}
              {h.totalPieces ? <span className="font-normal text-ink-soft"> · {h.completedPieces} / {h.totalPieces} pieces</span> : null}
            </span>
            <span className="text-ink-faint">{assignedLabel(h.at)} · {h.byName}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Edit fixes the allotment itself (employee, work, pieces, date). Progress is reported in Mark done / Update. */
function EditWorkButton({ w, admin, employees = [] }: { w: WorkItem; admin: boolean; employees?: EmployeeOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ employeeId: "", description: "", date: "", remark: "", totalPieces: "", reopen: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const show = () => {
    setF({ employeeId: w.employeeId, description: w.description, date: w.date, remark: w.remark ?? "", totalPieces: w.totalPieces ? String(w.totalPieces) : "", reopen: false });
    setError(null);
    setOpen(true);
  };

  const wasDone = w.status === "done";
  const totalBad = f.totalPieces !== "" && !(Number.isInteger(Number(f.totalPieces)) && Number(f.totalPieces) >= 1 && Number(f.totalPieces) <= MAX_PIECES);
  const total = f.totalPieces === "" || totalBad ? null : Number(f.totalPieces);
  // A new total still has to fit the pieces already done
  const progress = f.reopen ? "not_started" : progressOfItem(w);
  const result = resolveProgress(progress, progress === "partial" ? (w.completedPieces ?? 0) : null, total);

  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const body: Record<string, unknown> = { description: f.description, date: f.date };
        const moved = f.employeeId && f.employeeId !== w.employeeId;
        if (moved) body.employeeId = f.employeeId;
        if ((total ?? null) !== (w.totalPieces ?? null)) body.totalPieces = total;
        if (wasDone && !f.reopen) body.remark = f.remark || null;
        if (f.reopen) body.progress = "not_started";
        await api(`/api/v1/work/${w.id}`, { method: "PATCH", body });
        setOpen(false);
        toast(moved ? `Work moved to ${employees.find((e) => e.id === f.employeeId)?.name ?? "the new employee"}` : f.reopen ? "Work reopened: Not started" : "Work updated");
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
          {/* Only work not done yet can go to another employee */}
          {employees.length > 0 && (!wasDone || f.reopen) && (
            <EmployeeField value={f.employeeId} onChange={(id) => set("employeeId", id)} date={f.date} current={w} employees={employees} />
          )}
          <DescriptionField value={f.description} onChange={(v) => set("description", v)} autoFocus />
          <TotalPiecesField value={f.totalPieces} onChange={(v) => set("totalPieces", v)} bad={totalBad} />
          <DateField value={f.date} onChange={(d) => set("date", d)} allowPast={admin || f.date < todayIST()} />
          {!result.ok && <div className="flex items-start gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-600"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {result.error}</div>}
          {wasDone && !f.reopen && (
            <label className="block">
              <span className={field.label}>Remark</span>
              <textarea value={f.remark} onChange={(e) => set("remark", e.target.value)} rows={2} maxLength={500} className={field.input} />
            </label>
          )}
          {admin && w.status === "planned" && progressOfItem(w) === "partial" && (
            <span className={field.hint}>{w.completedPieces} of {w.totalPieces} pieces done. Use <b>Update</b> in the list to change the pieces done.</span>
          )}
          {admin && (wasDone || progressOfItem(w) === "partial") && (
            <label className="flex items-start gap-2 rounded-xl border border-line p-3 text-sm">
              <input type="checkbox" checked={f.reopen} onChange={(e) => set("reopen", e.target.checked)} className="mt-0.5 size-4 accent-[var(--brand)]" />
              <span><b className="text-ink">Reopen as Not started</b><span className="block text-xs text-ink-faint">Only to undo a mistake: pieces done go back to 0 (kept in the history below).</span></span>
            </label>
          )}
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || f.description.trim().length < 2 || !f.date || totalBad || !result.ok} className={btn.primary}>{pending ? "Saving…" : "Save changes"}</button>
          </div>
          {w.history && w.history.length > 0 && <div className="border-t border-line pt-4"><ProgressHistory items={w.history} /></div>}
        </form>
      </Modal>
    </>
  );
}

function DeleteWorkButton({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete this work?", message: `${w.employeeName} · “${w.description}” on ${dayLabel(w.date)}.`, tone: "danger", confirmLabel: "Delete" });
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
 * A list of work. Supervisors (meId), Admin and the CEO (`admin`) can mark done / edit / delete any row.
 * `showDate` adds a work-date column (Upcoming, admin lists); `showAssigned` adds when it was given.
 */
export function WorkTable({ items, meId, admin = false, showDate = false, showAssigned = false, employees }: { items: WorkItem[]; meId?: string; admin?: boolean; showDate?: boolean; showAssigned?: boolean; employees?: EmployeeOption[] }) {
  const mine = (_w: WorkItem) => admin || !!meId;
  const actions = (w: WorkItem) =>
    mine(w) && (
      <div className="flex items-center justify-end gap-1">
        {w.status === "planned" && w.date <= todayIST() && <MarkDoneButton w={w} />}
        <EditWorkButton w={w} admin={admin} employees={employees} />
        <DeleteWorkButton w={w} />
      </div>
    );
  return (
    <>
    {/* Phone: one card per entry, nothing hidden behind a sideways scroll */}
    <ul className="divide-y divide-line md:hidden">
      {items.map((w) => (
        <li key={w.id} className="px-4 py-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">{w.employeeName} <span className="font-normal text-ink-faint">· {w.empCode}</span></div>
              <div className="mt-0.5 whitespace-pre-line text-sm text-ink">{w.description}</div>
              {(w.totalPieces || w.completedPieces) ? <div className="mt-1.5 max-w-56 text-sm"><PiecesCell w={w} /></div> : null}
            </div>
            <WorkStatus w={w} />
          </div>
          <div className="mt-1 text-xs text-ink-faint">
            {showDate && <span className="font-semibold text-ink-soft">{relDay(w.date)} · </span>}Given by {meId && w.supervisorId === meId ? "you" : w.supervisorName}
            {showAssigned && w.assignedAt && <> on {assignedLabel(w.assignedAt)}</>}
            {w.remark && <> · “{w.remark}”</>}
          </div>
          {mine(w) && <div className="mt-2">{actions(w)}</div>}
        </li>
      ))}
    </ul>
    <div className={`${table.wrap} hidden md:block`}>
      <table className={table.table}>
        <thead>
          <tr>
            {showDate && <th className={table.th}>Work date</th>}
            <th className={table.th}>Employee</th>
            <th className={table.th}>Work description</th>
            <th className={table.th} title="Pieces done / allotted, and pending">Pieces</th>
            <th className={table.th}>Given by</th>
            {showAssigned && <th className={table.th}>Assigned on</th>}
            <th className={table.th}>Status</th>
            <th className={table.th}>Remark</th>
            <th className={`${table.th} sticky right-0 bg-surface`}></th>
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.id} className={table.row}>
              {showDate && <td className={`${table.td} whitespace-nowrap font-semibold text-ink`}>{relDay(w.date)}{relDay(w.date) !== dayLabel(w.date) && <span className="block text-xs font-normal text-ink-faint">{dayLabel(w.date)}</span>}</td>}
              <td className={table.tdStrong}>{w.employeeName} <span className="font-normal text-ink-faint">· {w.empCode}</span></td>
              <td className={`${table.td} max-w-80 truncate font-medium text-ink`} title={w.description}>{w.description}</td>
              <td className={table.td}><PiecesCell w={w} /></td>
              <td className={table.td}>{meId && w.supervisorId === meId ? "You" : w.supervisorName}</td>
              {showAssigned && <td className={`${table.td} whitespace-nowrap text-ink-soft`}>{assignedLabel(w.assignedAt)}</td>}
              <td className={table.td}><WorkStatus w={w} /></td>
              <td className={`${table.td} max-w-48 truncate`} title={w.remark ?? ""}>{w.remark ?? "—"}</td>
              <td className={`${table.td} sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]`}>{actions(w)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
