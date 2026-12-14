"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { Badge, Card, btn, field, table } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { COMPANY } from "@/lib/company";

/** Sarvottam: Size and Weight columns, unit optional */
const SIZE_WEIGHT = !!COMPANY.productSizeWeight;

interface Preview {
  file: string;
  sheet: string;
  rowsRead: number;
  rows: { row: number; name: string; code: string | null; action: "new" | "update"; category: string; tracksStock: boolean; uom: string | null; size?: string | null; weight?: number | null; price: number; changes: { field: string; from: string | number | null; to: string | number }[] }[];
  unchanged: number;
  newCategories: { name: string; tracksStock: boolean }[];
  duplicates: { row: number; name: string; sameAs: string }[];
  issues: { row: number; name: string; message: string }[];
  counts: Record<string, number>;
}
interface Result {
  created: number;
  updated: number;
  unchanged: number;
  newCategories: number;
  duplicates: number;
  skipped: number;
  failed: { row: number; name: string; message: string }[];
}

const money = (n: number) => (n ? `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : <span className="text-ink-faint">₹0</span>);

/** Upload → preview (nothing saved) → save. Matching by Code or name; duplicates and problems are listed, not saved. */
export function ImportProducts() {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [update, setUpdate] = useState(true);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"new" | "update">("new");
  const [pending, start] = useTransition();

  const send = (mode: "preview" | "apply") =>
    start(async () => {
      if (!file) return;
      setError(null);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      fd.append("update", update ? "1" : "0");
      const res = await fetch("/api/v1/inventory/import", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? `Failed (${res.status})`);
      if (mode === "preview") {
        setPreview(data);
        setResult(null);
        setTab((data as Preview).rows.some((r) => r.action === "new") ? "new" : "update");
        return;
      }
      setResult(data);
      setPreview(null);
      setFile(null);
      if (ref.current) ref.current.value = "";
      router.refresh();
    });

  const fresh = preview?.rows.filter((r) => r.action === "new") ?? [];
  const changed = preview?.rows.filter((r) => r.action === "update") ?? [];
  const shown = tab === "new" ? fresh : changed;

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-ink-soft">
          <li>
            Use the master product sheet, or <b>Export to Excel</b> on the Products page, edit it and upload it back. Columns: <b>Product Name</b> (required), <b>Category</b> / Mapped Category, <b>UOM</b>, <b>Sale Price</b>; optional <b>Code</b>, <b>Minimum Stock</b>, <b>Maximum Stock</b>, <b>Critical Stock</b>, <b>Lead Time (days)</b>{SIZE_WEIGHT ? <>, <b>Size (MM)</b>, <b>Weight</b>. UOM can be left blank</> : null}.
          </li>
          <li>Products are matched by Code, otherwise by name (case, spaces and * / x are ignored). New names are added; for existing ones only filled-in cells change. A blank cell never clears a saved value.</li>
          <li>Check the preview, then save. Nothing is deleted.</li>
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
                setResult(null);
                setError(null);
              }}
              className={`${field.input} file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-ink`}
            />
          </label>
          <label className="flex items-center gap-2 pb-2.5 text-sm text-ink-soft">
            <input type="checkbox" checked={update} onChange={(e) => { setUpdate(e.target.checked); setPreview(null); }} className="size-4 accent-[var(--color-brand)]" />
            Update existing products
          </label>
          <button type="button" disabled={!file || pending} onClick={() => send("preview")} className={btn.secondary}>
            <FileSpreadsheet className="size-4" /> {pending && !preview ? "Reading…" : "Preview"}
          </button>
        </div>
        <div className="mt-3">
          <FormError message={error} />
        </div>
      </Card>

      {result && (
        <Card className="flex items-start gap-3 p-5">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand" />
          <div className="text-sm text-ink-soft">
            <div className="font-semibold text-ink">
              Saved: {result.created} added, {result.updated} updated{result.newCategories ? `, ${result.newCategories} new categor${result.newCategories === 1 ? "y" : "ies"}` : ""}.
            </div>
            {result.unchanged} already correct · {result.duplicates} duplicate row(s) and {result.skipped} row(s) with problems were not saved.
            {result.failed.length > 0 && <div className="mt-1 text-red-600">Not saved: {result.failed.map((f) => `row ${f.row} ${f.name} (${f.message})`).join("; ")}</div>}
            <div className="mt-2">
              <a href="/inventory/products" className="font-semibold text-brand hover:underline">
                Open All Products →
              </a>
            </div>
          </div>
        </Card>
      )}

      {preview && (
        <Card>
          <div className="flex flex-col gap-3 border-b border-line p-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="font-bold text-ink">
                {preview.file} · sheet &quot;{preview.sheet}&quot;
              </div>
              <div className="mt-1 text-sm text-ink-soft">
                {preview.rowsRead} rows read · <b className="text-ink">{fresh.length} new</b> · <b className="text-ink">{changed.length} to update</b> · {preview.unchanged} already correct
                {preview.duplicates.length > 0 && <> · <span className="text-accent">{preview.duplicates.length} duplicate(s) skipped</span></>}
                {preview.issues.length > 0 && <> · <span className="text-red-600">{preview.issues.length} with problems</span></>}
              </div>
              {fresh.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Object.entries(preview.counts).map(([cat, n]) => (
                    <Badge key={cat} tone="blue">
                      {cat}: {n}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            <button type="button" disabled={pending || !preview.rows.length} onClick={() => send("apply")} className={btn.primary}>
              <Upload className="size-4" /> {pending ? "Saving…" : `Save ${preview.rows.length} product(s)`}
            </button>
          </div>

          {preview.newCategories.length > 0 && (
            <div className="border-b border-line px-5 py-3 text-sm text-ink-soft">
              New categories to add:{" "}
              {preview.newCategories.map((c) => (
                <span key={c.name} className="mr-2 inline-flex items-center gap-1">
                  <b className="text-ink">{c.name}</b> {c.tracksStock ? <Badge tone="green">Keeps stock</Badge> : <Badge>No stock</Badge>}
                </span>
              ))}
            </div>
          )}

          {(preview.duplicates.length > 0 || preview.issues.length > 0) && (
            <div className="space-y-2 border-b border-line px-5 py-3 text-sm">
              {preview.duplicates.map((d) => (
                <div key={`d${d.row}`} className="text-accent">
                  Row {d.row}: <b>{d.name}</b> is the same product as {d.sameAs}, so it is skipped.
                </div>
              ))}
              {preview.issues.map((d) => (
                <div key={`i${d.row}`} className="text-red-600">
                  Row {d.row}: <b>{d.name}</b>: {d.message}
                </div>
              ))}
            </div>
          )}

          {preview.rows.length > 0 && (
            <>
              <div className="flex gap-1.5 px-5 pt-4">
                {(["new", "update"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTab(t)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${tab === t ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}
                  >
                    {t === "new" ? `New (${fresh.length})` : `Updates (${changed.length})`}
                  </button>
                ))}
              </div>
              <div className={`${table.wrap} max-h-[60dvh] overflow-y-auto`}>
                <table className={table.table}>
                  <thead className="sticky top-0">
                    <tr>
                      <th className={table.thNum}>Row</th>
                      <th className={table.th}>Product</th>
                      <th className={table.th}>Category</th>
                      <th className={table.th}>UOM</th>
                      {SIZE_WEIGHT && <th className={table.th}>Size (MM)</th>}
                      {SIZE_WEIGHT && <th className={table.thNum}>Weight</th>}
                      <th className={table.thNum}>Sale price</th>
                      {tab === "update" && <th className={table.th}>Changes</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.row} className={table.row}>
                        <td className={`${table.num} text-ink-faint!`}>{r.row}</td>
                        <td className={table.tdStrong}>
                          {r.name}
                          {r.code && <span className="font-normal text-ink-faint"> · {r.code}</span>}
                        </td>
                        <td className={table.td}>{r.category}</td>
                        <td className={table.td}>{r.uom ?? "—"}</td>
                        {SIZE_WEIGHT && <td className={table.td}>{r.size ?? "—"}</td>}
                        {SIZE_WEIGHT && <td className={table.num}>{r.weight ?? "—"}</td>}
                        <td className={table.num}>{money(r.price)}</td>
                        {tab === "update" && (
                          <td className={`${table.td} whitespace-normal`}>
                            {r.changes.map((c) => (
                              <div key={c.field}>
                                {c.field}: <span className="text-ink-faint line-through">{String(c.from ?? "—")}</span> → <b className="text-ink">{String(c.to)}</b>
                              </div>
                            ))}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
