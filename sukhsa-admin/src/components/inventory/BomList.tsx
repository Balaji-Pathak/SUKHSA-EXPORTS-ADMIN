"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, ChevronRight, FileDown, FileUp, Link2, ListTree, Plus, Puzzle, Search, Weight, X } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { kg } from "@/lib/bom";
import type { BomImportPreview, BomView } from "@/lib/services/boms";

const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });

/** BOM list: every main part of the chakki, its parts count and weight. Search finds BOMs and the parts inside them. */
export function BomList({ boms, canEdit }: { boms: BomView[]; canEdit: boolean }) {
  const [q, setQ] = useState("");
  const [importing, setImporting] = useState(false);
  const [making, setMaking] = useState(false);

  const words = loose(q).split(" ").filter(Boolean);
  const hit = (s: string) => words.every((w) => loose(s).includes(w));
  const rows = useMemo(
    () =>
      boms
        .map((b) => {
          if (!words.length) return { b, parts: [] as string[] };
          const parts = b.parts.filter((p) => hit(`${p.name} ${p.size ?? ""} ${p.product?.code ?? ""} ${p.product?.name ?? ""}`)).map((p) => p.name);
          return hit(`${b.no ?? ""} ${b.name} ${b.code} ${b.note ?? ""}`) || parts.length ? { b, parts } : null;
        })
        .filter((r): r is { b: BomView; parts: string[] } => !!r),
    [boms, q],
  );

  const totals = useMemo(() => {
    const parts = boms.reduce((s, b) => s + b.parts.length, 0);
    return {
      active: boms.reduce((s, b) => s + b.counts.active, 0),
      old: boms.reduce((s, b) => s + b.counts.old, 0),
      linked: boms.reduce((s, b) => s + b.counts.linked, 0),
      parts,
      weight: Math.round(boms.reduce((s, b) => s + b.weight, 0) * 1000) / 1000,
    };
  }, [boms]);

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="BOM"
        subtitle="Bill of Materials of the chakki: each BOM is a main part (Frame, Faba, Tapa, Hopper…) and its sub-BOM lists the parts it is made of."
        actions={
          <div className="flex flex-wrap gap-2">
            {boms.length > 0 && (
              <a href="/api/v1/boms/export" className={btn.secondary}>
                <FileDown className="size-4" /> Excel
              </a>
            )}
            {canEdit && (
              <button type="button" onClick={() => setImporting(true)} className={btn.secondary}>
                <FileUp className="size-4" /> Import sheet
              </button>
            )}
            {canEdit && (
              <button type="button" onClick={() => setMaking(true)} className={btn.primary}>
                <Plus className="size-4" /> New BOM
              </button>
            )}
          </div>
        }
      />

      {boms.length === 0 ? (
        <Card className="p-2">
          <EmptyState icon={ListTree} title="No BOM yet">
            {canEdit ? (
              <span>
                Import your BOM sheet (Sr.No. · Part&apos;s Name · Size · Qty per piece · Weight) or make one with <b>New BOM</b>.
              </span>
            ) : (
              "Admin or CEO can add BOMs here."
            )}
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard icon={ListTree} label="BOMs" value={boms.length} hint="main parts" />
            <StatCard icon={Puzzle} label="Sub-BOM parts" value={totals.active} hint={totals.old ? `active · ${totals.old} old kept on record` : "active"} tone="accent" />
            <StatCard icon={Weight} label="Weight per chakki" value={`${kg(totals.weight)} kg`} hint="active parts with a weight" tone="ink" />
            <StatCard icon={Link2} label="Linked to Inventory" value={`${totals.linked} of ${totals.parts}`} hint="parts with an Inventory product" tone={totals.linked ? "brand" : "ink"} />
          </div>

          <Card>
            <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
              <div className="relative min-w-0 flex-1 sm:max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a BOM or a part, e.g. hopper, rivet, 100x50" className={`${field.input} pl-9 pr-9`} aria-label="Search BOMs and parts" />
                {q && (
                  <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-faint hover:bg-surface-2 hover:text-ink" aria-label="Clear search">
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <span className="text-sm text-ink-faint">{words.length ? `${rows.length} of ${boms.length} BOMs` : `${boms.length} BOMs`}</span>
            </div>

            {rows.length === 0 ? (
              <p className="p-6 text-center text-sm text-ink-faint">No BOM or part matches &quot;{q.trim()}&quot;.</p>
            ) : (
              <>
                {/* Phone */}
                <ul className="divide-y divide-line md:hidden">
                  {rows.map(({ b, parts }) => (
                    <li key={b.id}>
                      <Link href={`/inventory/bom/${b.id}`} className="flex items-center gap-3 p-4 active:bg-surface-2">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-sm font-bold text-brand">{b.no ?? "–"}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold text-ink">{b.name}</span>
                          <span className="block text-xs text-ink-faint">
                            {b.counts.active} parts{b.counts.old ? ` · ${b.counts.old} old` : ""} · {kg(b.weight)} kg
                          </span>
                          {parts.length > 0 && <span className="block truncate text-xs text-brand">Has: {parts.join(", ")}</span>}
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-ink-faint" />
                      </Link>
                    </li>
                  ))}
                </ul>
                {/* Desktop */}
                <div className={`${table.wrap} hidden md:block`}>
                  <table className={table.table}>
                    <thead>
                      <tr>
                        <th className={`${table.th} w-16`}>No.</th>
                        <th className={table.th}>BOM</th>
                        <th className={table.thNum}>Sub-BOM parts</th>
                        <th className={table.thNum}>Weight (kg)</th>
                        <th className={table.th}>Inventory</th>
                        <th className={table.th}>Updated</th>
                        <th className={table.th} aria-label="Open" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ b, parts }) => (
                        <tr key={b.id} className={`${table.row} cursor-pointer`} onClick={() => (window.location.href = `/inventory/bom/${b.id}`)}>
                          <td className={`${table.td} font-semibold text-ink`}>{b.no ?? "–"}</td>
                          <td className="border-b border-line px-4 py-3">
                            <Link href={`/inventory/bom/${b.id}`} className="font-semibold text-ink hover:text-brand" onClick={(e) => e.stopPropagation()}>
                              {b.name}
                            </Link>
                            <span className="block text-xs text-ink-faint">
                              {b.code}
                              {b.note ? ` · ${b.note}` : ""}
                            </span>
                            {parts.length > 0 && <span className="block max-w-md truncate text-xs text-brand">Has: {parts.join(", ")}</span>}
                          </td>
                          <td className={table.num}>
                            {b.counts.active}
                            {b.counts.old > 0 && <span className="ml-1 text-xs text-ink-faint">+{b.counts.old} old</span>}
                          </td>
                          <td className={table.num}>{kg(b.weight)}</td>
                          <td className={table.td}>
                            {b.product ? (
                              <Badge tone="green">{b.product.code}</Badge>
                            ) : b.counts.linked ? (
                              <span className="text-xs">
                                {b.counts.linked} of {b.parts.length} parts
                              </span>
                            ) : (
                              <span className="text-xs text-ink-faint">Not linked</span>
                            )}
                          </td>
                          <td className={`${table.td} text-xs`}>{when(b.updatedAt)}</td>
                          <td className={`${table.td} text-right`}>
                            <ChevronRight className="inline size-4 text-ink-faint" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {!words.length && (
                      <tfoot>
                        <tr className="bg-surface-2/40 font-semibold">
                          <td className={table.td} />
                          <td className={table.tdStrong}>Total · {boms.length} BOMs</td>
                          <td className={table.num}>{totals.active}</td>
                          <td className={table.num}>{kg(totals.weight)}</td>
                          <td className={table.td} colSpan={3} />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </>
            )}
          </Card>
        </>
      )}

      {canEdit && <ImportModal open={importing} onClose={() => setImporting(false)} />}
      {canEdit && <NewBomModal open={making} onClose={() => setMaking(false)} nextNo={Math.max(0, ...boms.map((b) => b.no ?? 0)) + 1} />}
    </div>
  );
}

/** New BOM: No., name and note. Its parts are added on the BOM's page. */
function NewBomModal({ open, onClose, nextNo }: { open: boolean; onClose: () => void; nextNo: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (f: FormData) =>
    start(async () => {
      setError(null);
      try {
        const r = await api<{ id: string; code: string }>("/api/v1/boms", { body: { no: f.get("no"), name: f.get("name"), note: f.get("note"), parts: [] } });
        toast(`${r.code} saved. Now add its parts.`);
        router.push(`/inventory/bom/${r.id}`);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Modal open={open} onClose={onClose} title="New BOM" subtitle="A main part of the chakki, e.g. Frame or Hopper. You add its parts on the next page.">
      <form action={submit} className="space-y-4">
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <label>
            <span className={field.label}>No.</span>
            <input name="no" type="number" min={1} defaultValue={nextNo} className={field.input} />
          </label>
          <label>
            <span className={field.label}>BOM name</span>
            <input name="name" required minLength={2} maxLength={120} autoFocus placeholder="e.g. FRAME" className={field.input} />
          </label>
        </div>
        <label className="block">
          <span className={field.label}>Note (optional)</span>
          <input name="note" maxLength={300} placeholder="e.g. 1.25 mm sheet" className={field.input} />
        </label>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={pending} className={btn.primary}>
            {pending ? "Saving…" : "Save and add parts"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Import the BOM sheet: Preview first (saves nothing), then save the BOMs that aren't saved yet. */
function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BomImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setError(null);
    setOpenRow(null);
    if (fileRef.current) fileRef.current.value = "";
  };
  const close = () => (reset(), onClose());
  const send = (mode: "preview" | "apply") =>
    start(async () => {
      if (!file) return setError("Choose the BOM sheet first");
      setError(null);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await fetch("/api/v1/boms/import", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError((data as { error?: string }).error ?? `Import failed (${res.status})`);
      if (mode === "preview") return setPreview(data as BomImportPreview);
      const r = data as { created: number; parts: number; skipped: number };
      toast(`${r.created} BOM${r.created === 1 ? "" : "s"} saved with ${r.parts} parts${r.skipped ? ` · ${r.skipped} already saved` : ""}`);
      close();
      router.refresh();
    });

  return (
    <Modal open={open} onClose={close} size="lg" title="Import BOM sheet" subtitle="Excel or CSV with Sr.No. · Part's Name · Size · Qty per piece · Weight (· Comments). A new Sr.No. starts a new BOM.">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv"
            onChange={(e) => (setFile(e.target.files?.[0] ?? null), setPreview(null), setError(null))}
            className="min-w-0 flex-1 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink"
          />
          <button type="button" disabled={!file || pending} onClick={() => send("preview")} className={btn.secondary}>
            {pending && !preview ? "Reading…" : "Preview"}
          </button>
        </div>
        <p className="text-xs text-ink-faint">
          Nothing is saved until you click Save. A BOM whose name is already saved is skipped, so the same sheet can be imported again safely. Parts named &quot;… OLD&quot; are saved as Old.
        </p>

        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone="green">{preview.counts.new} new BOMs</Badge>
              <Badge tone="blue">{preview.counts.parts} parts</Badge>
              {preview.counts.saved > 0 && <Badge>{preview.counts.saved} already saved</Badge>}
              <span className="text-xs text-ink-faint">
                {preview.file} · {preview.sheet}
              </span>
            </div>
            {preview.warnings.length > 0 && (
              <div className="rounded-xl bg-accent-soft p-3 text-xs text-ink">
                <p className="mb-1 flex items-center gap-1.5 font-semibold text-accent">
                  <AlertTriangle className="size-3.5" /> {preview.warnings.length} to check
                </p>
                <ul className="list-disc space-y-0.5 pl-5">
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-line">
              <ul className="divide-y divide-line">
                {preview.boms.map((b) => (
                  <li key={b.row}>
                    <button type="button" onClick={() => setOpenRow(openRow === b.row ? null : b.row)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2/60">
                      {openRow === b.row ? <ChevronDown className="size-4 shrink-0 text-ink-faint" /> : <ChevronRight className="size-4 shrink-0 text-ink-faint" />}
                      <span className="w-8 shrink-0 text-sm font-bold text-ink-soft">{b.no ?? "–"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{b.name}</span>
                        {b.note && <span className="block truncate text-xs text-ink-faint">{b.note}</span>}
                      </span>
                      <span className="shrink-0 text-xs text-ink-faint">
                        {b.parts.length} parts{b.old ? ` (${b.old} old)` : ""} · {kg(b.weight)} kg
                      </span>
                      {b.saved ? <Badge>Saved {b.saved}</Badge> : <Badge tone="green">New</Badge>}
                    </button>
                    {openRow === b.row && (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-surface-2/60 text-ink-faint">
                            <th className="px-3 py-1.5 text-left font-semibold">Row</th>
                            <th className="px-3 py-1.5 text-left font-semibold">Part</th>
                            <th className="px-3 py-1.5 text-left font-semibold">Size</th>
                            <th className="px-3 py-1.5 text-right font-semibold">Qty</th>
                            <th className="px-3 py-1.5 text-right font-semibold">Weight</th>
                          </tr>
                        </thead>
                        <tbody>
                          {b.parts.map((p) => (
                            <tr key={p.row} className={`border-t border-line ${p.status === "old" ? "text-ink-faint" : "text-ink-soft"}`}>
                              <td className="px-3 py-1.5">{p.row}</td>
                              <td className="px-3 py-1.5">
                                {p.name} {p.status === "old" && <Badge>Old</Badge>}
                              </td>
                              <td className="px-3 py-1.5">{p.size ?? "—"}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums">{p.qty ?? "—"}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums">{kg(p.weight)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className={btn.secondary}>
            Cancel
          </button>
          {preview && (
            <button type="button" disabled={pending || !preview.counts.new} onClick={() => send("apply")} className={btn.primary}>
              {pending ? "Saving…" : preview.counts.new ? `Save ${preview.counts.new} BOM${preview.counts.new === 1 ? "" : "s"}` : "Nothing new"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
