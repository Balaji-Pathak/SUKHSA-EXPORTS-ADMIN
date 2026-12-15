"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Factory, FileSpreadsheet, IndianRupee, ListChecks, PackagePlus, Pencil, Plus, Scale, Trash2, Upload, UserPlus, X } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { Badge, Card, EmptyState, MonthPicker, StatCard, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { currentMonthIST, dayLabel, fmtRupees, monthLabel, todayIST } from "@/lib/dates";
import { PART_LABEL, costFigures, fmtKg, partsFor, r2, r3, unitWeightFor, type CostGroup, type Part } from "@/lib/production-cost";

/** Same shape as costView() on the server. */
export interface CostEntry {
  id: string;
  date: string;
  month: string;
  items: { category: string; label: string; product: string; part: Part; quantity: number; unitWeight: number; totalWeight: number }[];
  totalWeight: number;
  workers: { employeeId: string; empCode: string; name: string; hourlyRate: number; hours: number; cost: number }[];
  totalHours: number;
  totalCost: number;
  costPerKg: number | null;
  note: string | null;
  createdByName: string;
}
export interface Person {
  id: string;
  name: string;
  empCode: string;
  hourlyRate: number;
}

const num = (n: number, d = 2) => n.toLocaleString("en-IN", { maximumFractionDigits: d });
const perKg = (n: number | null) => (n === null ? "—" : `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/kg`);
const perHour = (n: number) => `₹${num(n)}/h`;
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;
const PART_TONE: Record<Part, "green" | "blue" | "gray"> = { fix: "gray", runner: "blue", pair: "green", piece: "gray" };

/**
 * Production cost (Sarvottam): the stones made (one or more products per entry), their weight from the products'
 * weights, and the workers' hours × hourly rate. Cost per kg = total cost ÷ total weight of all the products. Filter by category and part; Excel export and import.
 */
export function ProductionCostPanel({ month, basePath, entries, catalog, employees }: { month: string; basePath: string; entries: CostEntry[]; catalog: CostGroup[]; employees: Person[] }) {
  const categories = useMemo(() => [...new Set(catalog.map((g) => g.category))], [catalog]);
  const [cat, setCat] = useState("");
  const [part, setPart] = useState<"" | Part>("");
  const shown = entries.filter((e) => e.items.some((i) => (!cat || i.category === cat) && (!part || i.part === part)));
  const totalKg = r3(shown.reduce((s, e) => s + e.totalWeight, 0));
  const totalCost = r2(shown.reduce((s, e) => s + e.totalCost, 0));
  const totalHours = r2(shown.reduce((s, e) => s + e.totalHours, 0));
  const avg = totalKg > 0 ? r2(totalCost / totalKg) : null;
  const usedCats = categories.filter((c) => entries.some((e) => e.items.some((i) => i.category === c)));

  return (
    <div className="animate-rise space-y-6">
      <div className="mb-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Production cost</h1>
          <p className="mt-1 text-sm text-ink-soft">Stones made, their weight and the workers&apos; cost. Cost per kg = total cost ÷ total weight of all products.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={basePath} />
          <ImportButton month={month} />
          <EntryButton catalog={catalog} employees={employees} categories={categories} month={month} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} label="Production cost" value={fmtRupees(totalCost)} hint={`${num(totalHours)} hours of work`} />
        <StatCard icon={Scale} label="Produced" value={fmtKg(totalKg)} hint={monthLabel(month)} tone="ink" />
        <StatCard icon={Factory} label="Cost per kg" value={perKg(avg)} hint="Total cost ÷ total weight" tone="accent" />
        <StatCard icon={ListChecks} label="Entries" value={shown.length} tone="ink" />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Category">
            <button type="button" onClick={() => setCat("")} className={chip(!cat)}>All</button>
            {(usedCats.length ? usedCats : categories).map((c) => (
              <button key={c} type="button" onClick={() => setCat(cat === c ? "" : c)} className={chip(cat === c)}>{c}</button>
            ))}
          </div>
          <select value={part} onChange={(e) => setPart(e.target.value as "" | Part)} className={`${field.input} sm:w-56`} aria-label="Part">
            <option value="">Fix, Runner & Pair</option>
            <option value="fix">Fix only</option>
            <option value="runner">Runner only</option>
            <option value="pair">Pairs only</option>
          </select>
          <div className="ml-auto flex flex-wrap gap-2">
            <a href={`/api/v1/production-cost/export?month=${month}&format=xlsx`} className={btn.secondary} title="Every entry of the month, one row per employee">
              <FileSpreadsheet className="size-4" /> Excel
            </a>
            <a href={`/api/v1/production-cost/export?month=${month}&format=csv`} className={btn.secondary}>
              <Download className="size-4" /> CSV
            </a>
          </div>
        </div>

        {shown.length === 0 ? (
          <EmptyState icon={Factory} title={`No production in ${monthLabel(month)}${cat || part ? " for this filter" : ""}`}>
            Use “Add production” to record the stones made, the employees and their hours.
          </EmptyState>
        ) : (
          <>
            {/* Phone: one card per entry */}
            <ul className="divide-y divide-line md:hidden">
              {shown.map((e) => (
                <li key={e.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-ink-faint">{dayLabel(e.date)} · {e.items.length} product{e.items.length === 1 ? "" : "s"} · <b className="text-ink-soft">{fmtKg(e.totalWeight)}</b></div>
                      <ul className="mt-1 space-y-0.5">
                        {e.items.map((i) => (
                          <li key={`${i.product}#${i.part}`} className="text-sm">
                            <span className="font-semibold text-ink">{i.label}</span> <Badge tone={PART_TONE[i.part]}>{PART_LABEL[i.part]}</Badge>
                            <span className="text-xs text-ink-faint"> {num(i.quantity)} × {fmtKg(i.unitWeight)} = {fmtKg(i.totalWeight)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-bold tabular-nums text-ink">{fmtRupees(e.totalCost)}</div>
                      <div className="text-xs font-semibold tabular-nums text-brand">{perKg(e.costPerKg)}</div>
                    </div>
                  </div>
                  <ul className="space-y-0.5 text-xs text-ink-soft">
                    {e.workers.map((w) => (
                      <li key={w.employeeId} className="flex justify-between gap-2"><span>{w.name} · {num(w.hours)}h × {perHour(w.hourlyRate)}</span><span className="tabular-nums">{fmtRupees(w.cost)}</span></li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-1">
                    <EntryButton catalog={catalog} employees={employees} categories={categories} month={month} entry={e} />
                    <DeleteEntry e={e} />
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablet / desktop */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={`${table.table} min-w-[960px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Date</th>
                    <th className={table.th}>Products · quantity × weight of one</th>
                    <th className={table.thNum}>Total weight</th>
                    <th className={table.th}>Employees · hours × rate</th>
                    <th className={table.thNum}>Total cost</th>
                    <th className={table.thNum}>Cost per kg</th>
                    <th className={table.th} />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id} className={`${table.row} align-top`}>
                      <td className={`${table.td} whitespace-nowrap`}>{dayLabel(e.date)}</td>
                      <td className={table.td}>
                        <ul className="space-y-1">
                          {e.items.map((i) => (
                            <li key={`${i.product}#${i.part}`} className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0">
                                <span className="font-semibold text-ink">{i.label}</span> <Badge tone={PART_TONE[i.part]}>{PART_LABEL[i.part]}</Badge>
                                <span className="text-xs text-ink-faint"> · {num(i.quantity)} × {fmtKg(i.unitWeight)}</span>
                              </span>
                              <span className="shrink-0 text-xs tabular-nums text-ink-soft">{fmtKg(i.totalWeight)}</span>
                            </li>
                          ))}
                        </ul>
                        {e.note && <div className="mt-1 text-xs text-ink-faint">{e.note}</div>}
                      </td>
                      <td className={`${table.num} font-semibold text-ink`}>{fmtKg(e.totalWeight)}</td>
                      <td className={table.td}>
                        <ul className="space-y-0.5 text-xs">
                          {e.workers.map((w) => (
                            <li key={w.employeeId} className="flex justify-between gap-3">
                              <span className="text-ink">{w.name} <span className="text-ink-faint">· {num(w.hours)}h × {perHour(w.hourlyRate)}</span></span>
                              <span className="tabular-nums text-ink-soft">{fmtRupees(w.cost)}</span>
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className={`${table.num} font-bold text-ink`}>{fmtRupees(e.totalCost)}</td>
                      <td className={`${table.num} font-semibold text-brand`}>{perKg(e.costPerKg)}</td>
                      <td className={`${table.td} text-right`}>
                        <span className="inline-flex items-center gap-1">
                          <EntryButton catalog={catalog} employees={employees} categories={categories} month={month} entry={e} />
                          <DeleteEntry e={e} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-brand-soft/60">
                    <td className={table.tdStrong} colSpan={2}>TOTAL · {shown.length} entr{shown.length === 1 ? "y" : "ies"}</td>
                    <td className={table.num}><b>{fmtKg(totalKg)}</b></td>
                    <td className={table.td}><b>{num(totalHours)}h</b></td>
                    <td className={table.num}><b>{fmtRupees(totalCost)}</b></td>
                    <td className={table.num}><b>{perKg(avg)}</b></td>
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

// ---------- add / edit ----------

type WorkerRow = { key: number; employeeId: string; hours: string };
type ItemRow = { key: number; product: string; part: Part | ""; quantity: string };
type Form = { date: string; cat: string; items: ItemRow[]; workers: WorkerRow[]; note: string };
let rowKey = 0;
const blankWorker = (): WorkerRow => ({ key: ++rowKey, employeeId: "", hours: "" });
const blankItem = (): ItemRow => ({ key: ++rowKey, product: "", part: "", quantity: "" });

function EntryButton({ catalog, employees, categories, month, entry }: { catalog: CostGroup[]; employees: Person[]; categories: string[]; month: string; entry?: CostEntry }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>({ date: "", cat: "", items: [blankItem()], workers: [blankWorker()], note: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const show = () => {
    const today = todayIST();
    setF(
      entry
        ? {
            date: entry.date,
            cat: "",
            items: entry.items.map((i) => ({ key: ++rowKey, product: i.product, part: i.part, quantity: String(i.quantity) })),
            workers: entry.workers.map((w) => ({ key: ++rowKey, employeeId: w.employeeId, hours: String(w.hours) })),
            note: entry.note ?? "",
          }
        : { date: month === currentMonthIST() ? today : `${month}-01`, cat: "", items: [blankItem()], workers: [blankWorker()], note: "" },
    );
    setError(null);
    setOpen(true);
  };

  const products = catalog.filter((g) => !f.cat || g.category === f.cat);
  // Editing keeps the weight a product was saved with (same stone and part); anything new takes today's weight.
  const savedWeight = new Map((entry?.items ?? []).map((i) => [`${i.product}#${i.part}`, i.unitWeight]));
  const lines = f.items.map((it) => {
    const group = catalog.find((g) => g.key === it.product) ?? null;
    const unitWeight = group && it.part ? (savedWeight.get(`${group.key}#${it.part}`) ?? unitWeightFor(group, it.part)) : null;
    return { it, group, parts: group ? partsFor(group) : [], unitWeight, qty: Number(it.quantity) || 0 };
  });
  // Saved entries keep their saved rates; new lines take the employee's current rate.
  const people = useMemo(() => {
    const m = new Map(employees.map((p) => [p.id, p]));
    for (const w of entry?.workers ?? []) m.set(w.employeeId, { id: w.employeeId, name: w.name, empCode: w.empCode, hourlyRate: w.hourlyRate });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, entry]);
  const rateOf = (id: string) => people.find((p) => p.id === id)?.hourlyRate ?? 0;
  const figs = costFigures(
    lines.map((l) => ({ quantity: l.qty, unitWeight: l.unitWeight ?? 0 })),
    f.workers.map((w) => ({ hours: Number(w.hours) || 0, hourlyRate: rateOf(w.employeeId) })),
  );
  const picked = f.workers.map((w) => w.employeeId).filter(Boolean);
  const dupeWorker = picked.length !== new Set(picked).size;
  const itemKeys = lines.filter((l) => l.group && l.it.part).map((l) => `${l.group!.key}#${l.it.part}`);
  const dupeItem = itemKeys.length !== new Set(itemKeys).size;
  const valid =
    f.date &&
    lines.length > 0 &&
    lines.every((l) => l.group && l.it.part && l.unitWeight && l.qty > 0) &&
    f.workers.length > 0 &&
    f.workers.every((w) => w.employeeId && Number(w.hours) > 0) &&
    !dupeWorker &&
    !dupeItem;

  const setItem = (key: number, patch: Partial<ItemRow>) => setF((x) => ({ ...x, items: x.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) }));
  const pickProduct = (key: number, product: string) => {
    const g = catalog.find((x) => x.key === product);
    const ps = g ? partsFor(g) : [];
    setF((x) => ({
      ...x,
      // Keep the part when the new stone has it; a pair is the usual choice when both stones exist.
      items: x.items.map((i) => (i.key === key ? { ...i, product, part: i.part && ps.includes(i.part) ? i.part : ps.includes("pair") ? "pair" : (ps[0] ?? "") } : i)),
    }));
  };
  const setWorker = (key: number, patch: Partial<WorkerRow>) => setF((x) => ({ ...x, workers: x.workers.map((w) => (w.key === key ? { ...w, ...patch } : w)) }));

  const save = (again: boolean) =>
    run(async () => {
      setError(null);
      try {
        const body = {
          date: f.date,
          items: f.items.map((i) => ({ product: i.product, part: i.part, quantity: Number(i.quantity) })),
          workers: f.workers.map((w) => ({ employeeId: w.employeeId, hours: Number(w.hours) })),
          note: f.note.trim() || null,
        };
        await api(entry ? `/api/v1/production-cost/${entry.id}` : "/api/v1/production-cost", { method: entry ? "PUT" : "POST", body });
        toast(entry ? "Production updated" : `Saved: ${lines.length} product${lines.length === 1 ? "" : "s"} · ${fmtKg(figs.totalWeight)} · ${fmtRupees(figs.totalCost)}`);
        router.refresh();
        // "Save & add another": keep the date and the employees, clear the products
        if (again) setF((x) => ({ ...x, items: [blankItem()], workers: x.workers.map((w) => ({ ...w, hours: "" })), note: "" }));
        else setOpen(false);
      } catch (e) {
        setError((e as Error).message);
      }
    });

  const weightHint = (g: CostGroup) =>
    g.piece ? `${g.piece.weight ?? "no"} kg` : [g.fix && `Fix ${g.fix.weight ?? "—"} kg`, g.runner && `Runner ${g.runner.weight ?? "—"} kg`].filter(Boolean).join(" · ");

  return (
    <>
      {entry ? (
        <button type="button" onClick={show} className={btn.ghost} aria-label="Edit"><Pencil className="size-3.5" /> Edit</button>
      ) : (
        <button type="button" onClick={show} className={`${btn.primary} whitespace-nowrap`}><Plus className="size-4" /> Add production</button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title={entry ? "Edit production" : "Add production"} subtitle="Total weight = all products · Cost = hours × hourly rate · Cost per kg = total cost ÷ total weight">
        <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-5">
          {/* 1. What was made */}
          <section className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <label className="block">
                <span className={field.label}>Date</span>
                <input type="date" value={f.date} max={todayIST()} onChange={(e) => set("date", e.target.value)} className={field.input} required />
              </label>
              <div>
                <span className={field.label}>Category <span className="font-normal text-ink-faint">(narrows the product lists)</span></span>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => set("cat", "")} className={chip(!f.cat)}>All</button>
                  {categories.map((c) => <button key={c} type="button" onClick={() => set("cat", c)} className={chip(f.cat === c)}>{c}</button>)}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">Products made</span>
              <span className="text-xs text-ink-faint">Weight = quantity × weight of one</span>
            </div>
            <div className="space-y-2">
              {lines.map(({ it, group, parts, unitWeight, qty }, n) => {
                const isDupe = !!group && !!it.part && itemKeys.filter((k) => k === `${group.key}#${it.part}`).length > 1;
                return (
                  <div key={it.key} className={`space-y-2 rounded-xl border p-3 ${isDupe ? "border-red-400" : "border-line"}`}>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto_120px_auto]">
                      <label className="block">
                        <span className="sr-only">Product {n + 1}</span>
                        <select value={it.product} onChange={(e) => pickProduct(it.key, e.target.value)} className={field.input} aria-label={`Product ${n + 1}`} required>
                          <option value="">Choose the stone…</option>
                          {/* a chosen stone stays choosable when another category is picked */}
                          {group && !products.includes(group) && <option value={group.key}>{group.label}</option>}
                          {products.map((g) => <option key={g.key} value={g.key}>{g.label}{f.cat ? "" : ` · ${g.category}`}</option>)}
                        </select>
                      </label>
                      <div className="flex h-[42px] items-center gap-1 rounded-xl border border-line bg-surface-2 p-1" role="group" aria-label={`Part of product ${n + 1}`}>
                        {parts.includes("piece") ? (
                          <span className="px-3 text-xs font-semibold text-ink-soft">Piece</span>
                        ) : (
                          (["fix", "runner", "pair"] as const).map((p) => (
                            <button key={p} type="button" disabled={!parts.includes(p)} onClick={() => setItem(it.key, { part: p })} className={`h-full rounded-lg px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-35 ${it.part === p ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:text-ink"}`}>
                              {PART_LABEL[p]}
                            </button>
                          ))
                        )}
                      </div>
                      <input type="number" inputMode="decimal" min={0} step="any" value={it.quantity} onChange={(e) => setItem(it.key, { quantity: e.target.value })} className={field.input} placeholder={it.part === "pair" ? "Pairs" : "Quantity"} aria-label={`Quantity of product ${n + 1}`} required />
                      <button type="button" onClick={() => setF((x) => ({ ...x, items: x.items.length > 1 ? x.items.filter((y) => y.key !== it.key) : [blankItem()] }))} className="justify-self-end rounded-lg p-2 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Remove product">
                        <X className="size-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-ink-faint">{group ? `Weight: ${weightHint(group)}` : "Pick a stone to see its weight"}</span>
                      {group && it.part ? (
                        unitWeight ? (
                          <span className="tabular-nums text-ink-soft">{num(qty)} × {fmtKg(unitWeight)}{it.part === "pair" ? " (Fix + Runner)" : ""} = <b className="text-ink">{fmtKg(figs.weights[n] ?? 0)}</b></span>
                        ) : (
                          <span className="text-red-600">No weight saved for this stone. Add it under Products first.</span>
                        )
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            {dupeItem && <p className="text-xs text-red-600">The same product and part is listed twice. Put the quantity on one line.</p>}
            <button type="button" onClick={() => setF((x) => ({ ...x, items: [...x.items, blankItem()] }))} className={`${btn.secondary} w-full border-dashed`}>
              <PackagePlus className="size-4" /> Add another product
            </button>
          </section>

          {/* 2. Who worked on it */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-ink">Employees and hours</span>
              <span className="text-xs text-ink-faint">Cost = hours × hourly rate</span>
            </div>
            <div className="space-y-2">
              {f.workers.map((w, i) => {
                const rate = rateOf(w.employeeId);
                const cost = figs.costs[i] ?? 0;
                const isDupe = !!w.employeeId && picked.filter((x) => x === w.employeeId).length > 1;
                return (
                  <div key={w.key} className={`grid grid-cols-[1fr_88px_auto] items-center gap-2 rounded-xl border p-2 sm:grid-cols-[1fr_96px_120px_auto] ${isDupe ? "border-red-400" : "border-line"}`}>
                    <select value={w.employeeId} onChange={(e) => setWorker(w.key, { employeeId: e.target.value })} className={field.input} aria-label={`Employee ${i + 1}`} required>
                      <option value="">Choose an employee…</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.empCode} · {perHour(p.hourlyRate)}</option>)}
                    </select>
                    <input type="number" inputMode="decimal" min={0} max={24} step="0.25" value={w.hours} onChange={(e) => setWorker(w.key, { hours: e.target.value })} className={field.input} placeholder="Hours" aria-label={`Hours of employee ${i + 1}`} required />
                    <div className="hidden text-right text-sm tabular-nums sm:block">
                      <div className="font-semibold text-ink">{fmtRupees(cost)}</div>
                      <div className="text-xs text-ink-faint">{w.employeeId ? `${num(Number(w.hours) || 0)}h × ${perHour(rate)}` : "—"}</div>
                    </div>
                    <button type="button" onClick={() => setF((x) => ({ ...x, workers: x.workers.length > 1 ? x.workers.filter((y) => y.key !== w.key) : [blankWorker()] }))} className="rounded-lg p-2 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Remove employee">
                      <X className="size-4" />
                    </button>
                    <div className="col-span-3 -mt-1 text-xs tabular-nums text-ink-faint sm:hidden">{w.employeeId ? `${num(Number(w.hours) || 0)}h × ${perHour(rate)} = ${fmtRupees(cost)}` : ""}</div>
                  </div>
                );
              })}
            </div>
            {dupeWorker && <p className="text-xs text-red-600">The same employee is listed twice. Put their hours on one line.</p>}
            <button type="button" onClick={() => setF((x) => ({ ...x, workers: [...x.workers, blankWorker()] }))} className={`${btn.secondary} w-full border-dashed`}>
              <UserPlus className="size-4" /> Add another employee
            </button>
          </section>

          {/* 3. The result */}
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-brand/30 bg-brand-soft/50 px-4 py-3 text-sm sm:grid-cols-4">
            <div><div className="text-xs text-ink-faint">Total weight ({lines.length} product{lines.length === 1 ? "" : "s"})</div><div className="font-semibold tabular-nums text-ink">{fmtKg(figs.totalWeight)}</div></div>
            <div><div className="text-xs text-ink-faint">Total hours</div><div className="font-semibold tabular-nums text-ink">{num(figs.totalHours)}h</div></div>
            <div><div className="text-xs text-ink-faint">Total cost</div><div className="font-semibold tabular-nums text-ink">{fmtRupees(figs.totalCost)}</div></div>
            <div><div className="text-xs text-ink-faint">Cost per kg</div><div className="text-base font-extrabold tabular-nums text-brand">{perKg(figs.costPerKg)}</div></div>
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

function DeleteEntry({ e }: { e: CostEntry }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: "Delete this production entry?", message: `${dayLabel(e.date)} · ${e.items.map((i) => `${i.label} ${PART_LABEL[i.part]} × ${num(i.quantity)}`).join(", ")} · ${fmtRupees(e.totalCost)}. It stays in the Activity log.`, tone: "danger", confirmLabel: "Delete" });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/production-cost/${e.id}`, { method: "DELETE" });
        toast("Production entry deleted");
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

// ---------- import ----------

interface Preview {
  file: string;
  sheet: string;
  rows: { row: number; date: string; products: { product: string; part: string; quantity: number }[]; workers: { code: string; name: string; hours: number }[]; status: "new" | "saved" | "problem"; message?: string }[];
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
      const res = await fetch("/api/v1/production-cost/import", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? `Failed (${res.status})`);
      if (mode === "preview") return setPreview(data);
      const r = data as { created: number; alreadySaved: number; skipped: number; failed: { row: number; message: string }[] };
      setDone(`Saved ${r.created} entr${r.created === 1 ? "y" : "ies"}${r.alreadySaved ? ` · ${r.alreadySaved} already saved` : ""}${r.skipped ? ` · ${r.skipped} with problems skipped` : ""}${r.failed.length ? ` · ${r.failed.length} failed: ${r.failed.map((x) => `row ${x.row} ${x.message}`).join("; ")}` : ""}.`);
      setPreview(null);
      router.refresh();
    });

  const tone = { new: "green", saved: "gray", problem: "red" } as const;
  return (
    <>
      <button type="button" onClick={() => { reset(); setOpen(true); }} className={btn.secondary}><Upload className="size-4" /> Import</button>
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title="Import production from Excel" subtitle="Only adds new entries. Nothing is changed or deleted.">
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
            <li>
              Fill the <a href={`/api/v1/production-cost/export?template=1&month=${month}`} className="font-semibold text-brand underline">template</a>, or edit an <b>Excel export</b>. Columns: <b>Entry</b>, <b>Date</b>, <b>Product</b> (e.g. 18 BT Red), <b>Part</b> (Fix / Runner / Pair), <b>Quantity</b>, <b>Employee Code</b>, <b>Hours</b>.
            </li>
            <li>More products or employees on one entry: next rows with the same <b>Entry</b> number. Row 2 holds the 2nd product and the 2nd employee, and so on.</li>
            <li>Weights, rates and costs are worked out here. Entries already saved are skipped, so uploading an export again adds nothing.</li>
          </ol>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block flex-1">
              <span className={field.label}>Excel (.xlsx) or CSV file</span>
              <input ref={ref} type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); setDone(null); setError(null); }} className={`${field.input} file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-ink`} />
            </label>
            <button type="button" disabled={!file || pending} onClick={() => send("preview")} className={btn.secondary}>
              <FileSpreadsheet className="size-4" /> {pending && !preview ? "Reading…" : "Preview"}
            </button>
          </div>
          <FormError message={error} />
          {done && <div className="flex items-start gap-2 rounded-xl bg-brand-soft/60 px-3 py-2.5 text-sm text-ink"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" /> {done}</div>}
          {preview && (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                <Badge tone="green">{preview.counts.new} new</Badge>
                {preview.counts.saved > 0 && <Badge>{preview.counts.saved} already saved</Badge>}
                {preview.counts.problem > 0 && <Badge tone="red">{preview.counts.problem} with problems (skipped)</Badge>}
                <span className="text-ink-faint">· {preview.file} · {preview.sheet}</span>
              </div>
              <div className="max-h-72 overflow-auto rounded-xl border border-line">
                <table className={table.table}>
                  <thead>
                    <tr>
                      <th className={table.th}>Row</th>
                      <th className={table.th}>Date</th>
                      <th className={table.th}>Products</th>
                      <th className={table.th}>Employees</th>
                      <th className={table.th}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.row} className={table.row}>
                        <td className={table.td}>{r.row}</td>
                        <td className={`${table.td} whitespace-nowrap`}>{r.date ? dayLabel(r.date) : "—"}</td>
                        <td className={`${table.td} text-xs`}>{r.products.map((p) => `${p.product}${p.part ? ` ${p.part}` : ""} × ${num(p.quantity)}`).join(", ") || "—"}</td>
                        <td className={`${table.td} text-xs`}>{r.workers.map((w) => `${w.name || w.code} ${num(w.hours)}h`).join(", ")}</td>
                        <td className={table.td}>
                          <Badge tone={tone[r.status]}>{r.status === "new" ? "New" : r.status === "saved" ? "Already saved" : "Problem"}</Badge>
                          {r.status === "problem" && r.message && <div className="mt-1 text-xs text-red-600">{r.message}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Close</button>
            {preview && <button type="button" disabled={pending || !preview.counts.new} onClick={() => send("apply")} className={btn.primary}>{pending ? "Saving…" : `Save ${preview.counts.new} new entr${preview.counts.new === 1 ? "y" : "ies"}`}</button>}
          </div>
        </div>
      </Modal>
    </>
  );
}
