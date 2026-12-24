"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ClipboardList, Eraser, ListChecks, Search, UserPlus, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { dayLabel, fmtRupees, monthLabel, todayIST } from "@/lib/dates";
import { OPERATIONS, PART_LABEL, costFigures, fmtKg, partsFor, unitWeightFor, type CostGroup, type Part } from "@/lib/production-cost";
import type { CostEntry, Person } from "./ProductionCostPanel";

const num = (n: number, d = 2) => n.toLocaleString("en-IN", { maximumFractionDigits: d });
const perKg = (n: number | null) => (n === null ? "—" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/kg`);
const perHour = (n: number) => `₹${num(n)}/h`;
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;
/** "14 JT" also finds "14JT" */
const loose = (s: string) => s.toUpperCase().replace(/\s+/g, " ").trim();
const squash = (s: string) => loose(s).replace(/ /g, "");

/** One line of the product table: a stone, its part and the quantity typed (a stone may have a 2nd line for another part). */
type Line = { id: string; group: string; part: Part | ""; qty: string };
type WorkerRow = { key: number; operation: string; employeeId: string; hours: string };
/** Theka work of the date (from the Theka work page); usedBy = date of another production already counting it */
type ThekaPick = { id: string; date?: string | null; empCode: string; name: string; operationName: string; pieces: number; rate: number; amount: number; usedBy?: string | null };
let rowKey = 0;
const blankWorker = (): WorkerRow => ({ key: ++rowKey, operation: "", employeeId: "", hours: "" });
const defaultPart = (g: CostGroup): Part | "" => {
  const ps = partsFor(g);
  return ps.includes("pair") ? "pair" : (ps[0] ?? "");
};

/**
 * Add or edit a production entry on its own page, like Record stock: pick a category (or search), every stone of it
 * is listed in a table, choose Jaam / Runner / Pair and type the quantity next to each stone made. Then the employees
 * and their hours. Total weight = all products; cost per kg = total cost ÷ total weight.
 */
export function ProductionCostForm({ basePath, month, catalog, employees, entry }: { basePath: string; month: string; catalog: CostGroup[]; employees: Person[]; entry?: CostEntry }) {
  const router = useRouter();
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of catalog) m.set(g.category, (m.get(g.category) ?? 0) + 1);
    return [...m.entries()];
  }, [catalog]);
  const byKey = useMemo(() => new Map(catalog.map((g) => [g.key, g])), [catalog]);

  const initialLines = (): Record<string, Line> => {
    const out: Record<string, Line> = {};
    for (const i of entry?.items ?? []) {
      // A second part of the same stone gets its own line
      const id = out[i.product] ? `${i.product}#${i.part}` : i.product;
      out[id] = { id, group: i.product, part: i.part, qty: String(i.quantity) };
    }
    return out;
  };
  const [date, setDate] = useState(entry?.date ?? (month === todayIST().slice(0, 7) ? todayIST() : `${month}-01`));
  const [cat, setCat] = useState(entry ? "" : (categories[0]?.[0] ?? ""));
  const [q, setQ] = useState("");
  const [onlyEntered, setOnlyEntered] = useState(!!entry);
  const [lines, setLines] = useState<Record<string, Line>>(initialLines);
  const [workers, setWorkers] = useState<WorkerRow[]>(() => (entry?.workers.length ? entry.workers.map((w) => ({ key: ++rowKey, operation: w.operation ?? "", employeeId: w.employeeId, hours: String(w.hours) })) : [blankWorker()]));
  const [note, setNote] = useState(entry?.note ?? "");
  const [theka, setTheka] = useState<ThekaPick[]>(() => (entry?.theka ?? []).map((t) => ({ id: t.entryId, empCode: t.empCode, name: t.name, operationName: t.operationName, pieces: t.pieces, rate: t.rate, amount: t.amount })));
  const [thekaList, setThekaList] = useState<ThekaPick[] | null>(null);
  const [thekaTick, setThekaTick] = useState<Set<string>>(new Set());
  const [thekaBusy, setThekaBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const inputs = useRef(new Map<string, HTMLInputElement>());

  // Editing keeps the weight a product was saved with (same stone and part); anything new takes today's weight.
  const savedWeight = useMemo(() => new Map((entry?.items ?? []).map((i) => [`${i.product}#${i.part}`, i.unitWeight])), [entry]);
  const lineOf = (id: string, g: CostGroup): Line => lines[id] ?? { id, group: g.key, part: defaultPart(g), qty: "" };
  const weightOf = (l: Line) => {
    const g = byKey.get(l.group);
    return g && l.part ? (savedWeight.get(`${g.key}#${l.part}`) ?? unitWeightFor(g, l.part)) : null;
  };

  // Lines with a quantity typed in: these are saved
  const entered = Object.values(lines).filter((l) => l.qty.trim() !== "");
  const keys = entered.map((l) => `${l.group}#${l.part}`);
  const dupeKeys = new Set(keys.filter((k, i) => keys.indexOf(k) !== i));
  const problem = (l: Line): string | null => {
    if (!l.qty.trim()) return null;
    const n = Number(l.qty);
    if (!Number.isFinite(n) || n <= 0) return "Enter a quantity above 0";
    if (!l.part) return "Choose Jaam, Runner or Pair";
    if (!weightOf(l)) return "No weight saved. Add it under Products first.";
    if (dupeKeys.has(`${l.group}#${l.part}`)) return "Same stone and part twice";
    return null;
  };
  const wrong = entered.filter((l) => problem(l));

  // Rows of the table: every stone of the category / search, each with its line(s)
  const shownGroups = useMemo(() => {
    const words = loose(q).split(" ").filter(Boolean);
    return catalog.filter((g) => {
      if (onlyEntered) return Object.values(lines).some((l) => l.group === g.key && l.qty.trim() !== "");
      if (cat && g.category !== cat) return false;
      if (!words.length) return true;
      return words.every((w) => loose(`${g.label} ${g.category}`).includes(w)) || squash(g.label).includes(squash(q));
    });
  }, [catalog, q, cat, onlyEntered, lines]);
  const rows = shownGroups.flatMap((g) => [g.key, ...Object.keys(lines).filter((id) => id !== g.key && lines[id].group === g.key)].map((id) => ({ id, g })));

  const people = useMemo(() => {
    const m = new Map(employees.map((p) => [p.id, p]));
    // Saved entries keep their saved rates; new lines take the employee's current rate.
    for (const w of entry?.workers ?? []) m.set(w.employeeId, { id: w.employeeId, name: w.name, empCode: w.empCode, hourlyRate: w.hourlyRate });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, entry]);
  const rateOf = (id: string) => people.find((p) => p.id === id)?.hourlyRate ?? 0;
  const ok = entered.filter((l) => !problem(l));
  const figs = costFigures(
    ok.map((l) => ({ quantity: Number(l.qty), unitWeight: weightOf(l) ?? 0 })),
    workers.map((w) => ({ hours: Number(w.hours) || 0, hourlyRate: rateOf(w.employeeId) })),
    theka,
  );
  // The same employee may work on two operations, but not twice on one.
  const pairOf = (w: WorkerRow) => `${w.employeeId}#${w.operation}`;
  const picked = workers.filter((w) => w.employeeId).map(pairOf);
  const dupeWorker = picked.length !== new Set(picked).size;
  // A blank employee line is left out; at least one employee or one Theka work is needed.
  const filled = workers.filter((w) => w.operation || w.employeeId || w.hours.trim());
  const workersOk = (filled.length > 0 || theka.length > 0) && filled.every((w) => w.employeeId && Number(w.hours) > 0 && Number(w.hours) <= 24) && !dupeWorker;
  const valid = !!date && entered.length > 0 && wrong.length === 0 && workersOk;

  const setLine = (id: string, g: CostGroup, patch: Partial<Line>) => {
    setError(null);
    setLines((m) => ({ ...m, [id]: { ...lineOf(id, g), ...m[id], ...patch } }));
  };
  const removeLine = (id: string) =>
    setLines((m) => {
      const n = { ...m };
      delete n[id];
      return n;
    });
  /** Enter moves to the next quantity box. */
  const next = (id: string) => {
    const i = rows.findIndex((r) => r.id === id);
    const nxt = rows[i + 1];
    if (nxt) inputs.current.get(nxt.id)?.focus();
  };
  const setWorker = (key: number, patch: Partial<WorkerRow>) => setWorkers((ws) => ws.map((w) => (w.key === key ? { ...w, ...patch } : w)));
  const clearAll = async () => {
    if (entered.length > 1 && !(await confirmDialog({ title: "Clear all quantities?", message: `${entered.length} products have a quantity typed in. They will be cleared.`, confirmLabel: "Clear all", tone: "danger" }))) return;
    setLines({});
    setOnlyEntered(false);
  };

  /** Theka work belongs to a month: moving the date to another month drops the picked Theka work. */
  const changeDate = (d: string) => {
    setDate(d);
    if (d.slice(0, 7) === date.slice(0, 7)) return;
    if (theka.length) toast(`${theka.length} Theka work removed: it was for ${monthLabel(date.slice(0, 7))}`, "error");
    setTheka([]);
    setThekaList(null);
  };
  const openTheka = async () => {
    setThekaBusy(true);
    try {
      const r = await api<{ entries: ThekaPick[] }>(`/api/v1/production-cost/theka?month=${date.slice(0, 7)}${entry ? `&except=${entry.id}` : ""}`);
      setThekaList(r.entries);
      setThekaTick(new Set());
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setThekaBusy(false);
    }
  };
  const addTicked = () => {
    const add = (thekaList ?? []).filter((t) => thekaTick.has(t.id) && !theka.some((x) => x.id === t.id));
    setTheka((ts) => [...ts, ...add]);
    setThekaList(null);
  };

  const back = `${basePath}?month=${date.slice(0, 7) || month}`;
  const save = (again: boolean) =>
    start(async () => {
      setError(null);
      try {
        const body = {
          date,
          items: ok.map((l) => ({ product: l.group, part: l.part, quantity: Number(l.qty) })),
          workers: filled.map((w) => ({ operation: w.operation || null, employeeId: w.employeeId, hours: Number(w.hours) })),
          theka: theka.map((t) => t.id),
          note: note.trim() || null,
        };
        await api(entry ? `/api/v1/production-cost/${entry.id}` : "/api/v1/production-cost", { method: entry ? "PUT" : "POST", body });
        toast(`${entry ? "Updated" : "Saved"}: ${ok.length} product${ok.length === 1 ? "" : "s"} · ${fmtKg(figs.totalWeight)} · ${fmtRupees(figs.totalCost)}`);
        if (again) {
          // Next entry: keep the date and the employees, clear the products and hours
          setLines({});
          setOnlyEntered(false);
          setWorkers((ws) => ws.map((w) => ({ ...w, hours: "" })));
          setTheka([]);
          setThekaList(null);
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
    <div className="animate-rise space-y-5 pb-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href={back} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-brand">
            <ArrowLeft className="size-4" /> Daily Production
          </Link>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{entry ? "Edit production" : "Add production"}</h1>
          <p className="mt-1 text-sm text-ink-soft">Pick a category, choose Jaam / Runner / Pair and type the quantity next to each stone made. Total weight = all products · Cost per kg = total cost ÷ total weight.</p>
        </div>
        <label className="block sm:w-48">
          <span className={field.label}>Date</span>
          <input type="date" value={date} max={todayIST()} onChange={(e) => changeDate(e.target.value)} className={field.input} required />
        </label>
      </div>

      {/* 1. Products: category chips + search, then the table */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category">
          <button type="button" onClick={() => { setCat(""); setOnlyEntered(false); }} className={chip(!cat && !onlyEntered)}>All ({catalog.length})</button>
          {categories.map(([c, n]) => (
            <button key={c} type="button" onClick={() => { setCat(c); setOnlyEntered(false); }} className={chip(cat === c && !onlyEntered)}>
              {c} ({n})
            </button>
          ))}
        </div>
        <span className="relative block sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOnlyEntered(false); }} placeholder="Search, e.g. 18 BT" className={`${field.input} pl-9 pr-9`} aria-label="Search stones" />
          {q && (
            <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-faint hover:text-ink" aria-label="Clear search">
              <X className="size-4" />
            </button>
          )}
        </span>

        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="max-h-[55dvh] overflow-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface-2">
                <tr className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                  <th className="px-4 py-2.5">Stone</th>
                  <th className="px-3 py-2.5">Fix / Runner / Pair</th>
                  <th className="w-32 px-3 py-2.5 text-right">Quantity</th>
                  <th className="px-4 py-2.5 text-right">Weight</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ id, g }) => {
                  const l = lineOf(id, g);
                  const parts = partsFor(g);
                  const w = weightOf(l);
                  const n = Number(l.qty) || 0;
                  const err = problem(l);
                  const extra = id !== g.key;
                  return (
                    <tr key={id} className={`border-t border-line ${l.qty.trim() ? (err ? "bg-red-500/5" : "bg-brand-soft/40") : ""}`}>
                      <td className="px-4 py-2">
                        <div className="font-semibold text-ink">
                          {g.label}
                          {extra && <span className="ml-1 text-xs font-normal text-ink-faint">(2nd line)</span>}
                        </div>
                        <div className="text-xs text-ink-faint">
                          {g.category} · {g.piece ? `${g.piece.weight ?? "no"} kg` : [g.fix && `Jaam ${g.fix.weight ?? "—"} kg`, g.runner && `Runner ${g.runner.weight ?? "—"} kg`].filter(Boolean).join(" · ")}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {parts.includes("piece") ? (
                          <span className="text-xs font-semibold text-ink-soft">Piece</span>
                        ) : (
                          <div className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-surface-2 p-1" role="group" aria-label={`Part of ${g.label}`}>
                            {(["fix", "runner", "pair"] as const).map((p) => (
                              <button
                                key={p}
                                type="button"
                                disabled={!parts.includes(p)}
                                onClick={() => setLine(id, g, { part: p })}
                                className={`h-full rounded-lg px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-35 ${l.part === p ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:text-ink"}`}
                              >
                                {PART_LABEL[p]}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-1">
                          <input
                            ref={(el) => {
                              if (el) inputs.current.set(id, el);
                              else inputs.current.delete(id);
                            }}
                            value={l.qty}
                            onChange={(e) => setLine(id, g, { qty: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                next(id);
                              }
                            }}
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            placeholder={l.part === "pair" ? "pairs" : "—"}
                            aria-label={`Quantity of ${g.label}`}
                            aria-invalid={!!err}
                            className={`${field.input} py-2 text-right font-semibold tabular-nums ${err ? "border-red-500! text-red-600!" : ""}`}
                          />
                          {extra && (
                            <button type="button" onClick={() => removeLine(id)} className="rounded-lg p-1.5 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Remove this line">
                              <X className="size-4" />
                            </button>
                          )}
                        </span>
                        {err && <span className="mt-1 block text-right text-xs font-semibold text-red-600">{err}</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">
                        {l.qty.trim() && !err && w ? (
                          <>
                            <b className="text-ink">{fmtKg(Math.round(n * w * 1000) / 1000)}</b>
                            <span className="block text-xs text-ink-faint">{num(n)} × {fmtKg(w)}{l.part === "pair" ? " (Jaam + Runner)" : ""}</span>
                          </>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-sm text-ink-faint">
                      {onlyEntered ? "No quantities typed in yet." : `No stone matches${q ? ` “${q}”` : ""}${cat ? ` in ${cat}` : ""}.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          {entered.length ? (
            <>
              <span>
                <b className="text-ink">{entered.length}</b> product{entered.length === 1 ? "" : "s"} · <b className="text-ink">{fmtKg(figs.totalWeight)}</b>
              </span>
              <button type="button" onClick={() => setOnlyEntered((x) => !x)} className={btn.ghost} aria-pressed={onlyEntered}>
                <ListChecks className="size-4" /> {onlyEntered ? "Show all" : "Show entered only"}
              </button>
              <button type="button" onClick={() => void clearAll()} className={btn.ghost}>
                <Eraser className="size-4" /> Clear
              </button>
            </>
          ) : (
            <span>Type a quantity next to each stone made. Quantities stay when you switch category.</span>
          )}
        </div>
      </section>

      {/* 2. Who worked on it */}
      <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">Employees and Theka work</span>
          <span className="text-xs text-ink-faint">Dhalae operation (optional), then employee · Cost = hours × hourly rate, or Theka pieces × rate</span>
        </div>
        <div className="space-y-2">
          {workers.map((w, i) => {
            const rate = rateOf(w.employeeId);
            const cost = figs.costs[i] ?? 0;
            const isDupe = !!w.employeeId && picked.filter((x) => x === pairOf(w)).length > 1;
            return (
              <div key={w.key} className={`grid grid-cols-[1fr_88px_auto] items-center gap-2 rounded-xl border p-2 sm:grid-cols-[200px_1fr_110px_140px_auto] ${isDupe ? "border-red-400" : "border-line"}`}>
                <select value={w.operation} onChange={(e) => setWorker(w.key, { operation: e.target.value })} className={`${field.input} col-span-3 sm:col-span-1 ${w.operation ? "" : "text-ink-faint"}`} aria-label={`Dhalae operation of employee ${i + 1}`}>
                  <option value="">Dhalae operation (optional)</option>
                  {OPERATIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
                <select value={w.employeeId} onChange={(e) => setWorker(w.key, { employeeId: e.target.value })} className={field.input} aria-label={`Employee ${i + 1}`}>
                  <option value="">Choose an employee…</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.empCode} · {perHour(p.hourlyRate)}
                    </option>
                  ))}
                </select>
                <input type="number" inputMode="decimal" min={0} max={24} step="0.25" value={w.hours} onChange={(e) => setWorker(w.key, { hours: e.target.value })} className={field.input} placeholder="Hours" aria-label={`Hours of employee ${i + 1}`} />
                <div className="hidden text-right text-sm tabular-nums sm:block">
                  <div className="font-semibold text-ink">{fmtRupees(cost)}</div>
                  <div className="text-xs text-ink-faint">{w.employeeId ? `${num(Number(w.hours) || 0)}h × ${perHour(rate)}` : "—"}</div>
                </div>
                <button type="button" onClick={() => setWorkers((ws) => (ws.length > 1 ? ws.filter((y) => y.key !== w.key) : [blankWorker()]))} className="rounded-lg p-2 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Remove employee">
                  <X className="size-4" />
                </button>
                <div className="col-span-3 -mt-1 text-xs tabular-nums text-ink-faint sm:hidden">{w.employeeId ? `${num(Number(w.hours) || 0)}h × ${perHour(rate)} = ${fmtRupees(cost)}` : ""}</div>
              </div>
            );
          })}
        </div>
        {dupeWorker && <p className="text-xs text-red-600">The same employee is listed twice on the same operation. Put their hours on one line.</p>}
        {/* Theka work picked for this production (amount = pieces × rate, already paid through payroll) */}
        {theka.length > 0 && (
          <ul className="space-y-2">
            {theka.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft/30 px-3 py-2 text-sm">
                <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-bold uppercase text-accent">Theka</span>
                <span className="min-w-0 flex-1">
                  <b className="text-ink">{t.name}</b> <span className="text-ink-faint">· {t.empCode}</span>
                  <span className="block text-xs text-ink-soft">{t.date ? `${dayLabel(t.date)} · ` : ""}{t.operationName} · {num(t.pieces)} pcs × ₹{num(t.rate)}</span>
                </span>
                <b className="tabular-nums text-ink">{fmtRupees(t.amount)}</b>
                <button type="button" onClick={() => setTheka((ts) => ts.filter((x) => x.id !== t.id))} className="rounded-lg p-1.5 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Remove Theka work">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {thekaList && (
          <div className="rounded-xl border border-line bg-surface-2/50 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">Theka work of {monthLabel(date.slice(0, 7))} · tick what was used for this production</span>
              <button type="button" onClick={() => setThekaList(null)} className="rounded-lg p-1 text-ink-faint hover:text-ink" aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            {thekaList.length === 0 ? (
              <p className="py-3 text-sm text-ink-faint">No Theka work is saved for {monthLabel(date.slice(0, 7))}. Add it on the Theka work page first.</p>
            ) : (
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {thekaList.map((t) => {
                  const added = theka.some((x) => x.id === t.id);
                  const off = added || !!t.usedBy;
                  return (
                    <li key={t.id}>
                      <label className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm ${off ? "opacity-50" : "cursor-pointer hover:bg-surface"}`}>
                        <input
                          type="checkbox"
                          disabled={off}
                          checked={added || thekaTick.has(t.id)}
                          onChange={(e) =>
                            setThekaTick((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(t.id);
                              else n.delete(t.id);
                              return n;
                            })
                          }
                          className="size-4 accent-[var(--brand)]"
                        />
                        <span className="min-w-0 flex-1">
                          <b className="text-ink">{t.name}</b> · {t.operationName}
                          <span className="block text-xs text-ink-faint">
                            {t.date ? dayLabel(t.date) : "Whole month"} · {num(t.pieces)} pcs × ₹{num(t.rate)}
                            {t.usedBy ? ` · already in production of ${t.usedBy}` : added ? " · added" : ""}
                          </span>
                        </span>
                        <span className="tabular-nums text-ink">{fmtRupees(t.amount)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-2 flex justify-end">
              <button type="button" disabled={!thekaTick.size} onClick={addTicked} className={`${btn.primary} !py-1.5`}>
                Add {thekaTick.size || ""} selected
              </button>
            </div>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => setWorkers((ws) => [...ws, blankWorker()])} className={`${btn.secondary} w-full border-dashed`}>
            <UserPlus className="size-4" /> Add another employee
          </button>
          <button type="button" disabled={!date || thekaBusy} onClick={() => void openTheka()} className={`${btn.secondary} w-full border-dashed`}>
            <ClipboardList className="size-4" /> {thekaBusy ? "Loading…" : "Add from Theka work"}
          </button>
        </div>
        <label className="block pt-2">
          <span className={field.label}>
            Note <span className="font-normal text-ink-faint">(optional)</span>
          </span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={field.input} />
        </label>
      </section>

      <FormError message={error} />

      {/* 3. Result and save, always in view */}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-surface/95 px-4 py-3 shadow-soft backdrop-blur">
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <div><div className="text-xs text-ink-faint">Total weight ({ok.length} product{ok.length === 1 ? "" : "s"})</div><div className="font-semibold tabular-nums text-ink">{fmtKg(figs.totalWeight)}</div></div>
          <div><div className="text-xs text-ink-faint">Total hours{theka.length ? " · Theka" : ""}</div><div className="font-semibold tabular-nums text-ink">{num(figs.totalHours)}h{theka.length ? ` · ${fmtRupees(figs.thekaCost)}` : ""}</div></div>
          <div><div className="text-xs text-ink-faint">Total cost</div><div className="font-semibold tabular-nums text-ink">{fmtRupees(figs.totalCost)}</div></div>
          <div><div className="text-xs text-ink-faint">Cost per kg</div><div className="text-base font-extrabold tabular-nums text-brand">{perKg(figs.costPerKg)}</div></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {wrong.length > 0 && <span className="text-xs font-semibold text-red-600">Fix {wrong.length} product line{wrong.length === 1 ? "" : "s"} first</span>}
          <Link href={back} className={btn.secondary}>Cancel</Link>
          {!entry && (
            <button type="button" disabled={pending || !valid} onClick={() => save(true)} className={btn.secondary}>
              Save &amp; add another
            </button>
          )}
          <button type="button" disabled={pending || !valid} onClick={() => save(false)} className={btn.primary}>
            {pending ? "Saving…" : entry ? "Save changes" : "Save"}
          </button>
        </div>
      </div>
      <p className="text-xs text-ink-faint">{monthLabel(date.slice(0, 7) || month)} · weights come from Products; editing keeps the weights and rates the entry was saved with.</p>
    </div>
  );
}
