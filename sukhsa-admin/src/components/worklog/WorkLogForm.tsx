"use client";

import Link from "next/link";
import { Fragment, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, CornerDownRight, Plus, UserPlus, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { monthLabel, todayIST } from "@/lib/dates";
import {
  chakkiPartsFor,
  DEPARTMENTS,
  DEPT_LABEL,
  MAX_HELPERS,
  MAX_HOURS_A_DAY,
  OPERATIONS,
  OP_LABEL,
  WORK_CATEGORIES,
  WORK_TYPES,
  WORK_TYPE_LABEL,
  hasChakki,
  noQty,
  noSize,
  parseHours,
  SPARE_TEXT_MAX,
  hoursLabel,
  rowCost,
  r2,
  sizesFor,
  spareOptions,
  hasOption,
  perPiece,
  parseTons,
  tonsWork,
  MAX_TONS,
  type Department,
  type WorkType,
  applyWorkOptions,
  type WorkOption,
} from "@/lib/work-log";
import { EFF_TEXT, effBand, efficiency, fmtSeconds, rowEfficiency, type CycleRule } from "@/lib/cycle-times";
import type { Person, WorkEntry } from "./WorkLogPanel";

/** Whole rupees: ₹556 */
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const num = (n: number, d = 2) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: d });
const personLabel = (p: Person) => `${p.name} (${p.empCode})`;

/** An assistant on a row: who and their hours (the work is the row's). */
type Helper = { key: number; who: string; employeeId: string; hours: string };
/** One row of the sheet: one employee, one kind of work. `who` is the text in the employee box. */
type Row = {
  key: number;
  employeeId: string;
  who: string;
  operation: string;
  spareItem: string;
  chakkiPart: string;
  category: string;
  size: string;
  workType: WorkType;
  qty: string;
  hours: string;
  helpers: Helper[];
};
let rowKey = 0;
const blank = (from?: Partial<Row>): Row => ({
  key: ++rowKey,
  employeeId: "",
  who: "",
  operation: "",
  spareItem: "",
  chakkiPart: "",
  category: WORK_CATEGORIES[0] ?? "",
  size: "",
  workType: "normal",
  qty: "",
  hours: "",
  helpers: [],
  ...from,
});
const helperBlank = (h: Helper) => !h.who.trim() && !h.hours.trim();
/** A row nobody has started filling is left out when saving. */
const isBlank = (r: Row) =>
  !r.who.trim() &&
  !r.operation &&
  !r.spareItem.trim() &&
  !r.chakkiPart &&
  !r.qty.trim() &&
  !r.hours.trim() &&
  r.helpers.every(helperBlank);

const cell = `${field.input} !py-2 !text-sm`;
const deptHint = (d: Department) => DEPT_HINT[d] ?? (hasChakki(d) ? "Operation + Chakki part" : "Operation");
const DEPT_HINT: Record<Department, string> = {
  welding: "Operation",
  colour: "Colour + Chakki part",
  fitting: "Operation + Chakki part",
  spares: "Spare part + option · Loading / Unloading",
};

/**
 * Add or edit a Work Management entry on its own page, like IN / OUT: the date and the department, then a sheet with
 * one row per employee and kind of work. The same employee can be on many rows ("Copy row" repeats a row).
 */
export function WorkLogForm({
  basePath,
  month,
  employees,
  entry,
  cycles,
  workOptions,
}: {
  basePath: string;
  month: string;
  employees: Person[];
  entry?: WorkEntry;
  /** Cycle times, for the efficiency of each row */
  cycles: CycleRule[];
  /** Departments, operations and parts added in Production Setup */
  workOptions?: WorkOption[];
}) {
  applyWorkOptions(workOptions);
  const router = useRouter();
  // Saved entries keep showing employees who were switched off since
  const people = useMemo(() => {
    const m = new Map(employees.map((p) => [p.id, p]));
    for (const w of (entry?.rows ?? []).flatMap((r) => [r, ...r.helpers]))
      if (!m.has(w.employeeId))
        m.set(w.employeeId, {
          id: w.employeeId,
          name: w.name,
          empCode: w.empCode,
          hourlyRate: w.hourlyRate,
        });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, entry]);
  const byLabel = useMemo(
    () => new Map(people.map((p) => [personLabel(p).toLowerCase(), p])),
    [people],
  );
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  // Editing keeps the rate each employee was saved with; anyone new takes today's rate (like the server)
  const savedRate = useMemo(
    () =>
      new Map(
        (entry?.rows ?? [])
          .flatMap((r) => [r, ...r.helpers])
          .map((w) => [w.employeeId, w.hourlyRate]),
      ),
    [entry],
  );
  const rateOf = (id: string) => savedRate.get(id) ?? byId.get(id)?.hourlyRate ?? 0;
  // Chakki parts since taken off the lists stay valid on the entry being edited
  const keepParts = useMemo(() => new Set((entry?.rows ?? []).map((r) => r.chakkiPart).filter((x): x is string => !!x)), [entry]);
  const partsOf = (d: Department, r: Row) => chakkiPartsFor(d, keepParts.has(r.chakkiPart) ? r.chakkiPart : null);
  const hoursOf = (r: Row) => parseHours(r.hours);

  const [date, setDate] = useState(
    entry?.date ??
      (month === todayIST().slice(0, 7) ? todayIST() : `${month}-01`),
  );
  const [dept, setDept] = useState<Department>(entry?.department ?? "welding");
  // One sheet per department: switching department keeps every sheet as filled. Save saves all of them.
  const [sheets, setSheets] = useState<Record<Department, Row[]>>(() => {
    const s = Object.fromEntries(DEPARTMENTS.map((d) => [d, [blank(), blank(), blank()]])) as Record<Department, Row[]>;
    if (entry?.rows.length)
      s[entry.department] = entry.rows.map((r) => {
          const p = byId.get(r.employeeId);
          return blank({
            employeeId: r.employeeId,
            who: p ? personLabel(p) : r.name,
            operation: r.operation,
            spareItem: r.spareItem ?? "",
            chakkiPart: r.chakkiPart ?? "",
            category: r.category ?? WORK_CATEGORIES[0] ?? "",
            size: r.size ?? "",
            workType: r.workType,
            qty: String(r.quantity),
            hours: String(r.hours),
            helpers: r.helpers.map((h) => {
              const hp = byId.get(h.employeeId);
              return { key: ++rowKey, who: hp ? personLabel(hp) : h.name, employeeId: h.employeeId, hours: String(h.hours) };
            }),
          });
        });
    return s;
  });
  const rows = sheets[dept];
  const setRows = (f: (rs: Row[]) => Row[]) =>
    setSheets((s) => ({ ...s, [dept]: f(s[dept]) }));
  const [note, setNote] = useState(entry?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const ops = OPERATIONS[dept];
  const chakki = hasChakki(dept);
  const spares = dept === "spares";

  /** What is wrong with a row of a department (null = fine or not started). */
  const problemIn = (d: Department, r: Row): string | null => {
    const ops = OPERATIONS[d];
    const chakki = hasChakki(d);
    const spares = d === "spares";
    if (isBlank(r)) return null;
    if (!r.employeeId)
      return r.who.trim()
        ? "Pick the employee from the list"
        : "Choose the employee";
    if (!ops.includes(r.operation))
      return `Choose the ${OP_LABEL[d].toLowerCase()}`;
    if (spares && hasOption(r.operation)) {
      const opts = spareOptions(r.operation);
      if (!r.spareItem.trim())
        return opts.length
          ? `Choose the ${r.operation} option`
          : "Type which spare part";
      if (opts.length && !opts.includes(r.spareItem))
        return `Choose the ${r.operation} option`;
    }
    if (chakki && !partsOf(d, r).includes(r.chakkiPart))
      return "Choose the Chakki part";
    if (tonsWork(d, r.operation)) {
      const t = parseTons(r.size);
      if (t !== null && (Number.isNaN(t) || t <= 0 || t > MAX_TONS)) return "Tons must be a number";
    }
    if (!noSize(d, r.operation)) {
      if (!WORK_CATEGORIES.includes(r.category)) return "Choose the category";
      if (!sizesFor(r.category, d).includes(r.size)) return "Choose the size";
    }
    const q = Number(r.qty);
    if (!noQty(d, r.operation) && (!r.qty.trim() || !Number.isFinite(q) || q < 0))
      return "Enter the quantity";
    const h = hoursOf(r);
    if (h === null || h <= 0)
      return r.hours.trim() ? "Minutes must be 0 to 59" : "Enter the hours";
    if (h > MAX_HOURS_A_DAY) return `At most ${MAX_HOURS_A_DAY} hours`;
    if (r.helpers.some((x) => helperProblem(r, x))) return "Check the assistant below";
    return null;
  };
  const problem = (r: Row) => problemIn(dept, r);
  /** What is wrong with an assistant (null = fine, or left empty: then it is left out). */
  const helperProblem = (r: Row, x: Helper): string | null => {
    if (helperBlank(x)) return null;
    if (!x.employeeId) return x.who.trim() ? "Pick the assistant from the list" : "Choose the assistant";
    if (x.employeeId === r.employeeId) return "Can't be their own assistant";
    if (r.helpers.some((y) => y.key !== x.key && y.employeeId === x.employeeId && r.helpers.indexOf(y) < r.helpers.indexOf(x))) return "Added twice";
    const h = parseHours(x.hours);
    if (h === null || h <= 0) return x.hours.trim() ? "Minutes must be 0 to 59" : "Enter the hours";
    if (h > MAX_HOURS_A_DAY) return `At most ${MAX_HOURS_A_DAY} hours`;
    return null;
  };
  const helpersOf = (r: Row) => r.helpers.filter((x) => !helperBlank(x));

  // Every department that has rows filled in (what Save will save)
  const parts = DEPARTMENTS.map((d) => {
    const f = sheets[d].filter((r) => !isBlank(r));
    return { d, ok: f.filter((r) => !problemIn(d, r)), wrong: f.filter((r) => problemIn(d, r)) };
  }).filter((x) => x.ok.length || x.wrong.length);
  const ok = parts.flatMap((x) => x.ok);
  const wrongParts = parts.filter((x) => x.wrong.length);
  const wrongCount = wrongParts.reduce((n, x) => n + x.wrong.length, 0);
  // Hours of each employee over all their rows, in every department
  const hoursBy = new Map<string, number>();
  const addHours = (id: string, h: number) =>
    hoursBy.set(id, r2((hoursBy.get(id) ?? 0) + h));
  for (const r of ok) {
    addHours(r.employeeId, hoursOf(r)!);
    for (const x of helpersOf(r)) addHours(x.employeeId, parseHours(x.hours)!);
  }
  const overworked = [...hoursBy]
    .filter(([, h]) => h > MAX_HOURS_A_DAY)
    .map(([id]) => id);
  const totalQty = r2(ok.reduce((s, r) => s + Number(r.qty), 0));
  const totalHours = r2(
    ok.reduce(
      (s, r) => s + hoursOf(r)! + helpersOf(r).reduce((t, x) => t + parseHours(x.hours)!, 0),
      0,
    ),
  );
  const costOf = (r: Row) => rowCost(hoursOf(r) ?? 0, rateOf(r.employeeId));
  const helperCost = (x: Helper) => rowCost(parseHours(x.hours) ?? 0, rateOf(x.employeeId));
  /** The worker's cost plus every assistant's */
  const rowTotal = (r: Row) => costOf(r) + helpersOf(r).reduce((s, x) => s + (x.employeeId ? helperCost(x) : 0), 0);
  const totalCost = ok.reduce((s, r) => s + rowTotal(r), 0);
  /** Efficiency of a row: standard time (cycle time × quantity or tons) ÷ worker + assistants' hours. */
  const effOf = (d: Department, r: Row) =>
    rowEfficiency(cycles, d, {
      employeeId: r.employeeId,
      operation: r.operation,
      chakkiPart: r.chakkiPart,
      spareItem: r.spareItem,
      quantity: Number(r.qty) || 0,
      size: r.size,
      hours: hoursOf(r) ?? 0,
      helpers: helpersOf(r).map((x) => ({ employeeId: x.employeeId, hours: parseHours(x.hours) ?? 0 })),
    });
  // The whole entry: standard time of the rows that have a cycle time ÷ their hours
  const effAll = parts.flatMap(({ d, ok: list }) => list.map((r) => effOf(d, r))).filter((f) => f.std);
  const entryEff = efficiency(effAll.reduce((s, f) => s + f.std!, 0) || null, effAll.reduce((s, f) => s + f.hours, 0));
  const valid =
    !!date && ok.length > 0 && wrongCount === 0 && overworked.length === 0;

  const setRow = (key: number, patch: Partial<Row>) => {
    setError(null);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const setWho = (key: number, text: string) => {
    const p = byLabel.get(text.trim().toLowerCase());
    setRow(key, { who: text, employeeId: p?.id ?? "" });
  };
  const setCategory = (r: Row, category: string) =>
    setRow(r.key, {
      category,
      size: sizesFor(category, dept).includes(r.size) ? r.size : "",
    });
  const setOperation = (r: Row, operation: string) =>
    setRow(r.key, {
      operation,
      // Size holds the tons for Loading / Unloading: start it empty when switching to or from them
      ...(tonsWork(dept, operation) !== tonsWork(dept, r.operation) ? { size: "" } : {}),
      ...(spares && operation !== r.operation ? { spareItem: "" } : {}),
      ...(spares && noQty("spares", operation) ? { qty: "" } : {}),
    });
  /** Same employee, new work: copies the row without the quantity, hours and assistants. */
  const copyRow = (r: Row) =>
    setRows((rs) => {
      const i = rs.findIndex((x) => x.key === r.key);
      const next = [...rs];
      next.splice(i + 1, 0, { ...r, key: ++rowKey, qty: "", hours: "", helpers: [] });
      return next;
    });
  const addHelper = (r: Row) =>
    setRow(r.key, { helpers: [...r.helpers, { key: ++rowKey, who: "", employeeId: "", hours: "" }] });
  const setHelper = (r: Row, key: number, patch: Partial<Helper>) =>
    setRow(r.key, { helpers: r.helpers.map((x) => (x.key === key ? { ...x, ...patch } : x)) });
  const setHelperWho = (r: Row, key: number, text: string) =>
    setHelper(r, key, { who: text, employeeId: byLabel.get(text.trim().toLowerCase())?.id ?? "" });
  const removeHelper = (r: Row, key: number) =>
    setRow(r.key, { helpers: r.helpers.filter((x) => x.key !== key) });
  const removeRow = (key: number) =>
    setRows((rs) =>
      rs.length > 1 ? rs.filter((r) => r.key !== key) : [blank()],
    );
  const addRow = () =>
    setRows((rs) => [
      ...rs,
      blank({
        category: rs.at(-1)?.category ?? WORK_CATEGORIES[0],
        size: rs.at(-1)?.size ?? "",
      }),
    ]);

  /** Switching department shows that department's sheet; the others stay as filled. (Editing: one department only.) */
  const changeDept = (d: Department) => {
    if (d === dept || entry) return;
    setError(null);
    setDept(d);
  };

  const back = `${basePath}?month=${date.slice(0, 7) || month}`;
  const save = (again: boolean) =>
    start(async () => {
      setError(null);
      try {
        const entries = parts.map(({ d, ok: list }) => ({
          date,
          department: d,
          rows: list.map((r) => ({
            employeeId: r.employeeId,
            operation: r.operation,
            spareItem: d === "spares" ? r.spareItem.trim() : null,
            chakkiPart: hasChakki(d) ? r.chakkiPart : null,
            category: noSize(d, r.operation) ? null : r.category,
            size: tonsWork(d, r.operation) ? r.size.trim() || null : noSize(d, r.operation) ? null : r.size,
            workType: r.workType,
            quantity: noQty(d, r.operation) ? 0 : Number(r.qty),
            hours: hoursOf(r),
            helpers: helpersOf(r).map((x) => ({ employeeId: x.employeeId, hours: parseHours(x.hours) })),
          })),
          note: note.trim() || null,
        }));
        if (entry)
          await api(`/api/v1/work-log/${entry.id}`, { method: "PUT", body: entries[0] });
        else await api("/api/v1/work-log", { method: "POST", body: { entries } });
        toast(
          `${entry ? "Updated" : "Saved"}: ${parts.map((x) => `${DEPT_LABEL[x.d]} ${x.ok.length} row${x.ok.length === 1 ? "" : "s"}`).join(", ")} · qty ${num(totalQty)} · ${hoursLabel(totalHours)} · ${rupees(totalCost)}`,
        );
        if (again) {
          // Next entry: keep the date and department, start fresh sheets
          setSheets(
            Object.fromEntries(DEPARTMENTS.map((d) => [d, [blank(), blank(), blank()]])) as Record<Department, Row[]>,
          );
          setNote("");
          router.refresh();
        } else {
          router.push(back);
          router.refresh();
        }
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <div className="animate-slide-from-right space-y-5 pb-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            href={back}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-brand"
          >
            <ArrowLeft className="size-4" /> Daily Production
          </Link>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {entry ? "Edit work" : "Add Work"}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {entry
              ? "Change the rows of this entry. One employee can have many rows."
              : "Choose the date, then fill each department's rows. Switching department keeps what you filled; Save saves every department at once."}
          </p>
        </div>
      </div>

      {/* 1. Date and department */}
      <section className="grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-[200px_1fr]">
        <label className="block">
          <span className={field.label}>Date</span>
          <input
            type="date"
            value={date}
            max={todayIST()}
            onChange={(e) => setDate(e.target.value)}
            className={field.input}
            required
          />
        </label>
        <div>
          <span className={field.label}>Work department</span>
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            role="radiogroup"
            aria-label="Work department"
          >
            {DEPARTMENTS.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={dept === d}
                disabled={!!entry && d !== dept}
                title={entry && d !== dept ? "To record work in another department, use Add Work" : undefined}
                onClick={() => changeDept(d)}
                className={`rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${dept === d ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface hover:border-brand/40"}`}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-bold">
                  {DEPT_LABEL[d]}
                  {(() => {
                    const x = parts.find((y) => y.d === d);
                    if (!x) return null;
                    const n = x.ok.length + x.wrong.length;
                    return (
                      <span
                        className={`rounded-full px-1.5 text-[11px] font-bold tabular-nums ${x.wrong.length ? "bg-red-500 text-white" : dept === d ? "bg-on-brand/20 text-on-brand" : "bg-brand-soft text-brand"}`}
                        title={x.wrong.length ? `${x.wrong.length} row${x.wrong.length === 1 ? "" : "s"} to fix` : `${n} row${n === 1 ? "" : "s"} filled`}
                      >
                        {n}
                      </span>
                    );
                  })()}
                </span>
                <span
                  className={`block text-[11px] ${dept === d ? "text-on-brand/80" : "text-ink-faint"}`}
                >
                  {deptHint(d)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 2. The sheet */}
      <section className="space-y-2">
        <datalist id="wl-people">
          {people.map((p) => (
            <option key={p.id} value={personLabel(p)} />
          ))}
        </datalist>
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="max-h-[60dvh] overflow-auto">
            <table
              className={`w-full text-left text-sm ${spares || chakki ? "min-w-[1540px]" : "min-w-[1360px]"}`}
            >
              <thead className="sticky top-0 z-10 bg-surface-2">
                <tr className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                  <th className="w-10 px-3 py-2.5">#</th>
                  <th className="min-w-56 px-2 py-2.5">Employee</th>
                  <th className="min-w-40 px-2 py-2.5">{OP_LABEL[dept]}</th>
                  {spares && <th className="min-w-56 px-2 py-2.5">Option</th>}
                  {chakki && (
                    <th className="min-w-32 px-2 py-2.5">Chakki part</th>
                  )}
                  <th className="w-24 px-2 py-2.5">Category</th>
                  <th className={`${dept === "colour" ? "min-w-28" : "w-24"} px-2 py-2.5`}>Size</th>
                  <th className="w-24 px-2 py-2.5 text-right">Quantity</th>
                  <th className="w-36 px-2 py-2.5 text-right">Time (h · m)</th>
                  <th className="w-28 px-2 py-2.5 text-right">Cost</th>
                  <th className="w-28 px-2 py-2.5 text-right" title="Worker + assistants cost ÷ quantity">Per piece</th>
                  <th className="w-32 px-2 py-2.5 text-right" title="Standard time (cycle time × quantity) ÷ hours worked by the worker and assistants">Efficiency</th>
                  <th className="w-28 px-2 py-2.5">Work type</th>
                  <th className="w-20 px-2 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const err = problem(r);
                  const over = overworked.includes(r.employeeId);
                  const opts = spareOptions(r.operation);
                  const sized = !noSize(dept, r.operation);
                  const workCols = 1 + (spares ? 1 : 0) + (chakki ? 1 : 0) + 2 + 1;
                  const each = perPiece(rowTotal(r), Number(r.qty) || 0);
                  const eff = effOf(dept, r);
                  const tons = tonsWork(dept, r.operation);
                  return (
                    <Fragment key={r.key}>
                    <tr
                      className={`border-t border-line align-top ${isBlank(r) ? "" : err || over ? "bg-red-500/5" : "bg-brand-soft/30"}`}
                    >
                      <td className="px-3 py-2.5 text-xs font-semibold text-ink-faint">
                        {i + 1}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          list="wl-people"
                          value={r.who}
                          onChange={(e) => setWho(r.key, e.target.value)}
                          placeholder="Search employee…"
                          aria-label={`Employee of row ${i + 1}`}
                          className={`${cell} ${r.who.trim() && !r.employeeId ? "border-red-500!" : ""}`}
                        />
                        {err && (
                          <span className="mt-1 block text-xs font-semibold text-red-600">
                            {err}
                          </span>
                        )}
                        {!err && over && (
                          <span className="mt-1 block text-xs font-semibold text-red-600">
                            {hoursLabel(hoursBy.get(r.employeeId) ?? 0)} in total: at
                            most {MAX_HOURS_A_DAY}
                          </span>
                        )}
                        {r.helpers.length < MAX_HELPERS && (
                          <button
                            type="button"
                            onClick={() => addHelper(r)}
                            className="mt-1 inline-flex items-center gap-1 rounded-md px-1 text-xs font-semibold text-brand hover:underline"
                          >
                            <UserPlus className="size-3.5" /> Add assistant
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <select
                          value={r.operation}
                          onChange={(e) => setOperation(r, e.target.value)}
                          className={cell}
                          aria-label={`${OP_LABEL[dept]} of row ${i + 1}`}
                        >
                          <option value="">Choose…</option>
                          {ops.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      </td>
                      {spares && (
                        <td className="px-2 py-1.5">
                          {r.operation && !hasOption(r.operation) ? (
                            <span className="block px-2 py-2 text-xs text-ink-faint">No option</span>
                          ) : r.operation && !opts.length ? (
                            <GrowText
                              value={r.spareItem}
                              onChange={(spareItem) => setRow(r.key, { spareItem })}
                              maxLength={SPARE_TEXT_MAX}
                              placeholder="Type the part / work"
                              label={`Spare of row ${i + 1}`}
                            />
                          ) : (
                            <select
                              value={r.spareItem}
                              disabled={!r.operation}
                              onChange={(e) =>
                                setRow(r.key, { spareItem: e.target.value })
                              }
                              className={cell}
                              aria-label={`Option of row ${i + 1}`}
                            >
                              <option value="">
                                {r.operation ? "Choose…" : "Spare part first"}
                              </option>
                              {opts.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                      )}
                      {chakki && (
                        <td className="px-2 py-1.5">
                          <select
                            value={r.chakkiPart}
                            onChange={(e) =>
                              setRow(r.key, { chakkiPart: e.target.value })
                            }
                            className={cell}
                            aria-label={`Chakki part of row ${i + 1}`}
                          >
                            <option value="">Choose…</option>
                            {partsOf(dept, r).map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                      {tons ? (
                        <td colSpan={2} className="px-2 py-1.5">
                          <span className="flex items-center gap-1.5">
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step="any"
                              value={r.size}
                              onChange={(e) => setRow(r.key, { size: e.target.value })}
                              placeholder="Tons"
                              className={`${cell} text-right tabular-nums`}
                              aria-label={`Tons of row ${i + 1}`}
                            />
                            <span className="text-xs text-ink-faint">ton</span>
                          </span>
                          <span className="mt-0.5 block text-[11px] text-ink-faint">All vehicles together</span>
                        </td>
                      ) : !sized ? (
                        <td colSpan={2} className="px-2 py-1.5">
                          <span className="flex h-9 items-center rounded-xl border border-dashed border-line px-3 text-xs text-ink-faint">
                            {noQty(dept, r.operation) ? "Only hours for Other" : `No category or size for ${r.operation}`}
                          </span>
                        </td>
                      ) : (
                        <>
                          <td className="px-2 py-1.5">
                            <select
                              value={r.category}
                              onChange={(e) => setCategory(r, e.target.value)}
                              className={cell}
                              aria-label={`Category of row ${i + 1}`}
                            >
                              {WORK_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              value={r.size}
                              onChange={(e) =>
                                setRow(r.key, { size: e.target.value })
                              }
                              className={cell}
                              aria-label={`Size of row ${i + 1}`}
                            >
                              <option value="">—</option>
                              {sizesFor(r.category, dept).map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </td>
                        </>
                      )}
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          disabled={noQty(dept, r.operation)}
                          value={noQty(dept, r.operation) ? "" : r.qty}
                          onChange={(e) =>
                            setRow(r.key, { qty: e.target.value })
                          }
                          placeholder={noQty(dept, r.operation) ? "—" : tons ? "Vehicles" : "0"}
                          title={noQty(dept, r.operation) ? "Other: only the hours are recorded" : undefined}
                          className={`${cell} text-right tabular-nums disabled:cursor-not-allowed disabled:opacity-50`}
                          aria-label={`Quantity of row ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <HoursInput value={r.hours} onChange={(hours) => setRow(r.key, { hours })} label={`row ${i + 1}`} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                        {r.employeeId && (hoursOf(r) ?? 0) > 0 ? (
                          <>
                            <b className="block pt-2 text-ink">
                              {rupees(costOf(r))}
                            </b>
                            <span className="block text-[11px] text-ink-faint">
                              × ₹{num(rateOf(r.employeeId))}/h
                            </span>
                            {helpersOf(r).length > 0 && (
                              <span className="block text-[11px] font-semibold text-ink-soft" title="Worker + assistants">
                                Total {rupees(rowTotal(r))}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="block pt-2 text-ink-faint">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                        {r.employeeId && (hoursOf(r) ?? 0) > 0 && each !== null ? (
                          <b className="block pt-2 text-brand" title={`${rupees(rowTotal(r))} ÷ ${num(Number(r.qty))}`}>
                            ₹{num(each)}
                          </b>
                        ) : (
                          <span className="block pt-2 text-ink-faint">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                        {eff.pct !== null ? (
                          <span title={`${effBand(eff.pct).label}: ${effBand(eff.pct).advice}`}>
                            <b className={`block pt-2 ${EFF_TEXT[effBand(eff.pct).tone]}`}>{eff.pct}%</b>
                            <span className="block text-[11px] text-ink-faint">
                              {fmtSeconds(eff.std!)} of {hoursLabel(eff.hours)}
                            </span>
                          </span>
                        ) : (
                          <span className="block pt-2 text-[11px] text-ink-faint" title={eff.rule ? "Enter the quantity and hours" : "No cycle time for this job (add it in Production Setup)"}>
                            {r.operation && r.employeeId && !eff.rule ? (r.operation === "Other" ? "Other work" : "No cycle time") : "—"}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <div
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-surface-2 p-1"
                          role="radiogroup"
                          aria-label={`Work type of row ${i + 1}`}
                        >
                          {WORK_TYPES.map((t) => (
                            <button
                              key={t}
                              type="button"
                              role="radio"
                              aria-checked={r.workType === t}
                              onClick={() => setRow(r.key, { workType: t })}
                              className={`h-full rounded-lg px-2.5 text-xs font-semibold transition ${r.workType === t ? (t === "theka" ? "bg-accent text-white shadow-sm" : "bg-brand text-on-brand shadow-sm") : "text-ink-soft hover:text-ink"}`}
                            >
                              {WORK_TYPE_LABEL[t]}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="flex items-center justify-end gap-0.5 pt-1">
                          <button
                            type="button"
                            onClick={() => copyRow(r)}
                            className="rounded-lg p-1.5 text-ink-faint hover:bg-brand-soft hover:text-brand"
                            title="Same employee, new work"
                            aria-label={`Copy row ${i + 1}`}
                          >
                            <Copy className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRow(r.key)}
                            className="rounded-lg p-1.5 text-ink-faint hover:bg-red-500/10 hover:text-red-600"
                            aria-label={`Remove row ${i + 1}`}
                          >
                            <X className="size-4" />
                          </button>
                        </span>
                      </td>
                    </tr>
                    {r.helpers.map((x, j) => {
                      const hErr = helperProblem(r, x);
                      const xh = parseHours(x.hours);
                      return (
                        <tr key={x.key} className={`align-top ${hErr ? "bg-red-500/5" : "bg-surface-2/40"}`}>
                          <td className="px-3 py-2 text-ink-faint">
                            <CornerDownRight className="size-4" />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              list="wl-people"
                              value={x.who}
                              onChange={(e) => setHelperWho(r, x.key, e.target.value)}
                              placeholder="Search assistant…"
                              aria-label={`Assistant ${j + 1} of row ${i + 1}`}
                              className={`${cell} ${x.who.trim() && !x.employeeId ? "border-red-500!" : ""}`}
                            />
                            {hErr && <span className="mt-1 block text-xs font-semibold text-red-600">{hErr}</span>}
                          </td>
                          <td colSpan={workCols} className="px-2 py-1.5">
                            <span className="flex h-9 items-center gap-1.5 rounded-xl border border-dashed border-line px-3 text-xs text-ink-faint">
                              <span className="rounded bg-brand-soft px-1.5 py-px text-[10px] font-bold uppercase text-brand">Assistant</span>
                              Same work as {r.employeeId ? (byId.get(r.employeeId)?.name ?? "the worker") : "the worker above"}: only the hours are their own
                            </span>
                          </td>
                          <td className="px-2 py-1.5">
                            <HoursInput value={x.hours} onChange={(hours) => setHelper(r, x.key, { hours })} label={`assistant ${j + 1} of row ${i + 1}`} />
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                            {x.employeeId && xh !== null && xh > 0 ? (
                              <>
                                <b className="block pt-2 text-ink">{rupees(helperCost(x))}</b>
                                <span className="block text-[11px] text-ink-faint">× ₹{num(rateOf(x.employeeId))}/h</span>
                              </>
                            ) : (
                              <span className="block pt-2 text-ink-faint">—</span>
                            )}
                          </td>
                          <td />
                          <td />
                          <td className="px-2 py-1.5 text-xs text-ink-faint">
                            <span className="block pt-2">{WORK_TYPE_LABEL[r.workType]}</span>
                          </td>
                          <td className="px-2 py-1.5">
                            <span className="flex justify-end pt-1">
                              <button
                                type="button"
                                onClick={() => removeHelper(r, x.key)}
                                className="rounded-lg p-1.5 text-ink-faint hover:bg-red-500/10 hover:text-red-600"
                                aria-label={`Remove assistant ${j + 1} of row ${i + 1}`}
                              >
                                <X className="size-4" />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={addRow}
            className={`${btn.secondary} border-dashed`}
          >
            <Plus className="size-4" /> Add row
          </button>
          <span className="text-xs text-ink-faint">
            <Copy className="inline size-3.5" /> on a row = same employee, new
            work. Empty rows are left out.
          </span>
        </div>
        <label className="block pt-2 sm:max-w-xl">
          <span className={field.label}>
            Note <span className="font-normal text-ink-faint">(optional)</span>
          </span>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            className={field.input}
          />
        </label>
      </section>

      <FormError message={error} />

      {/* 3. Totals and save, always in view */}
      <div className="bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 md:sticky bg-surface/95 px-4 py-3 shadow-soft backdrop-blur">
        <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <div>
            <div className="text-xs text-ink-faint">
              Rows{parts.length > 1 ? ` · ${parts.length} departments` : ""}
            </div>
            <div className="font-semibold tabular-nums text-ink">
              {ok.length}
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-faint">Quantity</div>
            <div className="font-semibold tabular-nums text-ink">
              {num(totalQty)}
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-faint">Hours</div>
            <div className="font-semibold tabular-nums text-ink">
              {hoursLabel(totalHours)}
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-faint">Cost</div>
            <div className="text-base font-extrabold tabular-nums text-brand">
              {rupees(totalCost)}
            </div>
          </div>
          {perPiece(totalCost, totalQty) !== null && (
            <div title="Cost ÷ quantity">
              <div className="text-xs text-ink-faint">Per piece</div>
              <div className="font-semibold tabular-nums text-brand">
                ₹{num(perPiece(totalCost, totalQty)!)}
              </div>
            </div>
          )}
          {entryEff !== null && (
            <div title={effBand(entryEff).advice}>
              <div className="text-xs text-ink-faint">Efficiency</div>
              <div className={`font-semibold tabular-nums ${EFF_TEXT[effBand(entryEff).tone]}`}>
                {entryEff}% · {effBand(entryEff).label}
              </div>
            </div>
          )}
          {hoursBy.size > 0 && (
            <div className="flex max-w-xl flex-wrap gap-1">
              {[...hoursBy].map(([id, h]) => (
                <span
                  key={id}
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${h > MAX_HOURS_A_DAY ? "bg-red-500/10 text-red-600" : "bg-surface-2 text-ink-soft"}`}
                >
                  {byId.get(id)?.name ?? "?"} {hoursLabel(h)}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {wrongCount > 0 && (
            <span className="text-xs font-semibold text-red-600">
              Fix {wrongCount} row{wrongCount === 1 ? "" : "s"} first
              {wrongParts.some((x) => x.d !== dept) && ` (in ${wrongParts.map((x) => DEPT_LABEL[x.d]).join(", ")})`}
            </span>
          )}
          <Link href={back} className={btn.secondary}>
            Cancel
          </Link>
          {!entry && (
            <button
              type="button"
              disabled={pending || !valid}
              onClick={() => save(true)}
              className={btn.secondary}
            >
              Save &amp; add another
            </button>
          )}
          <button
            type="button"
            disabled={pending || !valid}
            onClick={() => save(false)}
            className={btn.primary}
          >
            {pending ? "Saving…" : entry ? "Save changes" : "Save"}
          </button>
        </div>
      </div>
      <p className="text-xs text-ink-faint">
        {monthLabel(date.slice(0, 7) || month)} · sizes come from the order form
        ({WORK_CATEGORIES.map((c) => `${c}: ${sizesFor(c).join(", ")}`).join(" · ")}). Colour also has Export.
      </p>
    </div>
  );
}

/**
 * Time worked as two boxes, hours and minutes (5 minutes = 0 h 5 m, no working out 0.08). Kept as "4:15", which
 * parseHours reads; a saved time (e.g. 4.25) opens as 4 h 15 m.
 */
function HoursInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const typed = /^(\d*):(\d*)$/.exec(value);
  const saved = typed ? null : parseHours(value);
  const mins = saved === null ? null : Math.round(saved * 60);
  const h = typed ? typed[1]! : mins === null ? "" : String(Math.floor(mins / 60));
  const m = typed ? typed[2]! : mins === null ? "" : String(mins % 60);
  const set = (nh: string, nm: string) => {
    const hh = nh.replace(/\D/g, "").slice(0, 2);
    const mm = nm.replace(/\D/g, "").slice(0, 2);
    onChange(hh || mm ? `${hh}:${mm}` : "");
  };
  const box = `${cell} w-12! px-2! text-center tabular-nums`;
  return (
    <div className="flex items-center justify-end gap-1">
      <input inputMode="numeric" value={h} onChange={(e) => set(e.target.value, m)} onFocus={(e) => e.target.select()} placeholder="0" className={box} aria-label={`Hours of ${label}`} title="Hours" />
      <span className="text-xs text-ink-faint">h</span>
      <input inputMode="numeric" value={m} onChange={(e) => set(h, e.target.value)} onFocus={(e) => e.target.select()} placeholder="0" className={box} aria-label={`Minutes of ${label}`} title="Minutes (0 to 59)" />
      <span className="text-xs text-ink-faint">m</span>
    </div>
  );
}

/** A text box that grows and shrinks with what is typed (all of it stays visible), up to `maxLength` characters. */
function GrowText({ value, onChange, maxLength, placeholder, label }: { value: string; onChange: (v: string) => void; maxLength: number; placeholder: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [value]);
  const near = value.length > maxLength - 100;
  return (
    <>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        maxLength={maxLength}
        placeholder={placeholder}
        className={`${cell} resize-none overflow-hidden leading-snug`}
        aria-label={label}
      />
      {near && <span className="mt-0.5 block text-right text-[11px] text-ink-faint">{value.length}/{maxLength}</span>}
    </>
  );
}
