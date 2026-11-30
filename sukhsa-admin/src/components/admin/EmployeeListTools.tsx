"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn } from "@/components/ui/ui";
import { openSheetHref } from "@/lib/sheet-link";

interface Preview {
  file: string;
  rowsRead: number;
  rows: { empCode: string; name: string; action: "new" | "update"; changes: { field: string; from: unknown; to: unknown }[] }[];
  unchanged: number;
  issues: { where: string; message: string }[];
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : v === true ? "Active" : v === false ? "Inactive" : String(v));

/** Employee list: download (Excel / CSV), import an edited list, and links to the Google master sheets. */
export function EmployeeListTools({ category, google }: { category?: string; google: { label: string; url: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);
  const q = category ? `&category=${category}` : "";

  const send = (mode: "preview" | "apply") =>
    file &&
    start(async () => {
      setMsg(null);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await fetch("/api/v1/imports/employees", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: data.error ?? `Failed (${res.status})` });
      if (mode === "preview") return setPreview(data);
      setPreview(null);
      setFile(null);
      if (ref.current) ref.current.value = "";
      setMsg({ ok: !data.failed?.length, text: `Saved: ${data.created} added, ${data.updated} updated, ${data.unchanged} already correct.${data.failed?.length ? ` ${data.failed.length} failed: ${data.failed.map((f: { message: string }) => f.message).join("; ")}` : ""}` });
      router.refresh();
    });

  return (
    <>
      <a href={`/api/v1/exports?kind=employees&format=xlsx${q}`} className={btn.secondary}>
        <FileSpreadsheet className="size-4" /> Excel
      </a>
      <a href={`/api/v1/exports?kind=employees&format=csv${q}`} className={btn.secondary}>
        <Download className="size-4" /> CSV
      </a>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setMsg(null);
        }}
        className={btn.secondary}
      >
        <Upload className="size-4" /> Import
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="xl" title="Import employee list" subtitle="Upload an edited list. You'll see every change before anything is saved.">
        <div className="space-y-4 px-6 py-5">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
            <li>Download the list (Excel or CSV), or open it in Google Sheets and use File → Download → Microsoft Excel.</li>
            <li>Edit names, department, category, hourly rate, break, basic pay, father&apos;s name or status, or add new rows with a new Employee ID.</li>
            <li>Upload it here, check the preview, then save. Employees are only added or updated, never deleted.</li>
          </ol>
          {google.length > 0 && (
            <div className="flex flex-wrap gap-2 text-sm">
              {google.map((g) => (
                <a key={g.url} href={openSheetHref(g.url)} target="_blank" rel="noreferrer" className={btn.ghost}>
                  <ExternalLink className="size-3.5" /> {g.label}
                </a>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className={`${btn.secondary} cursor-pointer`}>
              <Upload className="size-4" /> {file ? file.name : "Choose file (.xlsx or .csv)"}
              <input
                ref={ref}
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                  setMsg(null);
                }}
              />
            </label>
            <button type="button" disabled={!file || pending} onClick={() => send("preview")} className={btn.primary}>
              {pending && !preview ? "Reading…" : "Preview changes"}
            </button>
          </div>
          {msg && (
            <div className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm ${msg.ok ? "bg-brand-soft text-brand" : "bg-red-500/10 text-red-600"}`}>
              {msg.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />} {msg.text}
            </div>
          )}
          {preview && (
            <div className="rounded-xl border border-line">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-sm">
                <span className="text-ink-soft">
                  {preview.rowsRead} row(s) read · <b className="text-brand">{preview.rows.filter((r) => r.action === "new").length} new</b> ·{" "}
                  <b className="text-accent">{preview.rows.filter((r) => r.action === "update").length} changed</b> · {preview.unchanged} unchanged
                </span>
                <button type="button" disabled={pending || !preview.rows.length} onClick={() => send("apply")} className={btn.primary}>
                  {pending ? "Saving…" : preview.rows.length ? `Save ${preview.rows.length} employee(s)` : "Nothing to change"}
                </button>
              </div>
              <ul className="max-h-72 divide-y divide-line overflow-y-auto text-sm">
                {preview.rows.map((r) => (
                  <li key={r.empCode} className="px-4 py-2">
                    <span className="font-semibold text-ink">{r.empCode} · {r.name}</span>{" "}
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${r.action === "new" ? "bg-brand-soft text-brand" : "bg-accent-soft text-accent"}`}>{r.action === "new" ? "New" : "Update"}</span>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-soft">
                      {r.changes.map((c) => (
                        <span key={c.field}>
                          {c.field}: {r.action === "update" && <><s className="text-red-600">{show(c.from)}</s> → </>}
                          <b className="text-ink">{show(c.to)}</b>
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              {preview.issues.length > 0 && (
                <div className="border-t border-line px-4 py-3">
                  <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-accent"><AlertTriangle className="size-4" /> {preview.issues.length} row(s) not imported</div>
                  <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs text-ink-soft">
                    {preview.issues.map((i, n) => (
                      <li key={n}><b className="text-ink">{i.where}:</b> {i.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
