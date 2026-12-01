"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ClipboardCheck, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { clockIST, dayLabel, shiftDate, todayIST } from "@/lib/dates";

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

/** Supervisor: plan work for any employee on any day from today on. */
export function AllotWorkButton({ employees, defaultDate }: { employees: EmployeeOption[]; defaultDate?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ employeeId: "", description: "", date: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const show = () => {
    setF({ employeeId: "", description: "", date: defaultDate ?? todayIST() });
    setError(null);
    setOpen(true);
  };
  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/work", { method: "POST", body: f });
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
  const valid = f.employeeId && f.description.trim().length >= 2 && f.date;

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
          <DescriptionField value={f.description} onChange={(v) => set("description", v)} />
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
            <div className="whitespace-pre-line font-semibold text-ink">{w.description}</div>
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

/** Change the description and date; Admin / CEO can also reopen done work and pick past dates. */
function EditWorkButton({ w, admin }: { w: WorkItem; admin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ description: "", date: "", remark: "", status: "planned" as WorkItem["status"] });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const show = () => {
    setF({ description: w.description, date: w.date, remark: w.remark ?? "", status: w.status });
    setError(null);
    setOpen(true);
  };
  const submit = () =>
    run(async () => {
      setError(null);
      try {
        const body: Record<string, unknown> = { description: f.description, date: f.date };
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
          <DescriptionField value={f.description} onChange={(v) => set("description", v)} autoFocus />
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
            <button type="submit" disabled={pending || f.description.trim().length < 2 || !f.date} className={btn.primary}>{pending ? "Saving…" : "Save changes"}</button>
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
export function WorkTable({ items, meId, admin = false, showDate = false, showAssigned = false }: { items: WorkItem[]; meId?: string; admin?: boolean; showDate?: boolean; showAssigned?: boolean }) {
  const mine = (_w: WorkItem) => admin || !!meId;
  const actions = (w: WorkItem) =>
    mine(w) && (
      <div className="flex items-center justify-end gap-1">
        {w.status === "planned" && w.date <= todayIST() && <MarkDoneButton w={w} />}
        <EditWorkButton w={w} admin={admin} />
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
