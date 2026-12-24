"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, Timer, Trash2, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { Card, btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { cycleText, fmtSeconds, type CycleRule } from "@/lib/cycle-times";
import { DEPARTMENTS, DEPT_LABEL, tonsWork, type Department } from "@/lib/work-log";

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

/** Cycle Times: the standard time of one piece (or one ton) of each job. Add, change or remove. */
export function CycleTimesPanel({ rules, jobs, employees }: { rules: CycleRule[]; jobs: Jobs; employees: Person[] }) {
  const router = useRouter();
  const [dept, setDept] = useState<Department>("fitting");
  const [operation, setOperation] = useState("");
  const [part, setPart] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [seconds, setSeconds] = useState<number | null>(null);
  const [boxKey, setBoxKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<{ id: string; seconds: number | null } | null>(null);

  const j = jobs[dept];
  const perTon = tonsWork(dept, operation);
  const partList = j.parts.length ? j.parts : (j.options[operation] ?? []);
  const needsOp = dept !== "colour";
  const ready = (!needsOp || !!operation) && (!partList.length || !!part) && !!seconds && seconds > 0;

  const switchDept = (d: Department) => {
    setDept(d);
    setOperation("");
    setPart("");
    setError(null);
  };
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
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Department">
            {DEPARTMENTS.map((d) => (
              <button key={d} type="button" onClick={() => switchDept(d)} className={chip(dept === d)}>
                {DEPT_LABEL[d]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {needsOp && (
              <label className="block min-w-44">
                <span className={field.label}>{dept === "spares" ? "Spare part / work" : "Operation"}</span>
                <select value={operation} onChange={(e) => (setOperation(e.target.value), setPart(""))} className={small}>
                  <option value="">Choose…</option>
                  {j.operations.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            )}
            {partList.length > 0 && (
              <label className="block min-w-40">
                <span className={field.label}>{j.parts.length ? "Chakki part" : "Option"}</span>
                <select value={part} onChange={(e) => setPart(e.target.value)} className={small}>
                  <option value="">Choose…</option>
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
          <FormError message={error} />
          <p className="text-xs text-ink-faint">
            Efficiency = standard time (cycle time × quantity, or × tons for Loading / Unloading) ÷ hours worked (worker + assistants). A time for one employee wins over Everyone&apos;s.
          </p>
        </div>
      </Card>

      {/* The list, per department */}
      {DEPARTMENTS.map((d) => {
        const list = rules.filter((c) => c.department === d);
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
