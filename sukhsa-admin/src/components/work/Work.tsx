"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ClipboardCheck, History, ListChecks, Pencil, Plus, Trash2, X } from "lucide-react";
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

/** Supervisor / Admin / CEO: plan one or more works for an employee, today or ahead. */
type WorkRow = { key: number; description: string; totalPieces: string; typed: boolean };
let rowKey = 0;
const emptyRow = (): WorkRow => ({ key: ++rowKey, description: "", totalPieces: "", typed: false });
const piecesBad = (v: string) => v !== "" && !(Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= MAX_PIECES);

export function AllotWorkButton({ employees, defaultDate, fixed }: { employees: EmployeeOption[]; defaultDate?: string; fixed?: { employee: EmployeeOption; date: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [date, setDate] = useState("");
  const [rows, setRows] = useState<WorkRow[]>([emptyRow()]);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const setRow = (key: number, patch: Partial<WorkRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // The pieces are filled from the description ("20 pieces") until they are typed by hand
  const setDescription = (r: WorkRow, v: string) => setRow(r.key, { description: v, ...(r.typed ? {} : { totalPieces: String(piecesFromDescription(v) ?? "") }) });

  const show = () => {
    setEmployeeId(fixed?.employee.id ?? "");
    setDate(fixed?.date ?? defaultDate ?? todayIST());
    setRows([emptyRow()]);
    setError(null);
    setOpen(true);
  };
  const filled = rows.filter((r) => r.description.trim() !== "" || r.totalPieces !== "");
  const valid = !!employeeId && !!date && filled.length > 0 && filled.every((r) => r.description.trim().length >= 2 && !piecesBad(r.totalPieces));
  const sumPieces = filled.reduce((s, r) => s + (piecesBad(r.totalPieces) ? 0 : Number(r.totalPieces || 0)), 0);

  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: { employeeId, date, works: filled.map((r) => ({ description: r.description.trim(), totalPieces: r.totalPieces ? Number(r.totalPieces) : null })) } });
        const who = fixed?.employee.name ?? employees.find((e) => e.id === employeeId)?.name ?? "the employee";
        toast(`${filled.length === 1 ? "Work" : `${filled.length} works`} given to ${who} for ${dayLabel(date)}`);
        router.refresh();
        // "Save & add another": keep the date and the works, pick the next employee
        if (again) setEmployeeId("");
        else setOpen(false);
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      {fixed ? (
        <button type="button" onClick={show} className={`${btn.secondary} px-3 py-1.5 text-xs`}><Plus className="size-3.5" /> Add work</button>
      ) : (
        <button type="button" onClick={show} className={`${btn.primary} shrink-0 whitespace-nowrap`}><Plus className="size-4" /> Allot work</button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={fixed ? `Add work · ${fixed.employee.name}` : "Allot work"} subtitle={fixed ? `${fixed.employee.empCode} · ${dayLabel(fixed.date)}` : "One or more works for an employee, today or ahead"}>
        <form onSubmit={(e) => { e.preventDefault(); if (valid) save(false); }} className="space-y-4">
          {!fixed && (
            <label className="block">
              <span className={field.label}>Employee</span>
              <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={field.input} required>
                <option value="">Choose an employee…</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.empCode}</option>)}
              </select>
            </label>
          )}
          <div>
            <div className="mb-1.5 grid grid-cols-[1fr_6.5rem_2rem] gap-2">
              <span className={field.label}>Work description</span>
              <span className={field.label}>Total pieces</span>
            </div>
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={r.key} className="grid grid-cols-[1fr_6.5rem_2rem] items-start gap-2">
                  <textarea
                    value={r.description}
                    onChange={(e) => setDescription(r, e.target.value)}
                    rows={1}
                    placeholder={i === 0 ? "e.g. Cutting Loha – 40 pieces" : "Another work"}
                    aria-label={`Work ${i + 1} description`}
                    className={`${field.input} min-h-10 resize-y`}
                    maxLength={300}
                    {...(i === rows.length - 1 && open ? { "data-autofocus": "" } : {})}
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_PIECES}
                    step={1}
                    value={r.totalPieces}
                    onChange={(e) => setRow(r.key, { totalPieces: e.target.value, typed: true })}
                    placeholder="optional"
                    aria-label={`Work ${i + 1} total pieces`}
                    className={`${field.input} ${piecesBad(r.totalPieces) ? "border-red-500" : ""}`}
                  />
                  <button type="button" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [emptyRow()]))} className="mt-1.5 grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label={`Remove work ${i + 1}`}>
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setRows((rs) => [...rs, emptyRow()])} disabled={rows.length >= 20} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-brand hover:bg-brand-soft">
                <Plus className="size-4" /> Add another work
              </button>
              {filled.length > 1 && <span className="text-xs text-ink-faint">{filled.length} works{sumPieces ? ` · ${sumPieces} pieces in all` : ""}</span>}
            </div>
            <span className={field.hint}>Pieces are optional; they let you track partly done work. “40 pieces” in the description fills them in.</span>
          </div>
          {!fixed && <DateField value={date} onChange={setDate} />}
          <FormError message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            {!fixed && <button type="button" disabled={pending || !valid} onClick={() => save(true)} className={btn.secondary}>Save &amp; next employee</button>}
            <button type="submit" disabled={pending || !valid} className={btn.primary}>{pending ? "Saving…" : filled.length > 1 ? `Allot ${filled.length} works` : "Allot work"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** An employee's recent work, shown when marking done. */
function WorkHistory({ employeeId, skip }: { employeeId: string; skip: string[] }) {
  const [items, setItems] = useState<WorkItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ items: WorkItem[] }>(`/api/v1/work?employeeId=${encodeURIComponent(employeeId)}&to=${todayIST()}&limit=200`)
      .then((r) => alive && setItems(r.items.filter((i) => !skip.includes(i.id)).reverse().slice(0, 8)))
      .catch(() => alive && setItems([]));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, skip.join(",")]);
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

/** An employee's works for one day, shown as one row ("+2 more"). Each work stays its own record. */
export interface WorkGroup {
  key: string;
  employeeId: string;
  employeeName: string;
  empCode: string;
  date: string;
  works: WorkItem[];
}

/** Group a list (kept in its order) by employee and day. */
export function groupWork(items: WorkItem[]): WorkGroup[] {
  const m = new Map<string, WorkGroup>();
  for (const w of items) {
    const key = `${w.employeeId}|${w.date}`;
    const g = m.get(key);
    if (g) g.works.push(w);
    else m.set(key, { key, employeeId: w.employeeId, employeeName: w.employeeName, empCode: w.empCode, date: w.date, works: [w] });
  }
  return [...m.values()];
}

/** Pieces added up over the works that have a total. */
function piecesOf(works: WorkItem[]) {
  let allotted = 0;
  let done = 0;
  for (const w of works) {
    if (!w.totalPieces) continue;
    allotted += w.totalPieces;
    done += Math.min(w.totalPieces, w.status === "done" ? w.totalPieces : (w.completedPieces ?? 0));
  }
  return { allotted, done, pending: allotted - done };
}

const groupProgress = (works: WorkItem[]): WorkProgress =>
  works.every((w) => w.status === "done") ? "done" : works.some((w) => w.status === "done" || progressOfItem(w) === "partial") ? "partial" : "not_started";

function GroupStatus({ g }: { g: WorkGroup }) {
  if (g.works.length === 1) return <WorkStatus w={g.works[0]} />;
  const today = todayIST();
  const n = g.works.length;
  const doneN = g.works.filter((w) => w.status === "done").length;
  const p = groupProgress(g.works);
  if (p === "done") return <Badge tone="green"><CheckCircle2 className="size-3" /> All {n} done</Badge>;
  if (p === "partial") return <Badge tone="amber">Partly done{doneN ? ` · ${doneN}/${n} works` : ""}{g.date < today ? " · late" : ""}</Badge>;
  if (g.date < today) return <Badge tone="red">Not done</Badge>;
  if (g.date === today) return <Badge tone="blue">To do · {n}</Badge>;
  return <Badge>Planned · {n}</Badge>;
}

function GroupPieces({ g }: { g: WorkGroup }) {
  if (g.works.length === 1) return <PiecesCell w={g.works[0]} />;
  const { allotted, done, pending } = piecesOf(g.works);
  const doneN = g.works.filter((w) => w.status === "done").length;
  if (!allotted) return <span className="text-ink-soft">{doneN} / {g.works.length} works done</span>;
  const pct = Math.min(100, Math.round((done / allotted) * 100));
  return (
    <div className="min-w-28" title={`${g.works.length} works added up`}>
      <div className="flex items-baseline justify-between gap-2 tabular-nums">
        <span className="font-semibold text-ink">{done} / {allotted}</span>
        {pending > 0 ? <span className={`text-xs font-semibold ${done ? "text-accent" : "text-ink-faint"}`}>{pending} pending</span> : <span className="text-xs font-semibold text-brand">all done</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className={`h-full rounded-full ${pending === 0 ? "bg-brand" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * Mark done / Update for an employee's day: every work with its allotted pieces and the pieces done, added up.
 * Done = all pieces of every open work; Partially done = pieces done per work. One remark for all.
 * Supervisors, Admin and the CEO all use it; only Admin / CEO can reopen work (in Edit).
 */
function ReportWorkButton({ g }: { g: WorkGroup }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"done" | "partial">("done");
  const [pieces, setPieces] = useState<Record<string, string>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [remark, setRemark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const openWorks = g.works.filter((w) => w.status !== "done");
  const started = g.works.some((w) => w.status === "done" || progressOfItem(w) === "partial");

  const show = () => {
    setMode(openWorks.some((w) => progressOfItem(w) === "partial") ? "partial" : "done");
    setPieces(Object.fromEntries(openWorks.map((w) => [w.id, progressOfItem(w) === "partial" ? String(w.completedPieces ?? "") : ""])));
    setTicks({});
    setRemark("");
    setError(null);
    setOpen(true);
  };

  // Per open work: pieces done now (in this form), or a problem
  const rows = openWorks.map((w) => {
    const total = w.totalPieces ?? null;
    if (mode === "done") return { w, done: total ?? 0, allDone: true, error: null as string | null, changed: true };
    if (!total) return { w, done: 0, allDone: !!ticks[w.id], error: null, changed: !!ticks[w.id] };
    const raw = (pieces[w.id] ?? "").trim();
    const c = raw === "" ? 0 : Number(raw);
    const before = progressOfItem(w) === "partial" ? (w.completedPieces ?? 0) : 0;
    let err: string | null = null;
    if (!Number.isInteger(c) || c < 0) err = "Enter a whole number";
    else if (c > total) err = `Can't be more than the ${total} allotted`;
    else if (c === 0 && before > 0) err = `${before} were already done. Admin / CEO can reopen it in Edit`;
    return { w, done: err ? 0 : c, allDone: !err && c === total, error: err, changed: !err && c !== before && c > 0 };
  });
  const sum = piecesOf(g.works);
  const doneNow = g.works.reduce((s, w) => {
    if (!w.totalPieces) return s;
    const r = rows.find((x) => x.w.id === w.id);
    return s + (r ? r.done : Math.min(w.totalPieces, w.completedPieces ?? w.totalPieces));
  }, 0);
  const errors = rows.filter((r) => r.error);
  const changed = rows.some((r) => r.changed);
  const allDoneAfter = rows.every((r) => r.allDone);
  const ready = errors.length === 0 && changed && remark.trim().length > 0;

  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const works = rows.map((r) => (mode === "done" || !r.w.totalPieces ? { id: r.w.id, done: r.allDone } : { id: r.w.id, completedPieces: r.done }));
        await api("/api/v1/work/report", { method: "POST", body: { remark, works } });
        setOpen(false);
        toast(allDoneAfter ? `${g.employeeName}: ${openWorks.length === 1 ? "work" : `all ${openWorks.length} works`} done` : `${g.employeeName}: ${doneNow} of ${sum.allotted} pieces done, ${sum.allotted - doneNow} pending`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const choice = (p: "done" | "partial", label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={mode === p}
      onClick={() => setMode(p)}
      className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${mode === p ? (p === "done" ? "border-brand bg-brand text-on-brand" : "border-accent bg-accent-soft text-accent") : "border-line text-ink-soft hover:border-brand/40"}`}
    >
      {label}
    </button>
  );
  const pendingNow = sum.allotted - doneNow;

  return (
    <>
      <button type="button" onClick={show} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
        <ClipboardCheck className="size-3.5" /> {started ? "Update" : "Mark done"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={started ? "Update work" : "Mark work done"} subtitle={`${g.employeeName} · ${g.empCode} · ${dayLabel(g.date)}${g.works.length > 1 ? ` · ${g.works.length} works` : ""}`}>
        <form onSubmit={(e) => { e.preventDefault(); if (ready) submit(); }} className="space-y-4">
          <div>
            <span className={field.label}>Work status <span className="text-red-600">*</span></span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Work status">
              {choice("done", openWorks.length > 1 ? "All done" : "Done")}
              {choice("partial", "Partially done")}
            </div>
          </div>

          <ul className="divide-y divide-line rounded-xl border border-line">
            {g.works.map((w) => {
              const r = rows.find((x) => x.w.id === w.id);
              return (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="whitespace-pre-line text-sm font-semibold text-ink">{w.description}</div>
                    <div className="text-xs text-ink-faint">{w.totalPieces ? `${w.totalPieces} pieces allotted` : "No pieces given"} · by {w.supervisorName}</div>
                  </div>
                  {!r ? (
                    <Badge tone="green"><CheckCircle2 className="size-3" /> Done{w.totalPieces ? ` · ${w.totalPieces}` : ""}</Badge>
                  ) : mode === "done" ? (
                    <span className="text-xs font-semibold text-brand">{w.totalPieces ? `all ${w.totalPieces} done` : "done"}</span>
                  ) : w.totalPieces ? (
                    <div className="w-40 text-right">
                      <label className="flex items-center justify-end gap-1.5 text-xs text-ink-soft">
                        Done
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={w.totalPieces}
                          step={1}
                          value={pieces[w.id] ?? ""}
                          onChange={(e) => setPieces((x) => ({ ...x, [w.id]: e.target.value }))}
                          placeholder="0"
                          aria-label={`Pieces done: ${w.description}`}
                          className={`${field.input} w-20 py-1.5 text-right ${r.error ? "border-red-500" : ""}`}
                        />
                        <span className="tabular-nums">/ {w.totalPieces}</span>
                      </label>
                      <div className={`mt-0.5 text-xs ${r.error ? "text-red-600" : r.allDone ? "font-semibold text-brand" : "text-ink-faint"}`}>
                        {r.error ?? (r.allDone ? "all done" : `${w.totalPieces - r.done} pending`)}
                      </div>
                    </div>
                  ) : (
                    <label className="flex items-center gap-1.5 text-sm text-ink">
                      <input type="checkbox" checked={!!ticks[w.id]} onChange={(e) => setTicks((x) => ({ ...x, [w.id]: e.target.checked }))} className="size-4 accent-[var(--brand)]" /> Done
                    </label>
                  )}
                </li>
              );
            })}
          </ul>

          {sum.allotted > 0 && (
            <div className="grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-surface-2 px-2 py-1.5"><div className="text-xs text-ink-soft">Allotted{g.works.length > 1 ? " (total)" : ""}</div><b className="tabular-nums text-ink">{sum.allotted}</b></div>
              <div className="rounded-lg bg-brand-soft px-2 py-1.5"><div className="text-xs text-ink-soft">Done</div><b className="tabular-nums text-brand">{doneNow}</b></div>
              <div className={`rounded-lg px-2 py-1.5 ${pendingNow ? "bg-accent-soft" : "bg-surface-2"}`}><div className="text-xs text-ink-soft">Pending</div><b className={`tabular-nums ${pendingNow ? "text-accent" : "text-ink"}`}>{pendingNow}</b></div>
            </div>
          )}
          {mode === "partial" && allDoneAfter && errors.length === 0 && (
            <div className="flex items-start gap-2 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> Every piece is done, so this will be saved as Done.</div>
          )}
          {mode === "partial" && !changed && errors.length === 0 && <span className={field.hint}>Enter the pieces done for at least one work.</span>}

          <label className="block">
            <span className={field.label}>Remark <span className="text-red-600">*</span></span>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {REMARKS.map((r) => (
                <button key={r} type="button" onClick={() => setRemark((v) => (v ? `${v}. ${r}` : r))} className="rounded-lg border border-line px-2 py-0.5 text-xs text-ink-soft hover:border-brand/40">{r}</button>
              ))}
            </div>
            <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500} required placeholder={mode === "partial" ? "Why is part of the work pending?" : "How did the work go?"} className={field.input} data-autofocus="" />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || !ready} className={btn.primary}>{pending ? "Saving…" : allDoneAfter ? "Mark done" : "Save progress"}</button>
          </div>
          <div className="border-t border-line pt-4"><WorkHistory employeeId={g.employeeId} skip={g.works.map((w) => w.id)} /></div>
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
 * Everything an employee has on one day: each work with its pieces, status and remark, and Edit / Delete per work.
 * "Add work" gives them one more work for the same day.
 */
function WorksDialog({ g, open, onClose, admin, meId, employees }: { g: WorkGroup; open: boolean; onClose: () => void; admin: boolean; meId?: string; employees?: EmployeeOption[] }) {
  const sum = piecesOf(g.works);
  const canAdd = g.date >= todayIST() || admin;
  return (
    <Modal open={open} onClose={onClose} title={`${g.employeeName} · ${g.works.length} ${g.works.length === 1 ? "work" : "works"}`} subtitle={`${g.empCode} · ${dayLabel(g.date)}${sum.allotted ? ` · ${sum.done} of ${sum.allotted} pieces done, ${sum.pending} pending` : ""}`}>
      <div className="space-y-4">
        <ol className="divide-y divide-line rounded-xl border border-line">
          {g.works.map((w, i) => (
            <li key={w.id} className="space-y-2 px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="whitespace-pre-line text-sm font-semibold text-ink"><span className="text-ink-faint">{i + 1}. </span>{w.description}</div>
                  <div className="mt-0.5 text-xs text-ink-faint">
                    Given by {meId && w.supervisorId === meId ? "you" : w.supervisorName}{w.assignedAt ? ` on ${assignedLabel(w.assignedAt)}` : ""}
                    {w.remark && <> · “{w.remark}”</>}
                  </div>
                </div>
                <WorkStatus w={w} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="max-w-56 text-sm"><PiecesCell w={w} /></div>
                <div className="flex items-center gap-1">
                  <EditWorkButton w={w} admin={admin} employees={employees} />
                  <DeleteWorkButton w={w} />
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canAdd && <AllotWorkButton employees={[]} fixed={{ employee: { id: g.employeeId, name: g.employeeName, empCode: g.empCode }, date: g.date }} />}
          {g.works.some((w) => w.status !== "done") && g.date <= todayIST() && <ReportWorkButton g={g} />}
          <button type="button" onClick={onClose} className={btn.secondary}>Close</button>
        </div>
      </div>
    </Modal>
  );
}

/** One employee's day: a table row (wide screens) or a card (phones). Several works show as "first work +2 more". */
function WorkGroupView({ g, as, meId, admin, showDate, showAssigned, employees }: { g: WorkGroup; as: "row" | "card"; meId?: string; admin: boolean; showDate: boolean; showAssigned: boolean; employees?: EmployeeOption[] }) {
  const [open, setOpen] = useState(false);
  const canAct = admin || !!meId;
  const first = g.works[0];
  const more = g.works.length - 1;
  const by = [...new Set(g.works.map((w) => (meId && w.supervisorId === meId ? "You" : w.supervisorName)))].join(", ");
  const remarks = [...new Set(g.works.map((w) => w.remark).filter(Boolean))].join(" · ");
  const assigned = g.works.map((w) => w.assignedAt).filter(Boolean).sort()[0];
  const moreLink = more > 0 && (
    <button type="button" onClick={() => setOpen(true)} className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
      <ListChecks className="size-3.5" /> +{more} more {more === 1 ? "work" : "works"} · see all
    </button>
  );
  const actions = canAct && (
    <div className="flex items-center justify-end gap-1">
      {g.works.some((w) => w.status !== "done") && g.date <= todayIST() && <ReportWorkButton g={g} />}
      {more === 0 ? (
        <>
          <EditWorkButton w={first} admin={admin} employees={employees} />
          <DeleteWorkButton w={first} />
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={btn.ghost} aria-label={`Edit the ${g.works.length} works`}><Pencil className="size-3.5" /> Edit ({g.works.length})</button>
      )}
    </div>
  );
  const dialog = more > 0 && <WorksDialog g={g} open={open} onClose={() => setOpen(false)} admin={admin} meId={meId} employees={employees} />;

  if (as === "card")
    return (
      <li className="px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink">{g.employeeName} <span className="font-normal text-ink-faint">· {g.empCode}</span></div>
            <div className="mt-0.5 line-clamp-2 whitespace-pre-line text-sm text-ink">{first.description}</div>
            {moreLink}
            {g.works.some((w) => w.totalPieces || w.completedPieces) ? <div className="mt-1.5 max-w-56 text-sm"><GroupPieces g={g} /></div> : null}
          </div>
          <GroupStatus g={g} />
        </div>
        <div className="mt-1 text-xs text-ink-faint">
          {showDate && <span className="font-semibold text-ink-soft">{relDay(g.date)} · </span>}Given by {by.replace(/^You$/, "you")}
          {showAssigned && assigned && <> on {assignedLabel(assigned)}</>}
          {remarks && <> · “{remarks}”</>}
        </div>
        {canAct && <div className="mt-2">{actions}</div>}
        {dialog}
      </li>
    );

  return (
    <tr className={table.row}>
      {showDate && <td className={`${table.td} whitespace-nowrap font-semibold text-ink`}>{relDay(g.date)}{relDay(g.date) !== dayLabel(g.date) && <span className="block text-xs font-normal text-ink-faint">{dayLabel(g.date)}</span>}</td>}
      <td className={table.tdStrong}>{g.employeeName} <span className="font-normal text-ink-faint">· {g.empCode}</span></td>
      <td className={`${table.td} max-w-80`}>
        <div className="truncate font-medium text-ink" title={g.works.map((w, i) => `${i + 1}. ${w.description}`).join("\n")}>{first.description}</div>
        {moreLink}
      </td>
      <td className={table.td}><GroupPieces g={g} /></td>
      <td className={`${table.td} max-w-40 truncate`} title={by}>{by}</td>
      {showAssigned && <td className={`${table.td} whitespace-nowrap text-ink-soft`}>{assignedLabel(assigned)}</td>}
      <td className={table.td}><GroupStatus g={g} /></td>
      <td className={`${table.td} max-w-48 truncate`} title={remarks}>{remarks || "—"}</td>
      <td className={`${table.td} sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]`}>{actions}{dialog}</td>
    </tr>
  );
}

/**
 * A list of work, one row per employee and day (their works together). Supervisors (meId), Admin and the CEO (`admin`)
 * can mark done / edit / delete. `showDate` adds a work-date column (Upcoming, admin lists); `showAssigned` adds when it was given.
 */
export function WorkTable({ items, meId, admin = false, showDate = false, showAssigned = false, employees }: { items: WorkItem[]; meId?: string; admin?: boolean; showDate?: boolean; showAssigned?: boolean; employees?: EmployeeOption[] }) {
  const groups = groupWork(items);
  const props = { meId, admin, showDate, showAssigned, employees };
  return (
    <>
    {/* Phone: one card per employee and day, nothing hidden behind a sideways scroll */}
    <ul className="divide-y divide-line md:hidden">
      {groups.map((g) => <WorkGroupView key={g.key} g={g} as="card" {...props} />)}
    </ul>
    <div className={`${table.wrap} hidden md:block`}>
      <table className={table.table}>
        <thead>
          <tr>
            {showDate && <th className={table.th}>Work date</th>}
            <th className={table.th}>Employee</th>
            <th className={table.th}>Work description</th>
            <th className={table.th} title="Pieces done / allotted (added up over the day's works), and pending">Pieces</th>
            <th className={table.th}>Given by</th>
            {showAssigned && <th className={table.th}>Assigned on</th>}
            <th className={table.th}>Status</th>
            <th className={table.th}>Remark</th>
            <th className={`${table.th} sticky right-0 bg-surface`}></th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => <WorkGroupView key={g.key} g={g} as="row" {...props} />)}
        </tbody>
      </table>
    </div>
    </>
  );
}
