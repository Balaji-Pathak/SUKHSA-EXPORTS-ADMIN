"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Factory, FileSpreadsheet, IndianRupee, ListChecks, Pencil, Plus, Scale, Trash2, Upload } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { ProductionSheetButtons } from "@/components/admin/MonthSheets";
import { Badge, Card, EmptyState, MonthPicker, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { currentMonthIST, dayLabel, fmtRupees, monthLabel } from "@/lib/dates";
import { PART_LABEL, fmtKg, r2, r3, type CostGroup, type Part } from "@/lib/production-cost";

/** Same shape as costView() on the server. */
export interface CostEntry {
  id: string;
  date: string;
  month: string;
  items: { category: string; label: string; product: string; part: Part; quantity: number; unitWeight: number; totalWeight: number }[];
  totalWeight: number;
  workers: { employeeId: string; empCode: string; name: string; operation: string | null; hourlyRate: number; hours: number; cost: number }[];
  theka: { entryId: string; empCode: string; name: string; operationName: string; pieces: number; rate: number; amount: number }[];
  thekaCost: number;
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

const CARD_TONE = {
  brand: { chip: "bg-brand-soft text-brand", bar: "from-brand/70 to-brand/0" },
  accent: { chip: "bg-accent-soft text-accent", bar: "from-accent/80 to-accent/0" },
  sky: { chip: "bg-sky-500/10 text-sky-500", bar: "from-sky-500/70 to-sky-500/0" },
  ink: { chip: "bg-surface-2 text-ink-soft", bar: "from-ink-faint/50 to-ink-faint/0" },
} as const;

/** Summary card: label + icon on top, the full number below (never cut off), unit in small text. */
function CostCard({ icon: Icon, tone, label, value, unit, hint, featured }: { icon: typeof Scale; tone: keyof typeof CARD_TONE; label: string; value: string; unit?: string; hint?: string; featured?: boolean }) {
  const t = CARD_TONE[tone];
  return (
    <div className={`relative overflow-hidden rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-lg ${featured ? "border-accent/40 bg-gradient-to-br from-accent-soft/60 to-surface" : "border-line bg-surface"}`}>
      <span className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${t.bar}`} />
      <div className="flex items-center gap-2">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${t.chip}`}>
          <Icon className="size-4" />
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{label}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-1 tabular-nums">
        <span className="text-2xl font-extrabold leading-tight tracking-tight text-ink xl:text-[1.4rem]">{value}</span>
        {unit && <span className="text-sm font-semibold text-ink-soft">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-xs text-ink-soft">{hint}</div>}
    </div>
  );
}

/**
 * Production cost (Sarvottam): the stones made (one or more products per entry), their weight from the products'
 * weights, and the workers' hours × hourly rate. Cost per kg = total cost ÷ total weight of all the products. Filter by category and part; Excel export and import.
 */
export function ProductionCostPanel({ month, basePath, entries, catalog, employees, google }: { month: string; basePath: string; entries: CostEntry[]; catalog: CostGroup[]; employees: Person[]; /** null = no Google Sheet button (supervisor) */ google: { connected: boolean; link: { url: string; syncedAt: string } | null } | null }) {
  const categories = useMemo(() => [...new Set(catalog.map((g) => g.category))], [catalog]);
  const [cat, setCat] = useState("");
  const [part, setPart] = useState<"" | Part>("");
  /**
   * With a filter on, each entry keeps only its matching products; its weight is theirs, and its hours and cost are
   * shared by weight (an entry's workers made all its products), so the cost per kg stays the entry's.
   */
  const shown = entries.flatMap((e) => {
    if (!cat && !part) return [{ ...e, share: 1 }];
    const items = e.items.filter((i) => (!cat || i.category === cat) && (!part || i.part === part));
    if (!items.length) return [];
    const weight = r3(items.reduce((s, i) => s + i.totalWeight, 0));
    const share = e.totalWeight > 0 ? weight / e.totalWeight : items.length / e.items.length;
    return [{ ...e, items, share, totalWeight: weight, totalCost: r2(e.totalCost * share), totalHours: r2(e.totalHours * share) }];
  });
  const sharedNote = (e: (typeof shown)[number]) =>
    e.share < 1 ? <div className="mt-1 text-[11px] text-ink-faint" title="The workers made all the products of the entry: their cost is shared by weight">Cost shown: {Math.round(e.share * 100)}% of the entry, by weight</div> : null;
  const totalKg = r3(shown.reduce((s, e) => s + e.totalWeight, 0));
  const totalCost = r2(shown.reduce((s, e) => s + e.totalCost, 0));
  const totalHours = r2(shown.reduce((s, e) => s + e.totalHours, 0));
  const qtyOf = (e: CostEntry) => r2(e.items.reduce((s, i) => s + i.quantity, 0));
  const totalQty = r2(shown.reduce((s, e) => s + qtyOf(e), 0));
  const avg = totalKg > 0 ? r2(totalCost / totalKg) : null;
  const usedCats = categories.filter((c) => entries.some((e) => e.items.some((i) => i.category === c)));

  return (
    <div className="animate-rise space-y-6">
      <div className="mb-2 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Daily Production</h1>
          <p className="mt-1 text-sm text-ink-soft">Stones made, their weight and the workers&apos; cost. Cost per kg = total cost ÷ total weight of all products.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={basePath} />
          <ImportButton month={month} />
          <Link href={`${basePath}/new?month=${month}`} className={`${btn.primary} whitespace-nowrap`}>
            <Plus className="size-4" /> Add production
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CostCard icon={IndianRupee} tone="brand" label="Total cost" value={fmtRupees(totalCost)} hint={`${num(totalHours)} hours of work`} />
        <CostCard icon={Scale} tone="sky" label="Produced" value={num(totalKg, 3)} unit="kg" hint={monthLabel(month)} />
        <CostCard icon={Factory} tone="accent" label="Average cost per kg" value={avg === null ? "—" : `₹${num(avg)}`} unit={avg === null ? undefined : "/kg"} hint={`${monthLabel(month)}${month === currentMonthIST() ? " till date" : ""}`} featured />
        <CostCard icon={ListChecks} tone="ink" label="Entries" value={String(shown.length)} hint={shown.length === 1 ? "production entry" : "production entries"} />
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
            <option value="">Jaam, Runner & Pair</option>
            <option value="fix">Jaam only</option>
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
            {google && <ProductionSheetButtons key={month} month={month} link={google.link} connected={google.connected} />}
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
                      <div className="text-xs text-ink-faint">{dayLabel(e.date)} · {num(qtyOf(e))} product{qtyOf(e) === 1 ? "" : "s"} · <b className="text-ink-soft">{fmtKg(e.totalWeight)}</b></div>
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
                      {sharedNote(e)}
                      <div className="text-xs font-semibold tabular-nums text-brand">{perKg(e.costPerKg)}</div>
                    </div>
                  </div>
                  <ul className="space-y-0.5 text-xs text-ink-soft">
                    {e.workers.map((w) => (
                      <li key={`${w.employeeId}-${w.operation}`} className="flex justify-between gap-2"><span>{w.operation && <b className="font-semibold text-ink">{w.operation}: </b>}{w.name} · {num(w.hours)}h × {perHour(w.hourlyRate)}</span><span className="tabular-nums">{fmtRupees(w.cost)}</span></li>
                    ))}
                    {e.theka.map((t) => (
                      <li key={t.entryId} className="flex justify-between gap-2"><span>{t.name} · Theka {t.operationName} {num(t.pieces)} × ₹{num(t.rate)}</span><span className="tabular-nums">{fmtRupees(t.amount)}</span></li>
                    ))}
                  </ul>
                  <div className="flex justify-end gap-1">
                    <Link href={`${basePath}/${e.id}`} className={btn.ghost} aria-label="Edit"><Pencil className="size-3.5" /> Edit</Link>
                    <DeleteEntry e={e} />
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablet / desktop */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={`${table.table} min-w-[1040px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Date</th>
                    <th className={table.th}>Products · quantity × weight of one</th>
                    <th className={table.thNum} title="Total quantity made in the entry (a pair counts as 1)">No. of products</th>
                    <th className={table.thNum}>Total weight</th>
                    <th className={table.th}>Employees · hours × rate · Theka</th>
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
                      <td className={`${table.num} font-semibold text-ink`}>{num(qtyOf(e))}</td>
                      <td className={`${table.num} font-semibold text-ink`}>{fmtKg(e.totalWeight)}</td>
                      <td className={table.td}>
                        <ul className="space-y-0.5 text-xs">
                          {e.workers.map((w) => (
                            <li key={`${w.employeeId}-${w.operation}`} className="flex justify-between gap-3">
                              <span className="text-ink">{w.operation && <span className="font-semibold">{w.operation}: </span>}{w.name} <span className="text-ink-faint">· {num(w.hours)}h × {perHour(w.hourlyRate)}</span></span>
                              <span className="tabular-nums text-ink-soft">{fmtRupees(w.cost)}</span>
                            </li>
                          ))}
                          {e.theka.map((t) => (
                            <li key={t.entryId} className="flex justify-between gap-3">
                              <span className="text-ink">{t.name} <span className="text-ink-faint">· Theka {t.operationName} {num(t.pieces)} × ₹{num(t.rate)}</span></span>
                              <span className="tabular-nums text-ink-soft">{fmtRupees(t.amount)}</span>
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className={`${table.num} font-bold text-ink`}>
                        {fmtRupees(e.totalCost)}
                        {sharedNote(e)}
                      </td>
                      <td className={`${table.num} font-semibold text-brand`}>{perKg(e.costPerKg)}</td>
                      <td className={`${table.td} text-right`}>
                        <span className="inline-flex items-center gap-1">
                          <Link href={`${basePath}/${e.id}`} className={btn.ghost} aria-label="Edit"><Pencil className="size-3.5" /> Edit</Link>
                          <DeleteEntry e={e} />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-brand-soft/60">
                    <td className={table.tdStrong} colSpan={2}>TOTAL · {shown.length} entr{shown.length === 1 ? "y" : "ies"}</td>
                    <td className={table.num}><b>{num(totalQty)}</b></td>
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
  rows: { row: number; date: string; products: { product: string; part: string; quantity: number }[]; workers: { code: string; name: string; operation: string; hours: number }[]; status: "new" | "saved" | "problem"; message?: string }[];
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
              Fill the <a href={`/api/v1/production-cost/export?template=1&month=${month}`} className="font-semibold text-brand underline">template</a>, or edit an <b>Excel export</b>. Columns: <b>Entry</b>, <b>Entry date</b>, <b>Product name</b> with its part (e.g. 20 BT Red Pair, Runner or Jaam), <b>Quantity</b>, <b>Employee name</b>, <b>Hours</b>.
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
                        <td className={`${table.td} text-xs`}>{r.workers.map((w) => `${w.operation ? `${w.operation}: ` : ""}${w.name || w.code} ${num(w.hours)}h`).join(", ")}</td>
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
