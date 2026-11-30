"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { dayLabel, shiftDate, todayIST } from "@/lib/dates";

/** Same shape as workView() on the server. */
export interface WorkItem {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  supervisorId: string;
  supervisorName: string;
  task: string;
  quantity: string | null;
  date: string;
  status: "planned" | "done";
  remark: string | null;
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

function WorkFields({ f, set, suggestions }: { f: { task: string; quantity: string }; set: (k: "task" | "quantity", v: string) => void; suggestions: string[] }) {
  return (
    <>
      <label className="block">
        <span className={field.label}>Work type</span>
        <input value={f.task} onChange={(e) => set("task", e.target.value)} list="work-types" placeholder="e.g. Chakki, Loha cutting, Packing" className={field.input} data-autofocus="" required minLength={2} maxLength={120} />
        <datalist id="work-types">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      </label>
      <label className="block">
        <span className={field.label}>Quantity / details <span className="font-normal text-ink-faint">(optional)</span></span>
        <input value={f.quantity} onChange={(e) => set("quantity", e.target.value)} placeholder="e.g. 10 pieces" className={field.input} maxLength={200} />
      </label>
    </>
  );
}

/** Supervisor: plan work for any employee on any day from today on. */
export function AllotWorkButton({ employees, suggestions = [], defaultDate }: { employees: EmployeeOption[]; suggestions?: string[]; defaultDate?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ employeeId: "", task: "", quantity: "", date: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const show = () => {
    setF({ employeeId: "", task: "", quantity: "", date: defaultDate ?? todayIST() });
    setError(null);
    setOpen(true);
  };
  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: { ...f, quantity: f.quantity || undefined } });
        const who = employees.find((e) => e.id === f.employeeId)?.name ?? "the employee";
        toast(`Work given to ${who} for ${dayLabel(f.date)}`);
        router.refresh();
        // "Save & add another": keep the date and work type, pick the next employee
        if (again) setF((x) => ({ ...x, employeeId: "", quantity: "" }));
        else setOpen(false);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const valid = f.employeeId && f.task.trim().length >= 2 && f.date;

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
          <WorkFields f={f} set={set} suggestions={suggestions} />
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
                <span className="font-medium text-ink">{i.task}</span>
                {i.quantity && <span className="text-ink-soft"> · {i.quantity}</span>}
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

const REMARKS = ["Done well", "Done fully", "Partly done", "Needs rework"];

function MarkDoneButton({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [remark, setRemark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const submit = () =>
    run(async () => {
      setError(null);
      try {
        await api(`/api/v1/work/${w.id}/done`, { method: "POST", body: { remark } });
        setOpen(false);
        toast(`${w.employeeName}: marked done`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <>
      <button type="button" onClick={() => { setRemark(""); setError(null); setOpen(true); }} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
        <ClipboardCheck className="size-3.5" /> Mark done
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Mark work done" subtitle={`${w.employeeName} · ${w.empCode} · ${dayLabel(w.date)}`}>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4">
          <div className="rounded-xl border border-line p-3">
            <div className="font-semibold text-ink">{w.task}{w.quantity && <span className="font-normal text-ink-soft"> · {w.quantity}</span>}</div>
            <div className="mt-0.5 text-xs text-ink-faint">Given by {w.supervisorName}</div>
          </div>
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
            <button type="submit" disabled={pending || !remark.trim()} className={btn.primary}>{pending ? "Saving…" : "Mark done"}</button>
          </div>
          <div className="border-t border-line pt-4"><WorkHistory employeeId={w.employeeId} skip={w.id} /></div>
        </form>
      </Modal>
    </>
  );
}

/** Change work type, quantity, date; Admin / CEO can also reopen done work and pick past dates. */
function EditWorkButton({ w, admin, suggestions }: { w: WorkItem; admin: boolean; suggestions: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ task: "", quantity: "", date: "", remark: "", status: "planned" as WorkItem["status"] });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const show = () => {
    setF({ task: w.task, quantity: w.quantity ?? "", date: w.date, remark: w.remark ?? "", status: w.status });
    setError(null);
    setOpen(true);
  };
  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const body: Record<string, unknown> = { task: f.task, quantity: f.quantity || null, date: f.date };
        if (w.status === "done" || admin) Object.assign(body, { remark: f.remark || null });
        if (admin) body.status = f.status;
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
          <WorkFields f={f} set={set} suggestions={suggestions} />
          <DateField value={f.date} onChange={(d) => set("date", d)} allowPast={admin || f.date < todayIST()} />
          {admin && (
            <label className="block">
              <span className={field.label}>Status</span>
              <select value={f.status} onChange={(e) => set("status", e.target.value)} className={field.input}>
                <option value="planned">Not done yet</option>
                <option value="done">Done</option>
              </select>
            </label>
          )}
          {(w.status === "done" || admin) && (
            <label className="block">
              <span className={field.label}>Remark</span>
              <textarea value={f.remark} onChange={(e) => set("remark", e.target.value)} rows={2} maxLength={500} className={field.input} />
            </label>
          )}
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || f.task.trim().length < 2 || !f.date} className={btn.primary}>{pending ? "Saving…" : "Save changes"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function DeleteWorkButton({ w }: { w: WorkItem }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete this work?", message: `${w.employeeName} · “${w.task}” on ${dayLabel(w.date)}.`, tone: "danger", confirmLabel: "Delete" });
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
 * A list of work. Supervisors (meId) can mark done / edit / delete the work they gave;
 * `admin` (Admin, CEO) can on every row. `showDate` adds a date column (Upcoming, admin lists).
 */
export function WorkTable({ items, meId, admin = false, showDate = false, suggestions = [] }: { items: WorkItem[]; meId?: string; admin?: boolean; showDate?: boolean; suggestions?: string[] }) {
  const mine = (w: WorkItem) => admin || w.supervisorId === meId;
  const actions = (w: WorkItem) =>
    mine(w) && (
      <div className="flex items-center justify-end gap-1">
        {w.status === "planned" && w.date <= todayIST() && <MarkDoneButton w={w} />}
        <EditWorkButton w={w} admin={admin} suggestions={suggestions} />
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
              <div className="mt-0.5 text-sm text-ink">{w.task}{w.quantity && <span className="text-ink-soft"> · {w.quantity}</span>}</div>
            </div>
            <WorkStatus w={w} />
          </div>
          <div className="mt-1 text-xs text-ink-faint">
            {showDate && `${dayLabel(w.date)} · `}Given by {meId && w.supervisorId === meId ? "you" : w.supervisorName}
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
            {showDate && <th className={table.th}>Date</th>}
            <th className={table.th}>Employee</th>
            <th className={table.th}>Work</th>
            <th className={table.th}>Quantity / details</th>
            <th className={table.th}>Given by</th>
            <th className={table.th}>Status</th>
            <th className={table.th}>Remark</th>
            <th className={`${table.th} sticky right-0 bg-surface`}></th>
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.id} className={table.row}>
              {showDate && <td className={table.td}>{dayLabel(w.date)}</td>}
              <td className={table.tdStrong}>{w.employeeName} <span className="font-normal text-ink-faint">· {w.empCode}</span></td>
              <td className={`${table.td} max-w-48 truncate font-medium text-ink`} title={w.task}>{w.task}</td>
              <td className={`${table.td} max-w-48 truncate`} title={w.quantity ?? ""}>{w.quantity ?? "—"}</td>
              <td className={table.td}>{meId && w.supervisorId === meId ? "You" : w.supervisorName}</td>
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
