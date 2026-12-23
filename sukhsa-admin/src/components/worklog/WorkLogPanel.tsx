"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Calculator,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { WorkLogSheetButtons } from "@/components/admin/MonthSheets";
import {
  Badge,
  Card,
  EmptyState,
  MonthPicker,
  btn,
  field,
  table,
} from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { currentMonthIST, dayLabel, monthLabel } from "@/lib/dates";
import {
  DEPARTMENTS,
  DEPT_LABEL,
  hoursLabel,
  perPiece,
  r2,
  type Department,
  type WorkType,
} from "@/lib/work-log";

/** Same shape as workView() on the server. */
export interface WorkEntry {
  id: string;
  date: string;
  month: string;
  department: Department;
  rows: {
    employeeId: string;
    empCode: string;
    name: string;
    operation: string;
    spareItem: string | null;
    chakkiPart: string | null;
    category: string | null;
    size: string | null;
    workType: WorkType;
    quantity: number;
    hours: number;
    hourlyRate: number;
    cost: number;
    /** Assistants on this work: their own hours and cost */
    helpers: {
      employeeId: string;
      empCode: string;
      name: string;
      hours: number;
      hourlyRate: number;
      cost: number;
    }[];
  }[];
  totalQty: number;
  totalHours: number;
  totalCost: number;
  note: string | null;
  createdByName: string;
}
export interface Person {
  id: string;
  name: string;
  empCode: string;
  hourlyRate: number;
}

/** Whole rupees: ₹556 */
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const num = (n: number, d = 2) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: d });
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;
export const DEPT_TONE: Record<
  Department,
  "blue" | "green" | "gray" | "amber"
> = { welding: "amber", colour: "blue", fitting: "green", spares: "gray" };
const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const CARD_TONE = {
  brand: { chip: "bg-brand-soft text-brand", bar: "from-brand/70 to-brand/0" },
  accent: {
    chip: "bg-accent-soft text-accent",
    bar: "from-accent/80 to-accent/0",
  },
  sky: {
    chip: "bg-sky-500/10 text-sky-500",
    bar: "from-sky-500/70 to-sky-500/0",
  },
  ink: {
    chip: "bg-surface-2 text-ink-soft",
    bar: "from-ink-faint/50 to-ink-faint/0",
  },
} as const;

function StatTile({
  icon: Icon,
  tone,
  label,
  value,
  unit,
  hint,
  featured,
}: {
  icon: typeof Clock;
  tone: keyof typeof CARD_TONE;
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  featured?: boolean;
}) {
  const t = CARD_TONE[tone];
  return (
    <div
      className={`relative overflow-hidden rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-lg ${featured ? "border-accent/40 bg-gradient-to-br from-accent-soft/60 to-surface" : "border-line bg-surface"}`}
    >
      <span
        className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${t.bar}`}
      />
      <div className="flex items-center gap-2">
        <span
          className={`grid size-8 shrink-0 place-items-center rounded-lg ${t.chip}`}
        >
          <Icon className="size-4" />
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          {label}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-1 tabular-nums">
        <span className="text-2xl font-extrabold leading-tight tracking-tight text-ink xl:text-[1.4rem]">
          {value}
        </span>
        {unit && (
          <span className="text-sm font-semibold text-ink-soft">{unit}</span>
        )}
      </div>
      {hint && <div className="mt-1 text-xs text-ink-soft">{hint}</div>}
    </div>
  );
}

type WRow = WorkEntry["rows"][number];
/** The row's whole cost and hours: the worker's plus every assistant's. */
const rowTotal = (r: WRow) => r.cost + r.helpers.reduce((s, h) => s + h.cost, 0);
const rowHours = (r: WRow) => r.hours + r.helpers.reduce((s, h) => s + h.hours, 0);
/** "₹41.67/pc" */
const pcText = (cost: number, qty: number) => {
  const p = perPiece(cost, qty);
  return p === null ? "" : `₹${p.toLocaleString("en-IN", { maximumFractionDigits: 2 })}/pc`;
};
/** One line under a row for each assistant. */
const HelperLines = ({ r }: { r: WRow }) =>
  r.helpers.length ? (
    <span className="mt-0.5 block text-[11px] text-ink-faint">
      {r.helpers.map((h) => (
        <span key={h.employeeId} className="mr-2 inline-block">
          + <span className="font-semibold text-ink-soft">{h.name}</span> (assistant) {hoursLabel(h.hours)} · ₹{h.cost.toLocaleString("en-IN")}
        </span>
      ))}
    </span>
  ) : null;

const rowLabel = (r: WorkEntry["rows"][number]) =>
  `${r.operation}${r.spareItem ? ` ${r.spareItem}` : ""}${r.chakkiPart ? ` · ${r.chakkiPart}` : ""}${r.size ? ` · ${r.size} ${r.category}` : ""}`;
/** Small "Theka" tag on Theka rows (Normal shows nothing). */
const ThekaTag = ({ r }: { r: WorkEntry["rows"][number] }) =>
  r.workType === "theka" ? (
    <span className="ml-1 rounded bg-accent-soft px-1 py-px text-[10px] font-bold uppercase text-accent">
      Theka
    </span>
  ) : null;

/**
 * Work Management (Sukhsa): the work done each day per department. Cards for the month (filtered by
 * department and employee), then one line per entry with every employee's work.
 */
export function WorkLogPanel({
  month,
  basePath,
  entries,
  google,
}: {
  month: string;
  basePath: string;
  entries: WorkEntry[];
  google: {
    connected: boolean;
    link: { url: string; syncedAt: string } | null;
  };
}) {
  const [dept, setDept] = useState<"" | Department>("");
  const [q, setQ] = useState("");
  const words = loose(q).split(" ").filter(Boolean);
  const matchRow = (r: WorkEntry["rows"][number]) =>
    !words.length ||
    words.every((w) =>
      loose(
        `${r.name} ${r.empCode} ${r.helpers.map((h) => `${h.name} ${h.empCode}`).join(" ")} ${r.operation} ${r.spareItem ?? ""} ${r.chakkiPart ?? ""} ${r.size ?? ""}${r.category ?? ""} ${r.size ?? ""} ${r.category ?? ""} ${r.workType}`,
      ).includes(w),
    );

  // Entries of the filter, with only the rows that match the search
  const shown = entries
    .filter((e) => !dept || e.department === dept)
    .map((e) => ({ ...e, rows: e.rows.filter(matchRow) }))
    .filter((e) => e.rows.length > 0);
  const allRows = shown.flatMap((e) => e.rows);
  const totalQty = r2(allRows.reduce((s, r) => s + r.quantity, 0));
  const totalHours = r2(allRows.reduce((s, r) => s + rowHours(r), 0));
  const totalCost = allRows.reduce((s, r) => s + rowTotal(r), 0);
  const people = new Set(allRows.flatMap((r) => [r.employeeId, ...r.helpers.map((h) => h.employeeId)])).size;
  const avgPiece = perPiece(totalCost, totalQty);
  const countOf = (d: Department) =>
    entries.filter((e) => e.department === d).length;
  const sumRows = (rows: WorkEntry["rows"]) => ({
    qty: r2(rows.reduce((s, r) => s + r.quantity, 0)),
    hours: r2(rows.reduce((s, r) => s + rowHours(r), 0)),
    cost: rows.reduce((s, r) => s + rowTotal(r), 0),
  });

  return (
    <div className="animate-rise space-y-6">
      <div className="mb-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            Daily Production
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            Daily work in Welding, Colour, Fitting and Spares: who did what, how
            many and how many hours.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={basePath} />
          <ImportButton month={month} />
          <Link
            href={`${basePath}/new?month=${month}`}
            className={`${btn.primary} whitespace-nowrap`}
          >
            <Plus className="size-4" /> Add Work
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        <StatTile
          icon={Package}
          tone="sky"
          label="Quantity done"
          value={num(totalQty)}
          hint={`${monthLabel(month)}${month === currentMonthIST() ? " till date" : ""}`}
        />
        <StatTile
          icon={Clock}
          tone="brand"
          label="Hours worked"
          value={hoursLabel(totalHours)}
          unit="h"
          hint={people ? `${hoursLabel(totalHours / people)} per employee` : "—"}
        />
        <StatTile
          icon={Users}
          tone="ink"
          label="Employees worked"
          value={String(people)}
          hint={people === 1 ? "employee" : "employees"}
        />
        <StatTile
          icon={IndianRupee}
          tone="accent"
          label="Labour cost"
          value={rupees(totalCost)}
          hint={`${shown.length} entr${shown.length === 1 ? "y" : "ies"} · ${dept ? DEPT_LABEL[dept] : "all departments"}`}
        />
        <StatTile
          icon={Calculator}
          tone="accent"
          label="Average cost per piece"
          value={avgPiece === null ? "—" : `₹${num(avgPiece)}`}
          unit={avgPiece === null ? undefined : "/pc"}
          hint={`${monthLabel(month)}${month === currentMonthIST() ? " till date" : ""} · labour cost ÷ quantity`}
          featured
        />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Department"
          >
            <button
              type="button"
              onClick={() => setDept("")}
              className={chip(!dept)}
            >
              All ({entries.length})
            </button>
            {DEPARTMENTS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDept(dept === d ? "" : d)}
                className={chip(dept === d)}
              >
                {DEPT_LABEL[d]} ({countOf(d)})
              </button>
            ))}
          </div>
          <span className="relative block w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search employee, operation, size"
              className={`${field.input} pl-9 pr-9`}
              aria-label="Search work"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-faint hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </span>
          {/* Sheets only once the month has work: an empty sheet is of no use */}
          {entries.length > 0 && (
            <div className="ml-auto flex flex-wrap gap-2">
              <a
                href={`/api/v1/work-log/export?month=${month}&format=xlsx`}
                className={btn.secondary}
                title="Every work of the month, plus one line per employee"
              >
                <FileSpreadsheet className="size-4" /> Excel
              </a>
              <a
                href={`/api/v1/work-log/export?month=${month}&format=csv`}
                className={btn.secondary}
              >
                <Download className="size-4" /> CSV
              </a>
              <EmployeeSheet month={month} entries={entries} />
              <WorkLogSheetButtons
                key={month}
                month={month}
                link={google.link}
                connected={google.connected}
              />
            </div>
          )}
        </div>

        {shown.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title={`No work in ${monthLabel(month)}${dept || q ? " for this filter" : ""}`}
          >
            {entries.length
              ? "Try another department or clear the search."
              : "Use “Add Work” (or Import an Excel sheet) to record the work done. Then Excel, CSV and the Google Sheet appear here."}
          </EmptyState>
        ) : (
          <>
            {/* Phone: one card per entry */}
            <ul className="divide-y divide-line md:hidden">
              {shown.map((e) => {
                const s = sumRows(e.rows);
                return (
                  <li key={e.id} className="space-y-2 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm">
                        <b className="text-ink">{dayLabel(e.date)}</b>{" "}
                        <Badge tone={DEPT_TONE[e.department]}>
                          {DEPT_LABEL[e.department]}
                        </Badge>
                      </div>
                      <div className="text-right text-xs tabular-nums text-ink-soft">
                        Qty {num(s.qty)} · {hoursLabel(s.hours)} ·{" "}
                        <b className="text-ink">{rupees(s.cost)}</b>
                        {pcText(s.cost, s.qty) && <span className="block text-brand">{pcText(s.cost, s.qty)}</span>}
                      </div>
                    </div>
                    <ul className="space-y-1 text-xs">
                      {e.rows.map((r, i) => (
                        <li key={i} className="flex justify-between gap-2">
                          <span className="min-w-0">
                            <b className="text-ink">{r.name}</b>{" "}
                            <span className="text-ink-soft">
                              · {rowLabel(r)}
                            </span>
                            <ThekaTag r={r} />
                            <HelperLines r={r} />
                          </span>
                          <span className="shrink-0 text-right tabular-nums text-ink-soft">
                            Qty {num(r.quantity)} · {hoursLabel(rowHours(r))} ·{" "}
                            {rupees(rowTotal(r))}
                            {pcText(rowTotal(r), r.quantity) && <span className="block font-semibold text-brand">{pcText(rowTotal(r), r.quantity)}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {e.note && (
                      <div className="text-xs text-ink-faint">{e.note}</div>
                    )}
                    <div className="flex justify-end gap-1">
                      <Link
                        href={`${basePath}/${e.id}`}
                        className={btn.ghost}
                        aria-label="Edit"
                      >
                        <Pencil className="size-3.5" /> Edit
                      </Link>
                      <DeleteEntry e={e} />
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Tablet / desktop */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={`${table.table} min-w-[960px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Date</th>
                    <th className={table.th}>Department</th>
                    <th className={table.th}>Employee</th>
                    <th className={table.th}>Work</th>
                    <th className={table.thNum}>Quantity</th>
                    <th className={table.thNum}>Hours</th>
                    <th
                      className={table.thNum}
                      title="Hours × hourly rate, rounded off to whole rupees"
                    >
                      Cost
                    </th>
                    <th className={table.thNum} title="Cost ÷ quantity">
                      Per piece
                    </th>
                    <th className={table.th} />
                  </tr>
                </thead>
                {/* One body per entry: a line per work, then the entry's total when it has more than one */}
                {shown.map((e) => {
                  const s = sumRows(e.rows);
                  const many = e.rows.length > 1;
                  const lines = e.rows.length + (many ? 1 : 0);
                  const pc = (cost: number, qty: number) => {
                    const v = perPiece(cost, qty);
                    return v === null ? "—" : `₹${num(v)}`;
                  };
                  const cell = "whitespace-nowrap px-4 py-2.5";
                  const n = `${cell} text-right tabular-nums`;
                  return (
                    <tbody
                      key={e.id}
                      className="border-b border-line align-top transition hover:bg-surface-2/40"
                    >
                      {e.rows.map((r, i) => (
                        <tr key={i}>
                          {i === 0 && (
                            <>
                              <td
                                rowSpan={lines}
                                className={`${cell} font-medium text-ink`}
                              >
                                {dayLabel(e.date)}
                              </td>
                              <td rowSpan={lines} className={cell}>
                                <Badge tone={DEPT_TONE[e.department]}>
                                  {DEPT_LABEL[e.department]}
                                </Badge>
                              </td>
                            </>
                          )}
                          <td className={cell}>
                            <span className="font-semibold text-ink">
                              {r.name}
                            </span>
                            {r.helpers.map((h) => (
                              <span
                                key={h.employeeId}
                                className="mt-0.5 block text-xs text-ink-faint"
                                title="Assistant: hours and cost are included in this line"
                              >
                                + {h.name} · {hoursLabel(h.hours)} · {rupees(h.cost)}
                              </span>
                            ))}
                          </td>
                          <td className="min-w-[200px] px-4 py-2.5 text-ink-soft">
                            {rowLabel(r)}
                            <ThekaTag r={r} />
                            {e.note && i === e.rows.length - 1 && (
                              <span className="mt-0.5 block text-xs text-ink-faint">
                                Note: {e.note}
                              </span>
                            )}
                          </td>
                          <td className={`${n} text-ink`}>{num(r.quantity)}</td>
                          <td className={`${n} text-ink`}>
                            {hoursLabel(rowHours(r))}
                          </td>
                          <td className={`${n} font-semibold text-ink`}>
                            {rupees(rowTotal(r))}
                          </td>
                          <td className={`${n} font-semibold text-brand`}>
                            {pc(rowTotal(r), r.quantity)}
                          </td>
                          {i === 0 && (
                            <td
                              rowSpan={lines}
                              className={`${cell} text-right`}
                            >
                              <span className="inline-flex items-center gap-1">
                                <Link
                                  href={`${basePath}/${e.id}`}
                                  className={btn.ghost}
                                  aria-label="Edit"
                                >
                                  <Pencil className="size-3.5" /> Edit
                                </Link>
                                <DeleteEntry e={e} />
                              </span>
                            </td>
                          )}
                        </tr>
                      ))}
                      {many && (
                        <tr className="bg-surface-2/50 font-bold text-ink">
                          <td
                            colSpan={2}
                            className={`${cell} text-xs font-semibold uppercase tracking-wider text-ink-faint`}
                          >
                            Total
                          </td>
                          <td className={n}>{num(s.qty)}</td>
                          <td className={n}>{hoursLabel(s.hours)}</td>
                          <td className={n}>{rupees(s.cost)}</td>
                          <td className={`${n} text-brand`}>
                            {pc(s.cost, s.qty)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  );
                })}
                <tfoot>
                  <tr className="bg-brand-soft/60">
                    <td className={table.tdStrong} colSpan={4}>
                      TOTAL · {shown.length} entr
                      {shown.length === 1 ? "y" : "ies"} · {people} employee
                      {people === 1 ? "" : "s"}
                    </td>
                    <td className={table.num}>
                      <b>{num(totalQty)}</b>
                    </td>
                    <td className={table.num}>
                      <b>{hoursLabel(totalHours)}</b>
                    </td>
                    <td className={table.num}>
                      <b>{rupees(totalCost)}</b>
                    </td>
                    <td className={table.num}>
                      <b>{avgPiece === null ? "—" : `₹${num(avgPiece)}`}</b>
                    </td>
                    <td className={table.td} />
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

/** One employee's day-by-day Daily Production for the month (Excel or CSV), like their attendance sheet. */
function EmployeeSheet({ month, entries }: { month: string; entries: WorkEntry[] }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  // Everyone who worked this month, as worker or assistant
  const people = [...new Map(entries.flatMap((e) => e.rows.flatMap((r) => [r, ...r.helpers])).map((p) => [p.employeeId, p])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const url = (format: string) => `/api/v1/work-log/export?month=${month}&employeeId=${encodeURIComponent(id)}&format=${format}`;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.secondary} title="One employee's work, day by day">
        <Users className="size-4" /> Employee sheet
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Employee sheet" subtitle={`One employee's Daily Production for ${monthLabel(month)}: every day, the work done, quantity, hours and cost.`}>
        <div className="space-y-4">
          <label className="block">
            <span className={field.label}>Employee</span>
            <select value={id} onChange={(e) => setId(e.target.value)} className={field.input} data-autofocus>
              <option value="">Choose…</option>
              {people.map((p) => (
                <option key={p.employeeId} value={p.employeeId}>
                  {p.name} ({p.empCode})
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
              Close
            </button>
            <a href={id ? url("csv") : undefined} aria-disabled={!id} className={`${btn.secondary} ${id ? "" : "pointer-events-none opacity-50"}`}>
              <Download className="size-4" /> CSV
            </a>
            <a href={id ? url("xlsx") : undefined} aria-disabled={!id} className={`${btn.primary} ${id ? "" : "pointer-events-none opacity-50"}`}>
              <FileSpreadsheet className="size-4" /> Excel
            </a>
          </div>
        </div>
      </Modal>
    </>
  );
}

function DeleteEntry({ e }: { e: WorkEntry }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({
      title: "Delete this work entry?",
      message: `${dayLabel(e.date)} · ${DEPT_LABEL[e.department]} · ${e.rows.length} row${e.rows.length === 1 ? "" : "s"} of work. It stays in the Activity log.`,
      tone: "danger",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/work-log/${e.id}`, { method: "DELETE" });
        toast("Work entry deleted");
        router.refresh();
      } catch (err) {
        toast((err as Error).message, "error");
      }
    });
  };
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => void remove()}
      className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10"
      aria-label="Delete"
    >
      <Trash2 className="size-3.5" />
    </button>
  );
}

// ---------- import ----------

interface Preview {
  file: string;
  sheet: string;
  rows: {
    row: number;
    date: string;
    department: string;
    work: string[];
    status: "new" | "saved" | "problem";
    message?: string;
  }[];
  counts: { new: number; saved: number; problem: number };
}

function ImportButton({ month }: { month: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setDone(null);
    setError(null);
    if (ref.current) ref.current.value = "";
  };
  const send = (mode: "preview" | "apply") =>
    start(async () => {
      if (!file) return;
      setError(null);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await fetch("/api/v1/work-log/import", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? `Failed (${res.status})`);
      if (mode === "preview") return setPreview(data);
      const r = data as {
        created: number;
        alreadySaved: number;
        skipped: number;
        failed: { row: number; message: string }[];
      };
      setDone(
        `Saved ${r.created} entr${r.created === 1 ? "y" : "ies"}${r.alreadySaved ? ` · ${r.alreadySaved} already saved` : ""}${r.skipped ? ` · ${r.skipped} with problems skipped` : ""}${r.failed.length ? ` · ${r.failed.length} failed: ${r.failed.map((x) => `row ${x.row} ${x.message}`).join("; ")}` : ""}.`,
      );
      setPreview(null);
      router.refresh();
    });

  const tone = { new: "green", saved: "gray", problem: "red" } as const;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className={btn.secondary}
      >
        <Upload className="size-4" /> Import
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Import work from Excel"
        subtitle="Only adds new entries. Nothing is changed or deleted."
      >
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
            <li>
              Fill the{" "}
              <a
                href={`/api/v1/work-log/export?template=1&month=${month}`}
                className="font-semibold text-brand underline"
              >
                template
              </a>
              , or edit an <b>Excel export</b>. One row per work: <b>Entry</b>,{" "}
              <b>Date</b>, <b>Department</b>, <b>Employee name</b>,{" "}
              <b>Work type</b> (Normal / Theka), <b>Operation</b>, <b>Option</b>{" "}
              (Spares), <b>Chakki part</b> (Colour, Fitting), <b>Category</b>,{" "}
              <b>Size</b>, <b>Quantity</b>, <b>Hours</b>.
            </li>
            <li>
              Rows with the same <b>Entry</b> number are one entry. Entries
              already saved are skipped, so uploading an export again adds
              nothing.
            </li>
          </ol>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1">
              <span className={field.label}>Excel (.xlsx) or CSV file</span>
              <input
                ref={ref}
                type="file"
                accept=".xlsx,.csv"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                  setDone(null);
                  setError(null);
                }}
                className={`${field.input} file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-ink`}
              />
            </label>
            <button
              type="button"
              disabled={!file || pending}
              onClick={() => send("preview")}
              className={btn.secondary}
            >
              <FileSpreadsheet className="size-4" />{" "}
              {pending && !preview ? "Reading…" : "Preview"}
            </button>
          </div>
          <FormError message={error} />
          {done && (
            <div className="flex items-start gap-2 rounded-xl bg-brand-soft/60 px-3 py-2.5 text-sm text-ink">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" />{" "}
              {done}
            </div>
          )}
          {preview && (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge tone="green">{preview.counts.new} new</Badge>
                {preview.counts.saved > 0 && (
                  <Badge>{preview.counts.saved} already saved</Badge>
                )}
                {preview.counts.problem > 0 && (
                  <Badge tone="red">
                    {preview.counts.problem} with problems (skipped)
                  </Badge>
                )}
                <span className="text-ink-faint">
                  · {preview.file} · {preview.sheet}
                </span>
              </div>
              <div className="max-h-72 overflow-auto rounded-xl border border-line">
                <table className={table.table}>
                  <thead>
                    <tr>
                      <th className={table.th}>Row</th>
                      <th className={table.th}>Date</th>
                      <th className={table.th}>Department</th>
                      <th className={table.th}>Work</th>
                      <th className={table.th}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.row} className={table.row}>
                        <td className={table.td}>{r.row}</td>
                        <td className={`${table.td} whitespace-nowrap`}>
                          {r.date ? dayLabel(r.date) : "—"}
                        </td>
                        <td className={table.td}>{r.department || "—"}</td>
                        <td className={`${table.td} text-xs`}>
                          {r.work.join("; ")}
                        </td>
                        <td className={table.td}>
                          <Badge tone={tone[r.status]}>
                            {r.status === "new"
                              ? "New"
                              : r.status === "saved"
                                ? "Already saved"
                                : "Problem"}
                          </Badge>
                          {r.status === "problem" && r.message && (
                            <div className="mt-1 text-xs text-red-600">
                              {r.message}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={btn.secondary}
            >
              Close
            </button>
            {preview && (
              <button
                type="button"
                disabled={pending || !preview.counts.new}
                onClick={() => send("apply")}
                className={btn.primary}
              >
                {pending
                  ? "Saving…"
                  : `Save ${preview.counts.new} new entr${preview.counts.new === 1 ? "y" : "ies"}`}
              </button>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
