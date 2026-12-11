"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Hammer, IndianRupee, ListChecks, Lock, Pencil, Plus, Settings2, Timer, Trash2, Users } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, Card, EmptyState, MonthPicker, StatCard, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { ThekaSheetButtons } from "@/components/admin/MonthSheets";
import { api } from "@/lib/client/api";
import { currentMonthIST, dayLabel, fmtRupees, monthLabel, todayIST } from "@/lib/dates";
import { rateChoices } from "@/lib/theka-rates";

/** Same shapes as entryView() / operationView() on the server. */
export interface ThekaEntryItem {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  month: string;
  date: string | null;
  operationId: string;
  operationName: string;
  rate: number;
  pieces: number;
  amount: number;
  hours: number;
  note: string | null;
  createdByName: string;
}
export interface ThekaOperationItem {
  id: string;
  name: string;
  rate: number;
  active: boolean;
}
export interface PersonOption {
  id: string;
  name: string;
  empCode: string;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const rate = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Theka (contract) work for one month, laid out like the company's contract sheet:
 * per employee, each operation with pieces, per-piece rate and contract pay, plus Theka hours.
 * Supervisors, Admin and the CEO add / edit / delete entries; only Admin and the CEO change operation rates.
 */
export function ThekaPanel({
  month,
  basePath,
  locked,
  entries,
  operations,
  employees,
  canEditRates,
  initialEmployee = "",
  google = null,
}: {
  month: string;
  basePath: string;
  /** Why the month can't change (payroll submitted / approved / paid), or null */
  locked: string | null;
  entries: ThekaEntryItem[];
  operations: ThekaOperationItem[];
  employees: PersonOption[];
  canEditRates: boolean;
  initialEmployee?: string;
  /** The month's Google Sheet, for Admin / CEO only (null: not shown) */
  google?: { connected: boolean; link: { url: string; syncedAt: string } | null } | null;
}) {
  const [emp, setEmp] = useState(initialEmployee);
  const [op, setOp] = useState("");
  const shown = entries.filter((e) => (!emp || e.employeeId === emp) && (!op || e.operationId === op));

  // Group by employee, like the contract sheet
  const groups = useMemo(() => {
    const m = new Map<string, { id: string; code: string; name: string; rows: ThekaEntryItem[] }>();
    for (const e of shown) {
      const g = m.get(e.employeeId) ?? { id: e.employeeId, code: e.empCode, name: e.employeeName, rows: [] };
      g.rows.push(e);
      m.set(e.employeeId, g);
    }
    return [...m.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [shown]);

  const totalPay = r2(shown.reduce((s, e) => s + e.amount, 0));
  const totalHours = r2(shown.reduce((s, e) => s + e.hours, 0));
  const people = [...new Map(entries.map((e) => [e.employeeId, { id: e.employeeId, name: e.employeeName, empCode: e.empCode }])).values()];
  const filterPeople = [...new Map([...people, ...employees].map((p) => [p.id, p])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const usedOps = operations.filter((o) => entries.some((e) => e.operationId === o.id));

  return (
    <div className="animate-rise space-y-6">
      <div className="mb-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Theka work</h1>
          <p className="mt-1 text-sm text-ink-soft">Contract work: Contract pay = pieces × per-piece rate. Theka hours come off the hourly-paid hours once, in payroll.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={basePath} />
          <OperationsButton operations={operations} canEditRates={canEditRates} />
          {!locked && <EntryButton month={month} operations={operations} employees={employees} defaultEmployee={emp} />}
        </div>
      </div>

      {locked && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <Lock className="mt-0.5 size-4 shrink-0" /> {locked}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} label="Contract pay" value={fmtRupees(totalPay)} hint={monthLabel(month)} />
        <StatCard icon={Users} label="Employees" value={groups.length} tone="ink" />
        <StatCard icon={ListChecks} label="Entries" value={shown.length} tone="ink" />
        <StatCard icon={Timer} label="Theka hours" value={`${num(totalHours)}h`} hint="Taken off hourly-paid hours" tone="accent" />
      </div>

      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-4">
          <label className="block min-w-48 flex-1 sm:flex-none">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-faint">Employee</span>
            <select value={emp} onChange={(e) => setEmp(e.target.value)} className={field.input}>
              <option value="">All employees</option>
              {filterPeople.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.empCode}</option>)}
            </select>
          </label>
          <label className="block min-w-48 flex-1 sm:flex-none">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-ink-faint">Operation</span>
            <select value={op} onChange={(e) => setOp(e.target.value)} className={field.input}>
              <option value="">All operations</option>
              {usedOps.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            <a href={`/api/v1/theka/export?month=${month}&format=xlsx`} className={btn.secondary} title="Contract sheet + every entry, as an Excel workbook">
              <FileSpreadsheet className="size-4" /> Excel
            </a>
            <a href={`/api/v1/theka/export?month=${month}&format=csv`} className={btn.secondary}>
              <Download className="size-4" /> CSV
            </a>
            {google && <ThekaSheetButtons key={month} month={month} link={google.link} connected={google.connected} />}
          </div>
        </div>

        {groups.length === 0 ? (
          <EmptyState icon={Hammer} title={`No Theka work in ${monthLabel(month)}${emp || op ? " for this filter" : ""}`}>
            {locked ? "This month is locked for payroll." : "Use “Add Theka work” to record pieces for an employee, for a day or the whole month."}
          </EmptyState>
        ) : (
          <>
            {/* Phone: one card per employee */}
            <ul className="divide-y divide-line md:hidden">
              {groups.map((g) => (
                <li key={g.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="font-semibold text-ink">{g.name} <span className="font-normal text-ink-faint">· {g.code}</span></div>
                    <div className="font-bold tabular-nums text-ink">{fmtRupees(r2(g.rows.reduce((s, e) => s + e.amount, 0)))}</div>
                  </div>
                  <ul className="mt-2 space-y-2">
                    {g.rows.map((e) => (
                      <li key={e.id} className="rounded-xl border border-line px-3 py-2 text-sm">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-ink">{e.operationName}</div>
                            <div className="text-xs text-ink-faint">
                              {e.date ? dayLabel(e.date) : "Whole month"} · {num(e.pieces)} × {rate(e.rate)}{e.hours ? ` · ${num(e.hours)}h` : ""}
                            </div>
                          </div>
                          <div className="shrink-0 font-semibold tabular-nums text-ink">{fmtRupees(e.amount)}</div>
                        </div>
                        {!locked && (
                          <div className="mt-1 flex justify-end gap-1">
                            <EntryButton month={month} operations={operations} employees={employees} entry={e} />
                            <DeleteEntry e={e} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>

            {/* Tablet / desktop: the contract sheet */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={`${table.table} min-w-[900px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Employee / Date</th>
                    <th className={table.th}>Operation</th>
                    <th className={table.thNum}>Pieces</th>
                    <th className={table.thNum}>Rate / piece</th>
                    <th className={table.thNum}>Contract pay</th>
                    <th className={table.thNum}>Theka hrs</th>
                    <th className={table.th}>Entered by</th>
                    <th className={table.th} />
                  </tr>
                </thead>
                {groups.map((g) => {
                  const pay = r2(g.rows.reduce((s, e) => s + e.amount, 0));
                  const hrs = r2(g.rows.reduce((s, e) => s + e.hours, 0));
                  return (
                    <tbody key={g.id}>
                      <tr className="bg-surface-2/60">
                        <td className={table.tdStrong} colSpan={4}>{g.name} <span className="font-normal text-ink-faint">· {g.code} · {g.rows.length} entr{g.rows.length === 1 ? "y" : "ies"}</span></td>
                        <td className={table.num}><b>{fmtRupees(pay)}</b></td>
                        <td className={table.num}><b>{num(hrs)}h</b></td>
                        <td className={table.td} colSpan={2} />
                      </tr>
                      {g.rows.map((e) => (
                        <tr key={e.id} className={table.row}>
                          <td className={table.td}>{e.date ? dayLabel(e.date) : <Badge>Whole month</Badge>}</td>
                          <td className={`${table.td} font-medium text-ink`} title={e.note ?? ""}>{e.operationName}{e.note && <span className="block text-xs font-normal text-ink-faint">{e.note}</span>}</td>
                          <td className={table.num}>{num(e.pieces)}</td>
                          <td className={table.num}>{rate(e.rate)}</td>
                          <td className={table.num}>{fmtRupees(e.amount)}</td>
                          <td className={table.num}>{e.hours ? `${num(e.hours)}h` : "—"}</td>
                          <td className={table.td}>{e.createdByName}</td>
                          <td className={`${table.td} text-right`}>
                            {!locked && (
                              <span className="inline-flex items-center gap-1">
                                <EntryButton month={month} operations={operations} employees={employees} entry={e} />
                                <DeleteEntry e={e} />
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
                <tfoot>
                  <tr className="bg-brand-soft/60">
                    <td className={table.tdStrong} colSpan={4}>TOTAL · {groups.length} employee{groups.length === 1 ? "" : "s"}</td>
                    <td className={table.num}><b>{fmtRupees(totalPay)}</b></td>
                    <td className={table.num}><b>{num(totalHours)}h</b></td>
                    <td className={table.td} colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

// ---------- add / edit an entry ----------

type Form = { kind: "day" | "month"; employeeId: string; date: string; month: string; operationId: string; rate: string; pieces: string; hours: string; note: string };

function EntryButton({ month, operations, employees, entry, defaultEmployee = "" }: { month: string; operations: ThekaOperationItem[]; employees: PersonOption[]; entry?: ThekaEntryItem; defaultEmployee?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>({ kind: "day", employeeId: "", date: "", month: "", operationId: "", rate: "", pieces: "", hours: "", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const show = () => {
    const today = todayIST();
    // New entries default to today when this month is the current month, else to the whole selected month.
    const isCurrent = month === currentMonthIST();
    setF(
      entry
        ? { kind: entry.date ? "day" : "month", employeeId: entry.employeeId, date: entry.date ?? "", month: entry.month, operationId: entry.operationId, rate: String(entry.rate), pieces: String(entry.pieces), hours: entry.hours ? String(entry.hours) : "", note: entry.note ?? "" }
        : { kind: isCurrent ? "day" : "month", employeeId: defaultEmployee, date: isCurrent ? today : `${month}-01`, month, operationId: "", rate: "", pieces: "", hours: "", note: "" },
    );
    setError(null);
    setOpen(true);
  };

  const activeOps = operations.filter((o) => o.active || o.id === entry?.operationId);
  const pickedOp = operations.find((o) => o.id === f.operationId);
  // Editing the same operation keeps the entry's saved rate; another operation takes its current rate.
  const baseRate = entry && f.operationId === entry.operationId ? entry.rate : (pickedOp?.rate ?? 0);
  // Some operations (e.g. Loading Unloading ₹80 / ₹70) offer more than one rate to pick from.
  const choices = pickedOp ? [...new Set([...rateChoices(pickedOp.name, pickedOp.rate), baseRate])].sort((a, b) => b - a) : [];
  const effRate = f.rate && choices.includes(Number(f.rate)) ? Number(f.rate) : baseRate;
  const pieces = Number(f.pieces) || 0;
  const pay = r2(pieces * effRate);
  const people = entry && !employees.some((e) => e.id === entry.employeeId) ? [{ id: entry.employeeId, name: entry.employeeName, empCode: entry.empCode }, ...employees] : employees;
  const valid = f.employeeId && f.operationId && pieces > 0 && (f.kind === "day" ? f.date : f.month);

  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        const body = { employeeId: f.employeeId, kind: f.kind, ...(f.kind === "day" ? { date: f.date } : { month: f.month }), operationId: f.operationId, rate: effRate, pieces, hours: Number(f.hours) || 0, note: f.note.trim() || null };
        await api(entry ? `/api/v1/theka/entries/${entry.id}` : "/api/v1/theka/entries", { method: entry ? "PUT" : "POST", body });
        const who = people.find((p) => p.id === f.employeeId)?.name ?? "";
        toast(entry ? "Theka work updated" : `Saved: ${who} · ${pickedOp?.name ?? ""} · ${fmtRupees(pay)}`);
        router.refresh();
        // "Save & add another": keep the employee and the day / month, clear the work
        if (again) setF((x) => ({ ...x, operationId: "", rate: "", pieces: "", hours: "", note: "" }));
        else setOpen(false);
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const chip = (on: boolean) => `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`;

  return (
    <>
      {entry ? (
        <button type="button" onClick={show} className={btn.ghost} aria-label="Edit"><Pencil className="size-3.5" /> Edit</button>
      ) : (
        <button type="button" onClick={show} className={`${btn.primary} whitespace-nowrap`}><Plus className="size-4" /> Add Theka work</button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={entry ? "Edit Theka work" : "Add Theka work"} subtitle="Contract pay = pieces × the operation's rate">
        <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => set("kind", "day")} className={chip(f.kind === "day")}>One day</button>
            <button type="button" onClick={() => set("kind", "month")} className={chip(f.kind === "month")}>Whole month</button>
          </div>
          <label className="block">
            <span className={field.label}>Employee</span>
            <select value={f.employeeId} onChange={(e) => set("employeeId", e.target.value)} className={field.input} required>
              <option value="">Choose an employee…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.empCode}</option>)}
            </select>
          </label>
          {f.kind === "day" ? (
            <label className="block">
              <span className={field.label}>Date</span>
              <input type="date" value={f.date} max={todayIST()} onChange={(e) => set("date", e.target.value)} className={`${field.input} w-48`} required />
              {f.date && <span className={field.hint}>{dayLabel(f.date)}</span>}
            </label>
          ) : (
            <label className="block">
              <span className={field.label}>Month</span>
              <input type="month" value={f.month} max={currentMonthIST()} onChange={(e) => set("month", e.target.value)} className={`${field.input} w-48`} required />
              <span className={field.hint}>For a past month&apos;s totals, without entering every date.</span>
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <label className="block">
              <span className={field.label}>Operation</span>
              <select value={f.operationId} onChange={(e) => setF((x) => ({ ...x, operationId: e.target.value, rate: "" }))} className={field.input} required>
                <option value="">Choose an operation…</option>
                {activeOps.map((o) => <option key={o.id} value={o.id}>{o.name}{o.active ? "" : " (no longer in use)"}</option>)}
              </select>
              <span className={field.hint}>Not in the list? Add it under “Operations &amp; rates”.</span>
            </label>
            {/* From the selected operation; a choice only for operations with more than one rate */}
            <label className="block">
              <span className={field.label}>Price per piece</span>
              {choices.length > 1 ? (
                <>
                  <select value={String(effRate)} onChange={(e) => set("rate", e.target.value)} className={`${field.input} font-semibold tabular-nums`}>
                    {choices.map((c) => <option key={c} value={String(c)}>{rate(c)}</option>)}
                  </select>
                  <span className={field.hint}>Choose the rate</span>
                </>
              ) : (
                <>
                  <input value={f.operationId ? rate(effRate) : ""} placeholder="—" readOnly tabIndex={-1} className={`${field.input} cursor-default bg-surface-2 font-semibold tabular-nums`} aria-readonly="true" />
                  <span className={field.hint}>{f.operationId ? "From the operation" : "Choose an operation"}</span>
                </>
              )}
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={field.label}>Number of pieces</span>
              <input type="number" inputMode="decimal" min={0} step="any" value={f.pieces} onChange={(e) => set("pieces", e.target.value)} className={field.input} placeholder="e.g. 500" required />
            </label>
            <label className="block">
              <span className={field.label}>Theka hours</span>
              <input type="number" inputMode="decimal" min={0} step="0.25" value={f.hours} onChange={(e) => set("hours", e.target.value)} className={field.input} placeholder="0" />
              <span className={field.hint}>Hours on this Theka work. That day&apos;s normal hours = worked − Theka (e.g. 8h − 5h = 3h).</span>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-brand/30 bg-brand-soft/50 px-4 py-3 text-sm">
            <div><div className="text-xs text-ink-faint">Pieces</div><div className="font-semibold tabular-nums text-ink">{num(pieces)}</div></div>
            <div><div className="text-xs text-ink-faint">Price per piece</div><div className="font-semibold tabular-nums text-ink">{f.operationId ? rate(effRate) : "—"}</div></div>
            <div><div className="text-xs text-ink-faint">Total contract pay</div><div className="text-base font-extrabold tabular-nums text-brand">{fmtRupees(pay)}</div></div>
          </div>
          <label className="block">
            <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
            <input value={f.note} onChange={(e) => set("note", e.target.value)} maxLength={300} className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            {!entry && <button type="button" disabled={pending || !valid} onClick={() => save(true)} className={btn.secondary}>Save &amp; add another</button>}
            <button type="submit" disabled={pending || !valid} className={btn.primary}>{pending ? "Saving…" : entry ? "Save changes" : "Save"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function DeleteEntry({ e }: { e: ThekaEntryItem }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete this Theka work?", message: `${e.employeeName} · ${e.operationName} · ${num(e.pieces)} pieces · ${fmtRupees(e.amount)} (${e.date ? dayLabel(e.date) : "whole month"}).`, tone: "danger", confirmLabel: "Delete" });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/theka/entries/${e.id}`, { method: "DELETE" });
        toast("Theka work deleted");
        router.refresh();
      } catch (err) {
        toast((err as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void remove()} className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10" aria-label="Delete">
      <Trash2 className="size-3.5" />
    </button>
  );
}

// ---------- operations & rates ----------

function OperationsButton({ operations, canEditRates }: { operations: ThekaOperationItem[]; canEditRates: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const add = () =>
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/theka/operations", { method: "POST", body: { name, rate: Number(newRate) } });
        toast(`Operation "${name.trim()}" added`);
        setName("");
        setNewRate("");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const patch = (o: ThekaOperationItem, body: Record<string, unknown>, done: string) =>
    run(async () => {
      setError(null);
      try {
        await api(`/api/v1/theka/operations/${o.id}`, { method: "PATCH", body });
        toast(done);
        setEdits((x) => ({ ...x, [o.id]: "" }));
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true); }} className={btn.secondary}>
        <Settings2 className="size-4" /> Operations &amp; rates
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Operations & rates" subtitle={canEditRates ? "Change a rate for new entries; saved entries keep their rate" : "Rates are set by Admin or the CEO"}>
        <div className="space-y-4">
          <form onSubmit={(e) => { e.preventDefault(); add(); }} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
            <label className="block">
              <span className={field.label}>New operation</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. CHAKKI FITTING" className={field.input} maxLength={80} />
            </label>
            <label className="block">
              <span className={field.label}>Rate / piece (₹)</span>
              <input type="number" inputMode="decimal" min={0} step="any" value={newRate} onChange={(e) => setNewRate(e.target.value)} className={field.input} />
            </label>
            <button type="submit" disabled={pending || name.trim().length < 2 || !(Number(newRate) > 0)} className={btn.primary}><Plus className="size-4" /> Add</button>
          </form>
          <FormError message={error} />
          <ul className="divide-y divide-line rounded-xl border border-line">
            {operations.map((o) => (
              <li key={o.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${o.active ? "" : "opacity-60"}`}>
                <span className="min-w-0 font-medium text-ink">{o.name}{!o.active && <span className="ml-2 text-xs text-ink-faint">(not in use)</span>}</span>
                {canEditRates ? (
                  <span className="flex items-center gap-1.5">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={edits[o.id] ?? ""}
                      placeholder={String(o.rate)}
                      onChange={(e) => setEdits((x) => ({ ...x, [o.id]: e.target.value }))}
                      className={`${field.input} w-24 py-1.5`}
                      aria-label={`Rate for ${o.name}`}
                    />
                    <button type="button" disabled={pending || !(Number(edits[o.id]) > 0) || Number(edits[o.id]) === o.rate} onClick={() => patch(o, { rate: Number(edits[o.id]) }, `${o.name}: rate ₹${edits[o.id]}`)} className={btn.ghost}>Save</button>
                    <button type="button" disabled={pending} onClick={() => patch(o, { active: !o.active }, o.active ? `${o.name} hidden from new entries` : `${o.name} back in use`)} className={btn.ghost}>{o.active ? "Hide" : "Use again"}</button>
                  </span>
                ) : (
                  <span className="tabular-nums text-ink-soft">{rate(o.rate)} / piece</span>
                )}
              </li>
            ))}
            {operations.length === 0 && <li className="px-3 py-4 text-sm text-ink-faint">No operations yet.</li>}
          </ul>
        </div>
      </Modal>
    </>
  );
}
