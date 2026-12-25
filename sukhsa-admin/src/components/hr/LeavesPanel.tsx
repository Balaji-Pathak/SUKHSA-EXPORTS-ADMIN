"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarOff, CalendarPlus, Check, Clock, Search, UserRound, X, XCircle } from "lucide-react";
import { Badge, Card, EmptyState, PageButtons, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import {
  BALANCE_TYPES,
  LEAVE_STATUS,
  LEAVE_TYPES,
  LEAVE_TYPE_KEYS,
  MAX_LEAVE_SPAN,
  daysText,
  leaveDays,
  rangeText,
  splitLeave,
  type LeaveBalance,
  type LeaveStatus,
  type LeaveType,
} from "@/lib/leave";
import type { LeaveView } from "@/lib/services/leaves";

type Person = { id: string; name: string; empCode: string; department: string };
type Filters = { status: string; type: string; month: string; dept: string; q: string };
type Stats = { pending: number; approvedCount: number; approvedDays: number; rejected: number; todayOff: string[] };

const PER = 15;
const STATUS_TABS: { key: "" | LeaveStatus; label: string }[] = [
  { key: "", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "cancelled", label: "Cancelled" },
];
const label = (p: Person) => `${p.name} (${p.empCode})`;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * HR › Leaves. Counts on top, filters (status, type, month, department, search), the list with Approve / Reject
 * right in each row (Admin / CEO), and New leave with the employee's PL / SL balance shown while entering.
 */
export function LeavesPanel({
  base,
  filters,
  leaves,
  stats,
  people,
  departments,
  today,
  canDecide,
  viewerId,
}: {
  base: string;
  filters: Filters;
  leaves: LeaveView[];
  stats: Stats;
  people: Person[];
  departments: string[];
  today: string;
  canDecide: boolean;
  viewerId: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [rejecting, setRejecting] = useState<LeaveView | null>(null);
  const [page, setPage] = useState(1);
  const [pending, run] = useTransition();
  const key = JSON.stringify(filters);
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setPage(1);
  }
  const pages = Math.max(1, Math.ceil(leaves.length / PER));
  const pg = Math.min(page, pages);
  const shown = leaves.slice((pg - 1) * PER, pg * PER);
  const href = (patch: Partial<Filters>) => {
    const q = new URLSearchParams(Object.entries({ ...filters, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `${base}${q.size ? `?${q}` : ""}`;
  };
  const go = (patch: Partial<Filters>) => router.push(href(patch));
  const anyFilter = !!(filters.type || filters.month || filters.dept || filters.q);

  const act = (url: string, body: unknown, ok: string) =>
    run(async () => {
      try {
        const r = await api<LeaveView>(url, { method: "POST", body });
        toast(r.status === "approved" && r.unpaidDays ? `${ok} · ${daysText(r.unpaidDays)} unpaid` : ok);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  const approve = async (l: LeaveView) => {
    const split = l.type === "UL" ? `${daysText(l.totalDays)} unpaid` : l.unpaidDays ? `${daysText(l.paidDays)} ${l.type} + ${daysText(l.unpaidDays)} unpaid` : `${daysText(l.paidDays)} ${l.type}`;
    if (!(await confirmDialog({ title: `Approve leave for ${l.employeeName}?`, message: `${LEAVE_TYPES[l.type].label} · ${rangeText(l.from, l.to)} · ${split}. The balance is checked again when you approve.`, confirmLabel: "Approve" }))) return;
    act(`/api/v1/leaves/${l.id}/approve`, {}, `Leave approved for ${l.employeeName}`);
  };
  const cancel = async (l: LeaveView) => {
    if (!(await confirmDialog({ title: `Cancel leave ${l.leaveNo}?`, message: `${l.employeeName} · ${rangeText(l.from, l.to)}. ${l.status === "approved" ? "The days go back to their balance." : "It won't wait for approval any more."}`, tone: "danger", confirmLabel: "Cancel leave", cancelLabel: "Keep it" }))) return;
    act(`/api/v1/leaves/${l.id}/cancel`, {}, "Leave cancelled");
  };

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Leaves"
        subtitle={`PL and SL: 12 days each per employee per year. Days beyond the balance become Unpaid (absent). ${canDecide ? "You can approve or reject." : "Admin or the CEO approves."}`}
        actions={
          <button type="button" onClick={() => setAdding(true)} className={btn.primary} disabled={!people.length}>
            <CalendarPlus className="size-4" /> New leave
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Link href={href({ status: "pending" })} className="block rounded-2xl transition hover:-translate-y-0.5">
          <StatCard icon={Clock} label="Pending" value={stats.pending} hint={stats.pending ? (canDecide ? "waiting for your approval" : "waiting for approval") : "nothing waiting"} tone={stats.pending ? "accent" : "ink"} />
        </Link>
        <StatCard icon={Check} label="Approved this month" value={daysText(stats.approvedDays)} hint={`${stats.approvedCount} leave${stats.approvedCount === 1 ? "" : "s"}`} />
        <StatCard icon={XCircle} label="Rejected this month" value={stats.rejected} hint="requests" tone={stats.rejected ? "red" : "ink"} />
        <StatCard icon={UserRound} label="On leave today" value={stats.todayOff.length} hint={stats.todayOff.length ? stats.todayOff.slice(0, 3).join(", ") + (stats.todayOff.length > 3 ? ` +${stats.todayOff.length - 3}` : "") : "everyone expected"} tone="ink" />
      </div>

      <Card>
        <div className="space-y-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Status" className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1">
              {STATUS_TABS.map((t) => (
                <Link key={t.key} href={href({ status: t.key })} aria-current={filters.status === t.key ? "page" : undefined} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${filters.status === t.key ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}>
                  {t.label}
                  {t.key === "pending" && stats.pending > 0 && <span className={`rounded-full px-1.5 text-[11px] font-bold ${filters.status === "pending" ? "bg-white/25" : "bg-accent-soft text-accent"}`}>{stats.pending}</span>}
                </Link>
              ))}
            </nav>
            <SearchBox value={filters.q} onSearch={(q) => go({ q })} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Leave type" value={filters.type} onChange={(e) => go({ type: e.target.value })} className={`${field.input} py-2 sm:w-auto!`}>
              <option value="">All types</option>
              {LEAVE_TYPE_KEYS.map((t) => <option key={t} value={t}>{LEAVE_TYPES[t].label}</option>)}
            </select>
            <input aria-label="Month" type="month" value={filters.month} onChange={(e) => go({ month: e.target.value })} className={`${field.input} py-2 sm:w-auto!`} />
            <select aria-label="Department" value={filters.dept} onChange={(e) => go({ dept: e.target.value })} className={`${field.input} py-2 sm:w-auto!`}>
              <option value="">All departments</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            {anyFilter && (
              <Link href={href({ type: "", month: "", dept: "", q: "" })} className={btn.ghost}><X className="size-3.5" /> Clear filters</Link>
            )}
            <span className="ml-auto text-xs text-ink-faint">{leaves.length} leave{leaves.length === 1 ? "" : "s"}</span>
          </div>
        </div>

        {!leaves.length ? (
          <EmptyState icon={CalendarOff} title={filters.status || anyFilter ? "No leave matches" : "No leave yet"}>
            {filters.status || anyFilter ? "Try another status or clear the filters." : "Click New leave to enter an employee's leave."}
          </EmptyState>
        ) : (
          <>
            {/* Phone: cards */}
            <ul className="divide-y divide-line md:hidden">
              {shown.map((l) => (
                <li key={l.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{l.employeeName} <span className="text-xs font-normal text-ink-faint">{l.empCode}</span></div>
                      <div className="text-xs text-ink-soft">{rangeText(l.from, l.to)}{l.halfDay ? " · half day" : ""}</div>
                    </div>
                    <StatusBadge l={l} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs"><TypeBadge t={l.type} /> <DaysText l={l} /></div>
                  <p className="text-sm text-ink-soft">{l.reason}</p>
                  <Decision l={l} />
                  <RowActions l={l} canDecide={canDecide} viewerId={viewerId} busy={pending} onApprove={approve} onReject={setRejecting} onCancel={cancel} />
                </li>
              ))}
            </ul>
            {/* Tablet and desktop: table */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>Employee</th>
                    <th className={table.th}>Leave</th>
                    <th className={table.th}>Days</th>
                    <th className={`${table.th} hidden xl:table-cell`}>Reason</th>
                    <th className={table.th}>Status</th>
                    <th className={table.th} />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((l) => (
                    <tr key={l.id} className={`${table.row} ${l.status === "pending" ? "bg-accent-soft/30" : ""}`}>
                      <td className={`${table.td} max-w-60`}>
                        <div className="font-semibold text-ink">{l.employeeName}</div>
                        <div className="text-xs text-ink-faint">{l.empCode} · {l.department} · {l.leaveNo}</div>
                        <div className="mt-0.5 truncate text-xs text-ink-soft xl:hidden" title={l.reason}>{l.reason}</div>
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}>
                        <span className="inline-flex items-center gap-2"><TypeBadge t={l.type} /> {rangeText(l.from, l.to)}</span>
                        {l.halfDay && <div className="text-xs text-ink-faint">half day</div>}
                        {l.status === "approved" && l.from <= today && l.to >= today && <div className="text-xs font-semibold text-brand">On leave today</div>}
                      </td>
                      <td className={`${table.td} whitespace-nowrap`}><DaysText l={l} /></td>
                      <td className={`${table.td} hidden max-w-56 xl:table-cell`}><span className="line-clamp-2" title={l.reason}>{l.reason}</span></td>
                      <td className={`${table.td} max-w-52 whitespace-normal`}>
                        <StatusBadge l={l} />
                        <Decision l={l} />
                      </td>
                      <td className={`${table.td} text-right`}>
                        <RowActions l={l} canDecide={canDecide} viewerId={viewerId} busy={pending} onApprove={approve} onReject={setRejecting} onCancel={cancel} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line px-4 py-3 sm:px-5">
              <PageButtons page={pg} pages={pages} total={leaves.length} per={PER} what="leaves" onPage={(p) => (setPage(p), window.scrollTo({ top: 0, behavior: "smooth" }))} />
            </div>
          </>
        )}
      </Card>

      <Modal open={adding} onClose={() => setAdding(false)} size="lg" title="New leave" subtitle="Choose the employee and dates. Their PL / SL balance shows below; extra days become Unpaid.">
        {adding && <LeaveForm people={people} today={today} canDecide={canDecide} onDone={() => setAdding(false)} />}
      </Modal>
      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Reject leave" subtitle={rejecting ? `${rejecting.employeeName} · ${LEAVE_TYPES[rejecting.type].label} · ${rangeText(rejecting.from, rejecting.to)}` : undefined}>
        {rejecting && <RejectForm l={rejecting} onDone={() => setRejecting(null)} />}
      </Modal>
    </div>
  );
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [q, setQ] = useState(value);
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setQ(value);
  }
  return (
    <form
      className="relative w-full max-w-xs"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(q.trim());
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
      <input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => q.trim() !== value && onSearch(q.trim())} placeholder="Search name, code, LV no., reason" className={`${field.input} py-2 pl-9`} />
    </form>
  );
}

const TypeBadge = ({ t }: { t: LeaveType }) => <Badge tone={LEAVE_TYPES[t].tone}>{LEAVE_TYPES[t].short}</Badge>;
const StatusBadge = ({ l }: { l: LeaveView }) => <Badge tone={LEAVE_STATUS[l.status].tone}>{LEAVE_STATUS[l.status].label}</Badge>;

function DaysText({ l }: { l: LeaveView }) {
  return (
    <span>
      <b className="text-ink">{daysText(l.totalDays)}</b>
      {l.type !== "UL" && l.unpaidDays > 0 && (
        <span className="block text-xs font-semibold text-red-600" title="More days than the balance: the extra days are absent, not paid">
          {daysText(l.paidDays)} {l.type} + {daysText(l.unpaidDays)} unpaid
        </span>
      )}
    </span>
  );
}

function Decision({ l }: { l: LeaveView }) {
  return (
    <div className="mt-1 min-w-44 max-w-56 whitespace-normal text-xs text-ink-faint">
      {l.status === "pending" ? `Entered by ${l.createdByName} · ${when(l.createdAt)}` : l.decidedByName ? `${l.status === "cancelled" ? "Cancelled" : l.status === "approved" ? "Approved" : "Rejected"} by ${l.decidedByName}${l.decidedAt ? ` · ${when(l.decidedAt)}` : ""}` : `Entered by ${l.createdByName}`}
      {l.decisionNote && <span className={`block ${l.status === "rejected" ? "font-semibold text-red-600" : ""}`}>“{l.decisionNote}”</span>}
    </div>
  );
}

function RowActions({ l, canDecide, viewerId, busy, onApprove, onReject, onCancel }: { l: LeaveView; canDecide: boolean; viewerId: string; busy: boolean; onApprove: (l: LeaveView) => void; onReject: (l: LeaveView) => void; onCancel: (l: LeaveView) => void }) {
  const mayCancel = l.status === "pending" ? canDecide || l.createdById === viewerId : l.status === "approved" && canDecide;
  if (!(l.status === "pending" && canDecide) && !mayCancel) return null;
  return (
    <span className="inline-flex justify-end gap-1 whitespace-nowrap">
      {l.status === "pending" && canDecide && (
        <>
          <button type="button" disabled={busy} onClick={() => onApprove(l)} className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-on-brand transition hover:opacity-90 disabled:opacity-50"><Check className="size-3.5" /> Approve</button>
          <button type="button" disabled={busy} onClick={() => onReject(l)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-600 transition hover:bg-red-500/15 disabled:opacity-50"><X className="size-3.5" /> Reject</button>
        </>
      )}
      {mayCancel && <button type="button" disabled={busy} onClick={() => onCancel(l)} className={btn.ghost}>Cancel</button>}
    </span>
  );
}

function RejectForm({ l, onDone }: { l: LeaveView; onDone: () => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const note = String(new FormData(e.currentTarget).get("note") ?? "");
        run(async () => {
          setError(null);
          try {
            await api(`/api/v1/leaves/${l.id}/reject`, { method: "POST", body: { note } });
            toast(`Leave rejected for ${l.employeeName}`);
            onDone();
            router.refresh();
          } catch (err) {
            setError((err as Error).message);
          }
        });
      }}
    >
      <p className="text-sm text-ink-soft">Reason given: <b className="text-ink">{l.reason}</b></p>
      <label className="block">
        <span className={field.label}>Why is it rejected? <span className="text-red-600">*</span></span>
        <textarea name="note" rows={3} minLength={3} maxLength={300} required data-autofocus placeholder="e.g. Rush order that week, take it after 5 Jan" className={field.input} />
        <span className={field.hint}>{l.createdByName} sees this reason.</span>
      </label>
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={btn.secondary}>Back</button>
        <button type="submit" disabled={pending} className={btn.danger}>{pending ? "Rejecting…" : "Reject leave"}</button>
      </div>
    </form>
  );
}

function LeaveForm({ people, today, canDecide, onDone }: { people: Person[]; today: string; canDecide: boolean; onDone: () => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [type, setType] = useState<LeaveType>("PL");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState("");
  const [bal, setBal] = useState<{ key: string; b: LeaveBalance | null; error?: string } | null>(null);
  const byLabel = useMemo(() => new Map(people.map((p) => [label(p).toLowerCase(), p])), [people]);
  const person = byLabel.get(who.trim().toLowerCase());
  const year = Number(from.slice(0, 4)) || Number(today.slice(0, 4));
  const balKey = person ? `${person.id}|${year}` : "";
  const loading = !!balKey && bal?.key !== balKey;
  const balance = bal?.key === balKey ? bal.b : null;

  // The employee's balance for the leave's year, fetched when the employee or year changes.
  const seq = useRef(0);
  useEffect(() => {
    if (!balKey) return;
    const n = ++seq.current;
    const [id, y] = balKey.split("|");
    api<LeaveBalance>(`/api/v1/leaves/balance?employeeId=${encodeURIComponent(id!)}&year=${y}`)
      .then((b) => n === seq.current && setBal({ key: balKey, b }))
      .catch((e) => n === seq.current && setBal({ key: balKey, b: null, error: (e as Error).message }));
  }, [balKey]);

  const oneDay = from === to;
  const { dates, sundays, total } = leaveDays(from, to, half && oneDay);
  const badRange = !!from && !!to && to < from;
  const tooLong = !badRange && dates.length === 0 && sundays === 0 && !!from && !!to;
  const crossYear = from.slice(0, 4) !== to.slice(0, 4);
  const left = balance && type !== "UL" ? balance[type].left : 0;
  const split = splitLeave(type, total, left);

  const submit = (approve: boolean) =>
    run(async () => {
      setError(null);
      try {
        const r = await api<LeaveView>("/api/v1/leaves", { method: "POST", body: { employeeId: person?.id ?? "", type, from, to, halfDay: half && oneDay, reason, approve } });
        toast(`${r.leaveNo} ${approve ? "saved and approved" : "saved · waiting for approval"}`);
        onDone();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <label className="block">
        <span className={field.label}>Employee <span className="text-red-600">*</span></span>
        <input list="leave-people" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Search employee by name or code…" className={`${field.input} ${who.trim() && !person ? "border-red-500!" : ""}`} data-autofocus required />
        <datalist id="leave-people">{people.map((p) => <option key={p.id} value={label(p)}>{p.department}</option>)}</datalist>
        {who.trim() && !person && <span className="mt-1 block text-xs font-semibold text-red-600">Pick the employee from the list</span>}
      </label>

      {/* Balance of the year */}
      {person && (
        <div className="rounded-2xl border border-line bg-surface-2/50 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-soft">
            <span>{person.name} · balance {year}</span>
            {loading && <span className="text-ink-faint">Loading…</span>}
          </div>
          {bal?.error && bal.key === balKey ? (
            <FormError message={bal.error} />
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {BALANCE_TYPES.map((t) => {
                const b = balance?.[t];
                return (
                  <div key={t} className={`rounded-xl border bg-surface px-3 py-2 ${type === t ? "border-brand" : "border-line"}`}>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{LEAVE_TYPES[t].label}</div>
                    <div className={`text-lg font-extrabold tabular-nums ${b && b.left <= 0 ? "text-red-600" : "text-ink"}`}>{b ? b.left : "–"} <span className="text-xs font-semibold text-ink-faint">of {LEAVE_TYPES[t].perYear} left</span></div>
                    {b && <div className="text-[11px] text-ink-faint">{b.used} used{b.pending ? ` · ${b.pending} pending` : ""}</div>}
                  </div>
                );
              })}
              <div className="rounded-xl border border-line bg-surface px-3 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Unpaid</div>
                <div className="text-lg font-extrabold tabular-nums text-ink">{balance ? balance.unpaid : "–"} <span className="text-xs font-semibold text-ink-faint">days</span></div>
                <div className="text-[11px] text-ink-faint">this year, approved</div>
              </div>
            </div>
          )}
        </div>
      )}

      <div>
        <span className={field.label}>Leave type <span className="text-red-600">*</span></span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Leave type">
          {LEAVE_TYPE_KEYS.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => setType(t)} className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${type === t ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`}>
              {LEAVE_TYPES[t].label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>From <span className="text-red-600">*</span></span>
          <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), e.target.value > to && setTo(e.target.value))} className={field.input} required />
        </label>
        <label className="block">
          <span className={field.label}>To <span className="text-red-600">*</span></span>
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={`${field.input} ${badRange || crossYear ? "border-red-500!" : ""}`} required />
        </label>
      </div>
      {oneDay && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
          Half day <span className="text-ink-faint">(counts 0.5)</span>
        </label>
      )}

      {/* What will be saved */}
      <div className={`rounded-xl px-3 py-2.5 text-sm ${badRange || crossYear || tooLong || (!dates.length && from && to) ? "bg-red-500/10 text-red-600" : balance && split.unpaid && type !== "UL" ? "bg-accent-soft text-ink" : "bg-brand-soft/60 text-ink"}`}>
        {badRange ? (
          "The To date can't be before the From date."
        ) : crossYear ? (
          "From and To must be in the same year. Enter next year's days as a second leave."
        ) : tooLong ? (
          `One leave can cover at most ${MAX_LEAVE_SPAN} days.`
        ) : !dates.length ? (
          "Those dates are only Sundays. Sundays are never counted."
        ) : (
          <>
            <b>{daysText(total)}</b> of leave{sundays ? ` (${sundays} Sunday${sundays === 1 ? "" : "s"} left out)` : ""}.
            {person && balance && type !== "UL" && (
              split.unpaid ? (
                <span className="mt-1 block font-semibold text-accent">
                  {left <= 0 ? `No ${type} left this year:` : `Only ${daysText(left)} ${type} left:`} {split.paid ? `${daysText(split.paid)} ${type} + ` : ""}{daysText(split.unpaid)} Unpaid (absent, not paid).
                </span>
              ) : (
                <span className="mt-1 block text-ink-soft">All {type}. {daysText(left - split.paid)} {type} will be left.</span>
              )
            )}
            {type === "UL" && <span className="mt-1 block text-ink-soft">Unpaid: these days are absent and not paid.</span>}
          </>
        )}
      </div>

      <label className="block">
        <span className={field.label}>Reason <span className="text-red-600">*</span></span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} minLength={3} maxLength={300} required placeholder="e.g. Sister's wedding in the village" className={field.input} />
      </label>

      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button type="button" onClick={onDone} className={btn.secondary}>Cancel</button>
        {canDecide && (
          <button type="button" disabled={pending || !person || !dates.length || crossYear} onClick={() => { if (reason.trim().length < 3) return setError("Write the reason (at least 3 letters)"); submit(true); }} className={btn.secondary}>
            <Check className="size-4" /> Save &amp; approve
          </button>
        )}
        <button type="submit" disabled={pending || !person || !dates.length || crossYear} className={btn.primary}>
          <CalendarClock className="size-4" /> {pending ? "Saving…" : canDecide ? "Save as pending" : "Send for approval"}
        </button>
      </div>
    </form>
  );
}
