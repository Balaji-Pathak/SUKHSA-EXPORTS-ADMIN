"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Calculator,
  Gauge,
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
  PageButtons,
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
  applyWorkOptions,
  type WorkOption,
} from "@/lib/work-log";
import { EFF_BAR, EFF_STROKE, EFF_TEXT, effBand, efficiency, employeeEfficiency, fmtSeconds, rowEfficiency, sumShares, workShares, type CycleRule, type EffReason } from "@/lib/cycle-times";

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
/** Entries (or employee-days) per page in the Daily Production table */
const PER = 15;
const num = (n: number, d = 2) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: d });
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;
const BASE_DEPT_TONE: Record<string, "blue" | "green" | "gray" | "amber"> = { welding: "amber", colour: "blue", fitting: "green", spares: "gray" };
/** Badge colour of a department (added departments are gray). */
export const DEPT_TONE = new Proxy(BASE_DEPT_TONE, { get: (t, k: string) => t[k] ?? "gray" }) as Record<Department, "blue" | "green" | "gray" | "amber">;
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
  `${r.operation}${r.spareItem ? ` ${r.spareItem}` : ""}${r.chakkiPart ? ` · ${r.chakkiPart}` : ""}${r.size ? ` · ${r.size} ${r.category ?? "ton"}` : ""}`;
/** "86%" in its band's colour, with what it means on hover; otherwise why there is none ("Add tons", "Other work"…). */
const EffText = ({ pct, std, hours, why }: { pct: number | null; std?: number | null; hours?: number; why?: EffReason | null }) =>
  pct === null ? (
    why && why.label !== "—" ? (
      <span className={`whitespace-nowrap text-[11px] ${why.label === "Add tons" ? "font-semibold text-amber-600 dark:text-amber-400" : "text-ink-faint"}`} title={why.hint}>
        {why.label}
      </span>
    ) : (
      <span className="text-ink-faint">—</span>
    )
  ) : (
    <span className={`font-semibold ${EFF_TEXT[effBand(pct).tone]}`} title={`${effBand(pct).label}: ${effBand(pct).advice}${std ? ` (standard ${fmtSeconds(std)} in ${hoursLabel(hours ?? 0)})` : ""}`}>
      {pct}%
    </span>
  );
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
  cycles,
  workOptions,
}: {
  month: string;
  basePath: string;
  entries: WorkEntry[];
  cycles: CycleRule[];
  /** Departments, operations and parts added in Production Setup */
  workOptions?: WorkOption[];
  google: {
    connected: boolean;
    link: { url: string; syncedAt: string } | null;
  };
}) {
  applyWorkOptions(workOptions);
  const [dept, setDept] = useState<"" | Department>("");
  const [q, setQ] = useState("");
  /** The table: one line per work, or one line per employee per day (with their efficiency) */
  const [view, setView] = useState<"work" | "people">("work");
  /** The work table shows PER entries a page; a new filter or search starts at page 1 */
  const [page, setPage] = useState(1);
  // A new department or search starts again at page 1
  const [lastFilter, setLastFilter] = useState(`${dept}|${q}`);
  if (lastFilter !== `${dept}|${q}`) {
    setLastFilter(`${dept}|${q}`);
    setPage(1);
  }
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
  const pages = Math.max(1, Math.ceil(shown.length / PER));
  const pg = Math.min(page, pages);
  const pageEntries = shown.slice((pg - 1) * PER, pg * PER);
  const allRows = shown.flatMap((e) => e.rows);
  const totalQty = r2(allRows.reduce((s, r) => s + r.quantity, 0));
  const totalHours = r2(allRows.reduce((s, r) => s + rowHours(r), 0));
  const totalCost = allRows.reduce((s, r) => s + rowTotal(r), 0);
  const people = new Set(allRows.flatMap((r) => [r.employeeId, ...r.helpers.map((h) => h.employeeId)])).size;
  const avgPiece = perPiece(totalCost, totalQty);
  const effOf = (d: Department, r: WRow) => rowEfficiency(cycles, d, r);
  const team = employeeEfficiency(cycles, shown);
  const teamPct = efficiency(team.reduce((s, p) => s + p.std, 0) || null, team.reduce((s, p) => s + p.hours, 0));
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

      <EfficiencyCard team={team} teamPct={teamPct} month={month} filtered={!!dept || !!q} />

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
          <div className="inline-flex rounded-xl border border-line bg-surface-2 p-1" role="radiogroup" aria-label="Table view">
            {(
              [
                ["work", "Work"],
                ["people", "Employee by day"],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => (setView(v), setPage(1))} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${view === v ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:text-ink"}`}>
                {l}
              </button>
            ))}
          </div>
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
        ) : view === "people" ? (
          <EmployeeDayTable key={`${dept}|${q}`} entries={shown} cycles={cycles} month={month} />
        ) : (
          <>
            {/* Phone: one card per entry */}
            <ul className="divide-y divide-line md:hidden">
              {pageEntries.map((e) => {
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
                            {(effOf(e.department, r).pct !== null || effOf(e.department, r).why?.label === "Add tons") && (
                              <span className="block">
                                Efficiency <EffText {...effOf(e.department, r)} />
                              </span>
                            )}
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
                    <th className={table.thNum} title="Standard time (cycle time × quantity) ÷ hours worked by the worker and assistants">
                      Efficiency
                    </th>
                    <th className={table.th} />
                  </tr>
                </thead>
                {/* One body per entry: a line per work, then the entry's total when it has more than one */}
                {pageEntries.map((e) => {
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
                          <td className={n}>
                            <EffText {...effOf(e.department, r)} />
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
                          <td className={n}>
                            {(() => {
                              const fs = e.rows.map((r) => effOf(e.department, r)).filter((f) => f.std);
                              return <EffText pct={efficiency(fs.reduce((t, f) => t + f.std!, 0) || null, fs.reduce((t, f) => t + f.hours, 0))} />;
                            })()}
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
                      {pages > 1 && <span className="ml-1 text-xs font-normal text-ink-soft">(all pages)</span>}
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
                    <td className={table.num}>
                      <EffText pct={teamPct} />
                    </td>
                    <td className={table.td} />
                  </tr>
                </tfoot>
              </table>
            </div>
            <PageButtons page={pg} pages={pages} total={shown.length} per={PER} onPage={(p) => (setPage(p), window.scrollTo({ top: 0, behavior: "smooth" }))} />
          </>
        )}
      </Card>
    </div>
  );
}

/** One employee's day-by-day Daily Production for the month (Excel or CSV), like their attendance sheet. */
/**
 * One line per employee per day: everything they did that day (as worker or assistant, in any department), their
 * hours, the standard time of the work that has a cycle time, and their efficiency that day.
 */
function EmployeeDayTable({ entries, cycles, month }: { entries: WorkEntry[]; cycles: CycleRule[]; month: string }) {
  const shares = workShares(cycles, entries);
  const groups = new Map<string, typeof shares>();
  for (const s of shares) groups.set(`${s.date}|${s.employeeId}`, [...(groups.get(`${s.date}|${s.employeeId}`) ?? []), s]);
  const lines = [...groups.values()]
    .map((list) => ({ first: list[0]!, list, sum: sumShares(list) }))
    .sort((a, b) => b.first.date.localeCompare(a.first.date) || a.first.name.localeCompare(b.first.name));
  const all = sumShares(shares);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(lines.length / PER));
  const pg = Math.min(page, pages);
  const work = (s: (typeof shares)[number]) =>
    `${s.role === "Assistant" ? `Assisted ${s.of}: ` : ""}${s.operation}${s.spareItem ? ` ${s.spareItem}` : ""}${s.chakkiPart ? ` · ${s.chakkiPart}` : ""}${s.quantity ? ` × ${num(s.quantity)}` : ""}`;
  return (
    <div className={table.wrap}>
      <table className={`${table.table} min-w-[860px]`}>
        <thead>
          <tr>
            <th className={table.th}>Date</th>
            <th className={table.th}>Employee</th>
            <th className={table.th}>Work done</th>
            <th className={table.thNum}>Hours</th>
            <th className={table.thNum} title="Cycle time × quantity, for the work that has a cycle time">Standard time</th>
            <th className={`${table.th} w-56`} title="Standard time ÷ the hours of that work">Efficiency</th>
          </tr>
        </thead>
        <tbody>
          {lines.slice((pg - 1) * PER, pg * PER).map(({ first, list, sum }) => {
            const b = sum.pct === null ? null : effBand(sum.pct);
            const unmeasured = Math.round((sum.hours - sum.measuredHours) * 100) / 100;
            return (
              <tr key={`${first.date}|${first.employeeId}`} className="border-b border-line align-top hover:bg-surface-2/40">
                <td className="whitespace-nowrap px-4 py-2.5 font-medium text-ink">{dayLabel(first.date)}</td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  <Link href={`/admin/employees/${first.employeeId}/efficiency?month=${month}&date=${first.date}`} className="font-semibold text-ink hover:text-brand" title="See this employee's efficiency">
                    {first.name}
                  </Link>
                  <span className="block text-xs text-ink-faint">{first.empCode}</span>
                </td>
                <td className="px-4 py-2.5 text-xs text-ink-soft">
                  {list.map((s, i) => (
                    <span key={i} className="block">
                      <Badge tone={DEPT_TONE[s.department]}>{DEPT_LABEL[s.department]}</Badge> {work(s)} · {hoursLabel(s.hours)}
                      {s.pct !== null ? <span className={`ml-1 font-semibold ${EFF_TEXT[effBand(s.pct).tone]}`}>{s.pct}%</span> : <span className="ml-1 text-ink-faint" title={s.why?.hint}>· {(s.why?.label ?? "not measured").toLowerCase()}</span>}
                    </span>
                  ))}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-ink">
                  {hoursLabel(sum.hours)}
                  {unmeasured > 0 && sum.measuredHours > 0 && <span className="block text-[11px] text-ink-faint">{hoursLabel(unmeasured)} not measured</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-ink-soft">{sum.std ? fmtSeconds(sum.std) : "—"}</td>
                <td className="px-4 py-2.5">
                  {b && sum.pct !== null ? (
                    <>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <b className={EFF_TEXT[b.tone]}>{sum.pct}%</b>
                        <span className="text-xs text-ink-faint">{b.label}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                        <div className={`h-full rounded-full ${EFF_BAR[b.tone]}`} style={{ width: `${Math.min(sum.pct, 100)}%` }} />
                      </div>
                    </>
                  ) : (
                    <span className="text-xs text-ink-faint">No cycle time for this work</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="bg-brand-soft/60">
            <td className={table.tdStrong} colSpan={3}>
              TOTAL · {lines.length} employee-day{lines.length === 1 ? "" : "s"}
              {pages > 1 && <span className="ml-1 text-xs font-normal text-ink-soft">(all pages)</span>}
            </td>
            <td className={table.num}>
              <b>{hoursLabel(all.hours)}</b>
            </td>
            <td className={table.num}>
              <b>{all.std ? fmtSeconds(all.std) : "—"}</b>
            </td>
            <td className={table.td}>
              <EffText pct={all.pct} />
            </td>
          </tr>
        </tfoot>
      </table>
      <PageButtons page={pg} pages={pages} total={lines.length} per={PER} what="employee-days" onPage={setPage} />
    </div>
  );
}

/**
 * Efficiency of the month: a ring for everyone together, then a bar per employee with what it means
 * (Excellent / Good / Average / Needs more work). Only work that has a cycle time counts.
 */
function EfficiencyCard({ team, teamPct, month, filtered }: { team: ReturnType<typeof employeeEfficiency>; teamPct: number | null; month: string; filtered: boolean }) {
  const [all, setAll] = useState(false);
  /** The whole card can be folded to its header line */
  const [open, setOpen] = useState(true);
  if (!team.length || teamPct === null) return null;
  const band = effBand(teamPct);
  const ring = Math.min(teamPct, 100);
  const R = 52;
  const C = 2 * Math.PI * R;
  const FIRST = 6;
  const shown = all ? team : team.slice(0, FIRST);
  const count = (t: string) => team.filter((p) => effBand(p.pct).tone === t).length;
  return (
    <Card>
      <div className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 ${open ? "border-b border-line" : ""}`}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 text-sm font-bold text-ink">
          <Gauge className="size-4 text-brand" /> Employee efficiency
          {!open && (
            <span className={`text-sm font-extrabold ${EFF_TEXT[band.tone]}`}>
              {teamPct}% <span className="text-xs font-semibold">· {band.label}</span>
            </span>
          )}
        </button>
        <span className="flex items-center gap-3 text-xs text-ink-faint">
          <span className="hidden sm:inline">
            {monthLabel(month)}
            {filtered ? " · this filter" : ""} · standard time ÷ hours worked ·{" "}
            <Link href="/admin/production-setup" className="font-semibold text-brand hover:underline">
              Production Setup
            </Link>
          </span>
          <button type="button" onClick={() => setOpen(!open)} className="rounded-lg px-2 py-1 font-semibold text-brand hover:bg-surface-2">
            {open ? "Hide ▴" : "Show ▾"}
          </button>
        </span>
      </div>
      {open && (
      <div className="grid gap-5 p-5 md:grid-cols-[180px_1fr]">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <svg viewBox="0 0 120 120" className="size-28" role="img" aria-label={`Team efficiency ${teamPct}%`}>
            <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" className="stroke-surface-2" />
            <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(ring / 100) * C} ${C}`} transform="rotate(-90 60 60)" className={EFF_STROKE[band.tone]} />
            <text x="60" y="58" textAnchor="middle" className="fill-ink text-[22px] font-extrabold">
              {teamPct}%
            </text>
            <text x="60" y="76" textAnchor="middle" className="fill-ink-faint text-[9px]">
              everyone
            </text>
          </svg>
          <b className={`text-sm ${EFF_TEXT[band.tone]}`}>{band.label}</b>
          <p className="text-xs text-ink-soft">{band.advice}</p>
          <div className="flex flex-wrap justify-center gap-1 text-[11px]">
            {(["green", "blue", "amber", "red"] as const).map((t) =>
              count(t) ? (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-ink-soft">
                  <span className={`size-2 rounded-full ${EFF_BAR[t]}`} /> {count(t)} {effBand(t === "green" ? 100 : t === "blue" ? 90 : t === "amber" ? 75 : 0).label}
                </span>
              ) : null,
            )}
          </div>
        </div>
        <div>
        <ul className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
          {shown.map((p) => {
            const b = effBand(p.pct);
            return (
              <li key={p.employeeId}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <Link href={`/admin/employees/${p.employeeId}/efficiency?month=${month}`} className="min-w-0 truncate hover:text-brand" title="See this employee's efficiency">
                    <b className="text-ink">{p.name}</b> <span className="text-xs text-ink-faint">{p.empCode}</span>
                  </Link>
                  <span className="shrink-0 tabular-nums">
                    <b className={EFF_TEXT[b.tone]}>{p.pct}%</b> <span className="text-xs text-ink-faint">· {b.label}</span>
                  </span>
                </div>
                <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-surface-2" title={`${b.advice} · standard ${fmtSeconds(p.std)} in ${hoursLabel(p.hours)} · ${p.rows} work${p.rows === 1 ? "" : "s"}`}>
                  <div className={`h-full rounded-full ${EFF_BAR[b.tone]}`} style={{ width: `${Math.min(p.pct, 100)}%` }} />
                  {/* 100% = the standard time */}
                  <span className="absolute inset-y-0 right-0 w-px bg-ink-faint/40" />
                </div>
                <div className="mt-0.5 text-[11px] text-ink-faint">
                  standard {fmtSeconds(p.std)} in {hoursLabel(p.hours)}
                </div>
              </li>
            );
          })}
        </ul>
        {team.length > FIRST && (
          <button type="button" onClick={() => setAll(!all)} className="mt-3 text-xs font-semibold text-brand hover:underline">
            {all ? "Show less ▴" : `Show all ${team.length} employees ▾`}
          </button>
        )}
        </div>
      </div>
      )}
    </Card>
  );
}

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
