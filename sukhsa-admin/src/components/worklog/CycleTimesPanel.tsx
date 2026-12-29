"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, EyeOff, Pencil, Plus, Search, Timer, Trash2, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { Card, btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { cycleText, fmtSeconds, type CycleRule } from "@/lib/cycle-times";
import { DEPARTMENTS, DEPT_LABEL, applyWorkOptions, chakkiPartsFor, hasChakki, isBaseDepartment, isBasePart, tonsWork, type Department } from "@/lib/work-log";
import type { WorkOptionView } from "@/lib/services/work-options";

type Jobs = Record<Department, { operations: string[]; parts: string[]; options: Record<string, string[]> }>;
type Person = { id: string; name: string; empCode: string };

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;
const small = `${field.input} mt-0! py-2! text-sm!`;

/** Two boxes: minutes + seconds (per piece) or hours + minutes (per ton). Value in seconds, "" = empty. */
function TimeBoxes({ perTon, value, onChange, label }: { perTon: boolean; value: number | null; onChange: (s: number | null) => void; label: string }) {
  const big = perTon ? 3600 : 60;
  const smallUnit = perTon ? 60 : 1;
  const [a, setA] = useState(value ? String(Math.floor(value / big)) : "");
  const [b, setB] = useState(value ? String(Math.round((value % big) / smallUnit)) : "");
  const push = (x: string, y: string) => {
    const s = (Number(x) || 0) * big + (Number(y) || 0) * smallUnit;
    onChange(x.trim() || y.trim() ? s : null);
  };
  const box = "w-16 rounded-lg border border-line bg-surface px-2 py-2 text-right text-sm tabular-nums text-ink outline-none focus:border-brand";
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-faint">
      <input inputMode="numeric" value={a} onChange={(e) => (setA(e.target.value), push(e.target.value, b))} placeholder="0" className={box} aria-label={`${label} ${perTon ? "hours" : "minutes"}`} />
      {perTon ? "h" : "m"}
      <input inputMode="numeric" value={b} onChange={(e) => (setB(e.target.value), push(a, e.target.value))} placeholder="0" className={box} aria-label={`${label} ${perTon ? "minutes" : "seconds"}`} />
      {perTon ? "m" : "s"}
    </span>
  );
}

/** A small "+ New" form: a name (and, for a department, whether it has Chakki parts). */
function NewItem({ label, onSave, withParts, onClose, start: first = "" }: { label: string; onSave: (value: string, parts: boolean) => Promise<void>; withParts?: boolean; onClose: () => void; start?: string }) {
  const [value, setValue] = useState(first);
  const [parts, setParts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      try {
        await onSave(value, parts);
        onClose();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <div className="rounded-xl border border-brand/30 bg-brand-soft/30 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-56 flex-1">
          <span className={field.label}>{label}</span>
          <input autoFocus value={value} maxLength={40} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && value.trim() && save()} placeholder="Name" className={small} />
        </label>
        {withParts && (
          <label className="flex items-center gap-2 pb-2 text-xs text-ink-soft">
            <input type="checkbox" checked={parts} onChange={(e) => setParts(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
            Rows also name a Chakki part
          </label>
        )}
        <button type="button" disabled={!value.trim() || pending} onClick={save} className={btn.primary}>
          <Check className="size-4" /> Save
        </button>
        <button type="button" onClick={onClose} className={btn.ghost}>
          Cancel
        </button>
      </div>
      <FormError message={error} />
    </div>
  );
}

/**
 * Production Setup: the departments, operations and Chakki parts of Daily Production (built-in + added here),
 * and the cycle time of each job (one piece, or one ton). Search and filter the times; add, change or remove.
 */
export function CycleTimesPanel({ rules, jobs, employees, added }: { rules: CycleRule[]; jobs: Jobs; employees: Person[]; added: WorkOptionView[] }) {
  applyWorkOptions(added);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"" | Department>("");
  const [creating, setCreating] = useState<"" | "department" | "operation" | "part">("");
  /** Renaming this built-in Chakki part */
  const [renaming, setRenaming] = useState("");
  const [dept, setDept] = useState<Department>("fitting");
  const [operation, setOperation] = useState("");
  const [part, setPart] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [seconds, setSeconds] = useState<number | null>(null);
  const [boxKey, setBoxKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<{ id: string; seconds: number | null } | null>(null);

  const j = jobs[dept] ?? { operations: [], parts: [], options: {} };
  const perTon = tonsWork(dept, operation);
  const partList = j.parts.length ? j.parts : (j.options[operation] ?? []);
  const needsOp = dept !== "colour";
  const ready = (!needsOp || !!operation) && (!partList.length || !!part) && !!seconds && seconds > 0;

  const switchDept = (d: Department) => {
    setDept(d);
    setOperation("");
    setPart("");
    setError(null);
    setCreating("");
  };
  /** Adds a department, operation or part, then picks it. */
  const create = async (kind: "department" | "operation" | "part", value: string, parts: boolean) => {
    const o = await api<WorkOptionView>("/api/v1/work-options", { method: "POST", body: { kind, department: kind === "department" ? "" : dept, value, parts } });
    toast(`${o.value} added`);
    router.refresh();
    if (kind === "department") switchDept(o.department);
    else if (kind === "operation") (setOperation(o.value), setPart(""));
    else setPart(o.value);
  };
  /** Rename a built-in Chakki part: a new part takes its place, the old name comes off the list (old entries keep it). */
  const rename = async (from: string, value: string) => {
    const o = await api<WorkOptionView>("/api/v1/work-options", { method: "POST", body: { kind: "part", department: dept, value, replaces: from } });
    toast(`${from} renamed to ${o.value}`);
    if (part === from) setPart(o.value);
    router.refresh();
  };
  const hide = async (value: string) => {
    if (!(await confirmDialog({ title: `Hide the part ${value}?`, message: "It comes off the lists for new work. Old entries keep it, and you can show it again any time.", confirmLabel: "Hide" }))) return;
    start(async () => {
      try {
        await api("/api/v1/work-options", { method: "POST", body: { kind: "hide", department: dept, value } });
        toast(`${value} hidden`);
        if (part === value) setPart("");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  const showAgain = (o: WorkOptionView) =>
    start(async () => {
      try {
        await api(`/api/v1/work-options/${o.id}`, { method: "DELETE" });
        toast(`${o.value} is back on the list`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  const removeAdded = async (o: WorkOptionView) => {
    const what = o.kind === "department" ? "department" : o.kind === "operation" ? "operation" : "Chakki part";
    if (!(await confirmDialog({ title: `Remove the ${what} ${o.value}?`, message: "Only possible while no work and no cycle time uses it.", confirmLabel: "Remove", tone: "danger" }))) return;
    start(async () => {
      try {
        await api(`/api/v1/work-options/${o.id}`, { method: "DELETE" });
        toast(`${o.value} removed`);
        if (o.kind === "department") switchDept("fitting");
        if (o.kind === "operation" && operation === o.value) setOperation("");
        if (o.kind === "part" && part === o.value) setPart("");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  const mine = added.filter((o) => o.department === dept && o.kind !== "department" && o.kind !== "hide");
  const hiddenHere = added.filter((o) => o.department === dept && o.kind === "hide");
  const builtInParts = hasChakki(dept) ? chakkiPartsFor(dept).filter((v) => isBasePart(dept, v)) : [];
  const thisDept = added.find((o) => o.kind === "department" && o.department === dept);
  const add = () =>
    start(async () => {
      setError(null);
      try {
        await api("/api/v1/cycle-times", { method: "POST", body: { department: dept, operation, part, employeeId: employeeId || null, seconds } });
        toast("Cycle time added");
        setSeconds(null);
        setBoxKey((k) => k + 1);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const saveEdit = () =>
    start(async () => {
      if (!editing?.seconds) return;
      try {
        await api(`/api/v1/cycle-times/${editing.id}`, { method: "PATCH", body: { seconds: editing.seconds } });
        toast("Cycle time changed");
        setEditing(null);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  const remove = async (c: CycleRule) => {
    if (!(await confirmDialog({ title: "Remove this cycle time?", message: `${jobName(c)}: ${cycleText(c)}. Work of this job will show no efficiency until a time is added again.`, confirmLabel: "Remove", tone: "danger" }))) return;
    start(async () => {
      try {
        await api(`/api/v1/cycle-times/${c.id}`, { method: "DELETE" });
        toast("Cycle time removed");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  const jobName = (c: CycleRule) => [c.operation || (c.department === "colour" ? "Any colour" : ""), c.part].filter(Boolean).join(" · ");

  return (
    <div className="space-y-5">
      {/* Add */}
      <Card>
        <div className="space-y-3 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Plus className="size-4 text-brand" /> Add a cycle time
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Department">
            {DEPARTMENTS.map((d) => (
              <button key={d} type="button" onClick={() => switchDept(d)} className={chip(dept === d)}>
                {DEPT_LABEL[d]}
              </button>
            ))}
            <button type="button" onClick={() => setCreating(creating === "department" ? "" : "department")} className="inline-flex items-center gap-1 rounded-full border border-dashed border-brand/50 px-3 py-1.5 text-xs font-semibold text-brand transition hover:bg-brand-soft">
              <Plus className="size-3.5" /> New department
            </button>
          </div>
          {creating === "department" && <NewItem label="New department" withParts onSave={(v, p) => create("department", v, p)} onClose={() => setCreating("")} />}
          <div className="flex flex-wrap items-end gap-3">
            {needsOp && (
              <label className="block min-w-44">
                <span className={`${field.label} flex items-center justify-between gap-2`}>
                  {dept === "spares" ? "Spare part / work" : "Operation"}
                  <button type="button" onClick={() => setCreating(creating === "operation" ? "" : "operation")} className="text-[11px] font-semibold text-brand hover:underline">
                    + New
                  </button>
                </span>
                <select value={operation} onChange={(e) => (setOperation(e.target.value), setPart(""))} className={small}>
                  <option value="">{j.operations.length ? "Choose…" : "None yet: + New"}</option>
                  {j.operations.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )}
            {(partList.length > 0 || hasChakki(dept)) && (
              <label className="block min-w-40">
                <span className={`${field.label} flex items-center justify-between gap-2`}>
                  {hasChakki(dept) ? "Chakki part" : "Option"}
                  {hasChakki(dept) && (
                    <button type="button" onClick={() => setCreating(creating === "part" ? "" : "part")} className="text-[11px] font-semibold text-brand hover:underline">
                      + New
                    </button>
                  )}
                </span>
                <select value={part} onChange={(e) => setPart(e.target.value)} className={small}>
                  <option value="">{partList.length ? "Choose…" : "None yet: + New"}</option>
                  {partList.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="block min-w-48">
              <span className={field.label}>For</span>
              <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className={small}>
                <option value="">Everyone</option>
                {employees.map((p) => (
                  <option key={p.id} value={p.id}>
                    Only {p.name} ({p.empCode})
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className={field.label}>Time per {perTon ? "ton" : "piece"}</span>
              <TimeBoxes key={`${boxKey}-${perTon}`} perTon={perTon} value={seconds} onChange={setSeconds} label="New cycle time" />
            </div>
            <button type="button" disabled={!ready || pending} onClick={add} className={btn.primary}>
              <Plus className="size-4" /> Add
            </button>
          </div>
          {creating === "operation" && <NewItem label={`New ${dept === "spares" ? "Spares work" : "operation"} in ${DEPT_LABEL[dept]}`} onSave={(v) => create("operation", v, false)} onClose={() => setCreating("")} />}
          {creating === "part" && <NewItem label={`New Chakki part in ${DEPT_LABEL[dept]}`} onSave={(v) => create("part", v, false)} onClose={() => setCreating("")} />}
          {renaming && <NewItem key={renaming} start={renaming} label={`Rename ${renaming} (old entries keep “${renaming}”)`} onSave={(v) => rename(renaming, v)} onClose={() => setRenaming("")} />}
          {(builtInParts.length > 0 || hiddenHere.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-ink-faint">Built-in parts of {DEPT_LABEL[dept]}:</span>
              {builtInParts.map((v) => (
                <span key={v} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-semibold text-ink-soft">
                  {v}
                  <button type="button" onClick={() => setRenaming(v)} aria-label={`Rename ${v}`} title="Rename" className="rounded-full hover:text-brand">
                    <Pencil className="size-3" />
                  </button>
                  <button type="button" onClick={() => hide(v)} aria-label={`Hide ${v}`} title="Hide" className="rounded-full hover:text-red-600">
                    <EyeOff className="size-3" />
                  </button>
                </span>
              ))}
              {hiddenHere.map((o) => (
                <span key={o.id} className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5 text-ink-faint line-through decoration-1">
                  {o.value}
                  <button type="button" onClick={() => showAgain(o)} className="rounded-full font-semibold text-brand no-underline hover:underline" style={{ textDecoration: "none" }}>
                    Show again
                  </button>
                </span>
              ))}
            </div>
          )}
          <FormError message={error} />
          {dept === "colour" && <p className="text-xs text-ink-faint">Colour times are for any colour. New colours are added in Product Master (Color).</p>}
          {(mine.length > 0 || thisDept) && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-ink-faint">Added to {DEPT_LABEL[dept]}:</span>
              {mine.map((o) => (
                <span key={o.id} className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">
                  {o.kind === "part" ? "Part" : "Operation"}: {o.value}
                  <button type="button" onClick={() => removeAdded(o)} aria-label={`Remove ${o.value}`} className="rounded-full hover:text-red-600">
                    <X className="size-3" />
                  </button>
                </span>
              ))}
              {thisDept && !isBaseDepartment(dept) && (
                <button type="button" onClick={() => removeAdded(thisDept)} className="inline-flex items-center gap-1 rounded-full border border-red-300 px-2 py-0.5 font-semibold text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-950/40">
                  <Trash2 className="size-3" /> Remove department
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-ink-faint">
            Efficiency = standard time (cycle time × quantity, or × tons for Loading / Unloading) ÷ hours worked (worker + assistants). A time for one employee wins over Everyone&apos;s.
          </p>
        </div>
      </Card>

      {/* Find a cycle time */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-64 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a job, part or employee…" className={`${small} pl-9!`} aria-label="Search cycle times" />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show department">
          <button type="button" onClick={() => setShow("")} className={chip(show === "")}>
            All ({rules.length})
          </button>
          {DEPARTMENTS.map((d) => (
            <button key={d} type="button" onClick={() => setShow(d)} className={chip(show === d)}>
              {DEPT_LABEL[d]} ({rules.filter((c) => c.department === d).length})
            </button>
          ))}
        </div>
      </div>
      {(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = (c: CycleRule) => {
          const text = `${DEPT_LABEL[c.department] ?? ""} ${jobName(c)} ${c.employeeName ?? ""} ${fmtSeconds(c.seconds)}`.toLowerCase();
          return words.every((w) => text.includes(w));
        };
        const shown = DEPARTMENTS.filter((d) => !show || show === d);
        const none = words.length > 0 && !rules.some((c) => shown.includes(c.department) && hits(c));
        return none ? <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-faint">No cycle time matches “{q}”.</p> : null;
      })()}

      {/* The list, per department */}
      {DEPARTMENTS.filter((d) => !show || show === d).map((d) => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const list = rules.filter((c) => c.department === d && words.every((w) => `${DEPT_LABEL[c.department] ?? ""} ${jobName(c)} ${c.employeeName ?? ""} ${fmtSeconds(c.seconds)}`.toLowerCase().includes(w)));
        if (words.length && !list.length) return null;
        return (
          <Card key={d}>
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <span className="flex items-center gap-2 text-sm font-bold text-ink">
                <Timer className="size-4 text-brand" /> {DEPT_LABEL[d]}
              </span>
              <span className="text-xs text-ink-faint">{list.length ? `${list.length} cycle time${list.length === 1 ? "" : "s"}` : "No cycle times yet: no efficiency for this department"}</span>
            </div>
            {list.length > 0 && (
              <ul className="divide-y divide-line">
                {list.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <span className="min-w-0">
                      <b className="text-ink">{jobName(c)}</b>
                      {c.employeeName && <span className="ml-2 rounded bg-accent-soft px-1.5 py-px text-[11px] font-bold text-accent">Only {c.employeeName}</span>}
                    </span>
                    {editing?.id === c.id ? (
                      <span className="flex items-center gap-2">
                        <TimeBoxes perTon={c.per === "ton"} value={c.seconds} onChange={(s) => setEditing({ id: c.id, seconds: s })} label={jobName(c)} />
                        <button type="button" disabled={!editing.seconds || pending} onClick={saveEdit} className={btn.primary} aria-label="Save">
                          <Check className="size-4" />
                        </button>
                        <button type="button" onClick={() => setEditing(null)} className={btn.ghost} aria-label="Cancel">
                          <X className="size-4" />
                        </button>
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums text-brand" title={`${c.seconds} seconds`}>
                          {fmtSeconds(c.seconds)} <span className="text-xs font-normal text-ink-faint">/ {c.per === "ton" ? "ton" : "pc"}</span>
                        </span>
                        <button type="button" onClick={() => setEditing({ id: c.id, seconds: c.seconds })} className={btn.ghost} aria-label={`Change ${jobName(c)}`}>
                          <Pencil className="size-3.5" />
                        </button>
                        <button type="button" onClick={() => remove(c)} className={`${btn.ghost} hover:text-red-600`} aria-label={`Remove ${jobName(c)}`}>
                          <Trash2 className="size-3.5" />
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
