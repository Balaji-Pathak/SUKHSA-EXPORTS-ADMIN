"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, Plus, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { monthLabel, todayIST } from "@/lib/dates";
import {
  chakkiPartsFor,
  DEPARTMENTS,
  DEPT_LABEL,
  MAX_HOURS_A_DAY,
  OPERATIONS,
  OP_LABEL,
  WORK_CATEGORIES,
  WORK_TYPES,
  WORK_TYPE_LABEL,
  hasChakki,
  noSize,
  parseHours,
  hoursLabel,
  rowCost,
  r2,
  sizesFor,
  spareOptions,
  hasOption,
  type Department,
  type WorkType,
} from "@/lib/work-log";
import type { Person, WorkEntry } from "./WorkLogPanel";

/** Whole rupees: ₹556 */
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const num = (n: number, d = 2) =>
  n.toLocaleString("en-IN", { maximumFractionDigits: d });
const personLabel = (p: Person) => `${p.name} (${p.empCode})`;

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
  ...from,
});
/** A row nobody has started filling is left out when saving. */
const isBlank = (r: Row) =>
  !r.who.trim() &&
  !r.operation &&
  !r.spareItem.trim() &&
  !r.chakkiPart &&
  !r.qty.trim() &&
  !r.hours.trim();

const cell = `${field.input} !py-2 !text-sm`;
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
}: {
  basePath: string;
  month: string;
  employees: Person[];
  entry?: WorkEntry;
}) {
  const router = useRouter();
  // Saved entries keep showing employees who were switched off since
  const people = useMemo(() => {
    const m = new Map(employees.map((p) => [p.id, p]));
    for (const r of entry?.rows ?? [])
      if (!m.has(r.employeeId))
        m.set(r.employeeId, {
          id: r.employeeId,
          name: r.name,
          empCode: r.empCode,
          hourlyRate: r.hourlyRate,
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
    () => new Map((entry?.rows ?? []).map((r) => [r.employeeId, r.hourlyRate])),
    [entry],
  );
  const rateOf = (id: string) => savedRate.get(id) ?? byId.get(id)?.hourlyRate ?? 0;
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
    if (chakki && !chakkiPartsFor(d).includes(r.chakkiPart))
      return "Choose the Chakki part";
    if (!noSize(d, r.operation)) {
      if (!WORK_CATEGORIES.includes(r.category)) return "Choose the category";
      if (!sizesFor(r.category).includes(r.size)) return "Choose the size";
    }
    const q = Number(r.qty);
    if (!r.qty.trim() || !Number.isFinite(q) || q < 0)
      return "Enter the quantity";
    const h = hoursOf(r);
    if (h === null || h <= 0)
      return r.hours.trim() ? "Hours like 4.25 or 4:15" : "Enter the hours";
    if (h > MAX_HOURS_A_DAY) return `At most ${MAX_HOURS_A_DAY} hours`;
    return null;
  };
  const problem = (r: Row) => problemIn(dept, r);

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
  for (const r of ok)
    hoursBy.set(
      r.employeeId,
      r2((hoursBy.get(r.employeeId) ?? 0) + hoursOf(r)!),
    );
  const overworked = [...hoursBy]
    .filter(([, h]) => h > MAX_HOURS_A_DAY)
    .map(([id]) => id);
  const totalQty = r2(ok.reduce((s, r) => s + Number(r.qty), 0));
  const totalHours = r2(ok.reduce((s, r) => s + hoursOf(r)!, 0));
  const costOf = (r: Row) => rowCost(hoursOf(r) ?? 0, rateOf(r.employeeId));
  const totalCost = ok.reduce((s, r) => s + costOf(r), 0);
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
      size: sizesFor(category).includes(r.size) ? r.size : "",
    });
  const setOperation = (r: Row, operation: string) =>
    setRow(r.key, {
      operation,
      ...(spares && operation !== r.operation ? { spareItem: "" } : {}),
    });
  /** Same employee, new work: copies the row without the quantity and hours. */
  const copyRow = (r: Row) =>
    setRows((rs) => {
      const i = rs.findIndex((x) => x.key === r.key);
      const next = [...rs];
      next.splice(i + 1, 0, { ...r, key: ++rowKey, qty: "", hours: "" });
      return next;
    });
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
            size: noSize(d, r.operation) ? null : r.size,
            workType: r.workType,
            quantity: Number(r.qty),
            hours: hoursOf(r),
          })),
          note: note.trim() || null,
        }));
        if (entry)
          await api(`/api/v1/work-log/${entry.id}`, { method: "PUT", body: entries[0] });
        else await api("/api/v1/work-log", { method: "POST", body: { entries } });
        toast(
          `${entry ? "Updated" : "Saved"}: ${parts.map((x) => `${DEPT_LABEL[x.d]} ${x.ok.length} row${x.ok.length === 1 ? "" : "s"}`).join(", ")} · qty ${num(totalQty)} · ${num(totalHours)}h · ${rupees(totalCost)}`,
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
            <ArrowLeft className="size-4" /> Work Management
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
                  {DEPT_HINT[d]}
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
              className={`w-full text-left text-sm ${spares || chakki ? "min-w-[1300px]" : "min-w-[1120px]"}`}
            >
              <thead className="sticky top-0 z-10 bg-surface-2">
                <tr className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                  <th className="w-10 px-3 py-2.5">#</th>
                  <th className="min-w-56 px-2 py-2.5">Employee</th>
                  <th className="min-w-40 px-2 py-2.5">{OP_LABEL[dept]}</th>
                  {spares && <th className="min-w-40 px-2 py-2.5">Option</th>}
                  {chakki && (
                    <th className="min-w-32 px-2 py-2.5">Chakki part</th>
                  )}
                  <th className="w-24 px-2 py-2.5">Category</th>
                  <th className="w-24 px-2 py-2.5">Size</th>
                  <th className="w-24 px-2 py-2.5 text-right">Quantity</th>
                  <th className="w-24 px-2 py-2.5 text-right">Hours</th>
                  <th className="w-28 px-2 py-2.5 text-right">Cost</th>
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
                  return (
                    <tr
                      key={r.key}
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
                            {num(hoursBy.get(r.employeeId) ?? 0)}h in total: at
                            most {MAX_HOURS_A_DAY}
                          </span>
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
                            <input
                              value={r.spareItem}
                              onChange={(e) =>
                                setRow(r.key, { spareItem: e.target.value })
                              }
                              maxLength={60}
                              placeholder="Type the part"
                              className={cell}
                              aria-label={`Spare of row ${i + 1}`}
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
                            {chakkiPartsFor(dept).map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                      {!sized ? (
                        <td colSpan={2} className="px-2 py-1.5">
                          <span className="flex h-9 items-center rounded-xl border border-dashed border-line px-3 text-xs text-ink-faint">
                            No category or size for {r.operation}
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
                              {sizesFor(r.category).map((s) => (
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
                          value={r.qty}
                          onChange={(e) =>
                            setRow(r.key, { qty: e.target.value })
                          }
                          placeholder="0"
                          className={`${cell} text-right tabular-nums`}
                          aria-label={`Quantity of row ${i + 1}`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          inputMode="decimal"
                          value={r.hours}
                          onChange={(e) =>
                            setRow(r.key, { hours: e.target.value })
                          }
                          placeholder="4:15"
                          title="4.25 or 4:15 = 4 hours 15 minutes"
                          className={`${cell} text-right tabular-nums`}
                          aria-label={`Hours of row ${i + 1}`}
                        />
                        {hoursOf(r) !== null && hoursOf(r)! > 0 && (
                          <span className="mt-0.5 block text-right text-[11px] text-ink-faint">
                            {hoursLabel(hoursOf(r)!)}
                          </span>
                        )}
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
                          </>
                        ) : (
                          <span className="block pt-2 text-ink-faint">—</span>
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
              {num(totalHours)}h
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-faint">Cost</div>
            <div className="text-base font-extrabold tabular-nums text-brand">
              {rupees(totalCost)}
            </div>
          </div>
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
        (JT: {sizesFor("JT").join(", ")} · BT: {sizesFor("BT").join(", ")}).
      </p>
    </div>
  );
}
