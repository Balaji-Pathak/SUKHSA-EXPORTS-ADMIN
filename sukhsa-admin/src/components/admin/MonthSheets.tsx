"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileSpreadsheet, RefreshCw, Sheet, Upload } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn, table } from "@/components/ui/ui";
import { PreviewDetails, pendingCount, type Preview } from "@/components/admin/SheetsCenter";
import { confirmDialog } from "@/components/ui/dialogs";
import type { netPayroll } from "@/lib/payroll-summary";
import { openSheetHref } from "@/lib/sheet-link";
import { COMPANY } from "@/lib/company";

type Kind = "attendance-permanent" | "attendance-temporary" | "payroll";
type SyncKind = Kind | "payroll-summary" | "theka" | "production-cost";
type Link = { url: string; syncedAt: string } | null;
export type MonthSheetLinks = Record<Kind, Link>;

const when = (d: string) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

async function sheetsApi<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/v1/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Failed (${res.status})`);
  return data as T;
}

/** Create / update a month sheet in Google, and open it. */
function GoogleButtons({ kind, month, link, connected, onMsg, busy, setBusy, name = "Google Sheet", verb = "Create" }: { kind: SyncKind; month: string; link: Link; connected: boolean; onMsg: (m: { ok: boolean; text: string }) => void; busy: string | null; setBusy: (k: string | null) => void; /** what the buttons call the sheet */ name?: string; verb?: string }) {
  const router = useRouter();
  if (!connected) {
    return (
      <a href="/admin/sheets" className={btn.ghost} title="Connect the company Google account on Sheets & Export first">
        <Sheet className="size-4" /> Connect Google
      </a>
    );
  }
  const sync = async (force = false) => {
    setBusy(kind);
    try {
      const r = await sheetsApi<{ skipped: boolean; pending?: number; url: string }>({ action: "sync_month", kind, month, force });
      if (r.skipped) {
        onMsg({ ok: false, text: `The Google Sheet has ${r.pending} edited day(s) that aren't saved in the panel yet. Use “Pull edits” first (or Overwrite to discard them).` });
      } else {
        onMsg({ ok: true, text: link ? "Google Sheet updated." : "Google Sheet created and shared with Admins and the CEO." });
        window.open(openSheetHref(r.url), "_blank", "noopener");
      }
      router.refresh();
    } catch (e) {
      onMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <button type="button" disabled={!!busy} onClick={() => sync()} className={btn.secondary} title={link ? `Last updated ${when(link.syncedAt)}` : undefined}>
        <RefreshCw className={`size-4 ${busy === kind ? "animate-spin" : ""}`} /> {link ? "Update" : verb} {name}
      </button>
      {link && (
        <a href={openSheetHref(link.url)} target="_blank" rel="noreferrer" className={btn.secondary}>
          <ExternalLink className="size-4" /> Open{name === "Google Sheet" ? "" : ` ${name}`}
        </a>
      )}
      {link && kind.startsWith("attendance") && busy === null && (
        <button type="button" onClick={async () => (await confirmDialog({ title: "Overwrite the Google Sheet?", message: "It is rebuilt from the panel. Edits made in Google that were not pulled are discarded.", tone: "danger", confirmLabel: "Overwrite" })) && sync(true)} className={`${btn.ghost} text-xs`}>
          Overwrite
        </button>
      )}
    </>
  );
}

/** Payroll page: Excel / CSV / live Google Sheet of the month's payroll. */
export function PayrollSheetButtons({ month, category, link, connected }: { month: string; category?: string; link: Link; connected: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const q = `/api/v1/exports?kind=payroll&month=${month}${category ? `&category=${category}` : ""}`;
  return (
    <>
      <a href={`${q}&format=xlsx`} className={btn.secondary}>
        <FileSpreadsheet className="size-4" /> Excel
      </a>
      <a href={`${q}&format=csv`} className={btn.secondary}>
        <Download className="size-4" /> CSV
      </a>
      <GoogleButtons kind="payroll" month={month} link={link} connected={connected} onMsg={setMsg} busy={busy} setBusy={setBusy} />
      {msg && <span className={`basis-full text-right text-xs ${msg.ok ? "text-brand" : "text-red-600"}`}>{msg.text}</span>}
    </>
  );
}

/**
 * Payroll page: the summarized (net) payroll. "Net payroll" shows it on screen with Excel / CSV downloads;
 * the other button builds (or updates) its own Google Sheet, which then gets an Open button.
 */
export function NetPayrollButtons({ month, monthName, category, summary, link, connected }: { month: string; monthName: string; category?: string; summary: ReturnType<typeof netPayroll>; link: Link; connected: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const q = `/api/v1/exports?kind=net-payroll&month=${month}${category ? `&category=${category}` : ""}`;
  const t = summary.totals;
  const n = (v: number) => v.toLocaleString("en-IN");
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
        <FileSpreadsheet className="size-4" /> Net payroll
      </button>
      {connected && <GoogleButtons kind="payroll-summary" month={month} link={link} connected onMsg={setMsg} busy={busy} setBusy={setBusy} name="summarized sheet" verb="Build" />}
      {msg && <span className={`basis-full text-right text-xs ${msg.ok ? "text-brand" : "text-red-600"}`}>{msg.text}</span>}
      <Modal open={open} onClose={() => setOpen(false)} size="xl" title={`Net payroll of ${monthName}`} subtitle={`${category === "permanent" ? "Permanent staff" : category === "temporary" ? "Temporary staff" : "All staff"} · Final payment = Payment − Tea total − (ESI + PF) − Advance payment`}>
        <div className="max-h-[65dvh] overflow-auto">
          <table className={table.table}>
            <thead className="sticky top-0 bg-surface">
              <tr>
                <th className={table.thNum}>No.</th>
                <th className={table.th}>Worker name</th>
                {["Tea", "Rate", "Tea total", "Payment", "ESI + PF", "Advance payment", "Final payment"].map((h) => (
                  <th key={h} className={table.thNum}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((r) => (
                <tr key={r.no} className={table.row}>
                  <td className={table.num}>{r.no}</td>
                  <td className={table.tdStrong}>{r.name}</td>
                  <td className={table.num}>{r.tea}</td>
                  <td className={table.num}>{r.rate}</td>
                  <td className={table.num}>{n(r.teaTotal)}</td>
                  <td className={table.num}>{n(r.payment)}</td>
                  <td className={table.num}>{n(r.esiPf)}</td>
                  <td className={table.num}>₹{n(r.advance)}</td>
                  <td className={table.num}><b className="text-brand">{n(r.final)}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-surface-2/60">
                <td className={table.td} />
                <td className={table.tdStrong}>TOTAL</td>
                <td className={table.td} colSpan={2} />
                {[t.teaTotal, t.payment, t.esiPf].map((v, i) => (
                  <td key={i} className={table.num}><b>{n(v)}</b></td>
                ))}
                <td className={table.num}><b>₹{n(t.advance)}</b></td>
                <td className={table.num}><b className="text-brand">{n(t.final)}</b></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-3">
          <a href={`${q}&format=xlsx`} className={btn.secondary}>
            <FileSpreadsheet className="size-4" /> Excel
          </a>
          <a href={`${q}&format=csv`} className={btn.secondary}>
            <Download className="size-4" /> CSV
          </a>
        </div>
      </Modal>
    </>
  );
}

type OneSheet = { month: string; link: Link; connected: boolean };
/** Theka work page (Admin / CEO): the month's contract sheet in Google. */
export const ThekaSheetButtons = (p: OneSheet) => <OneSheetButtons kind="theka" {...p} />;
/** Production cost page (Admin / CEO, Sarvottam): the month's production cost sheet in Google. */
export const ProductionSheetButtons = (p: OneSheet) => <OneSheetButtons kind="production-cost" {...p} />;

/** Build / Update sheet + Open sheet. */
function OneSheetButtons({ kind, month, link, connected }: OneSheet & { kind: "theka" | "production-cost" }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      <GoogleButtons kind={kind} month={month} link={link} connected={connected} onMsg={setMsg} busy={busy} setBusy={setBusy} name="sheet" verb="Build" />
      {msg && <span className={`basis-full text-right text-xs ${msg.ok ? "text-brand" : "text-red-600"}`}>{msg.text}</span>}
    </>
  );
}

/** Attendance page: month sheets per company list (Excel, CSV, Google) + import an edited sheet. */
export function AttendanceSheets({ month, monthName, links, connected, frozen }: { month: string; monthName: string; links: MonthSheetLinks; connected: boolean; frozen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pull, setPull] = useState<{ category: "permanent" | "temporary"; preview: Preview } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<Preview | null>(null);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLInputElement>(null);

  const pullRun = (category: "permanent" | "temporary", mode: "preview" | "apply") =>
    start(async () => {
      setMsg(null);
      try {
        const r = await sheetsApi<Preview & { created?: number; updated?: number; skipped?: string[] }>({ action: "pull_month", category, month, mode });
        if (mode === "preview") {
          setPull({ category, preview: r });
          setFilePreview(null);
        } else {
          setPull(null);
          setMsg({ ok: true, text: `Saved from Google: ${r.created} new and ${r.updated} changed day(s)${r.skipped?.length ? `; skipped (payroll frozen): ${r.skipped.join(", ")}` : ""}. The sheet's totals were recalculated.` });
          router.refresh();
        }
      } catch (e) {
        setMsg({ ok: false, text: (e as Error).message });
      }
    });

  const fileRun = (mode: "preview" | "apply") =>
    file &&
    start(async () => {
      setMsg(null);
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await fetch("/api/v1/imports/attendance", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: data.error ?? `Failed (${res.status})` });
      if (mode === "preview") {
        setFilePreview(data);
        setPull(null);
        return;
      }
      setFilePreview(null);
      setFile(null);
      if (ref.current) ref.current.value = "";
      setMsg({ ok: true, text: `Saved: ${data.created} day(s) added, ${data.updated} changed, ${data.unchanged} already correct${data.skipped.length ? `. Skipped (payroll frozen): ${data.skipped.join(", ")}` : ""}.` });
      router.refresh();
    });

  const shown = pull?.preview ?? filePreview;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setMsg(null);
        }}
        className={btn.secondary}
      >
        <FileSpreadsheet className="size-4" /> Sheets
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="xl" title={`Attendance sheets · ${monthName}`} subtitle="Every day of every employee for the month, per company list. Download, open live in Google Sheets, or bring edits back.">
        <div className="space-y-5 px-6 py-5">
          {(["permanent", "temporary"] as const).map((c) => {
            const kind = `attendance-${c}` as const;
            const link = links[kind];
            return (
              <div key={c} className="rounded-xl border border-line p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <div className="font-semibold text-ink">{COMPANY.category[c]} · {monthName}</div>
                  <div className="text-xs text-ink-faint">{link ? `Google Sheet updated ${when(link.syncedAt)}` : connected ? "No Google Sheet yet" : "Google not connected"}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a href={`/api/v1/exports?kind=attendance&month=${month}&category=${c}&format=xlsx`} className={btn.secondary}>
                    <FileSpreadsheet className="size-4" /> Excel
                  </a>
                  <a href={`/api/v1/exports?kind=attendance&month=${month}&category=${c}&format=csv`} className={btn.secondary}>
                    <Download className="size-4" /> CSV
                  </a>
                  <GoogleButtons kind={kind} month={month} link={link} connected={connected} onMsg={setMsg} busy={busy} setBusy={setBusy} />
                  {link && (
                    <button type="button" disabled={pending || frozen} onClick={() => pullRun(c, "preview")} className={btn.secondary} title={frozen ? "This month's payroll is frozen" : "Read times edited in the Google Sheet"}>
                      <Download className="size-4" /> Pull edits
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <div className="rounded-xl border border-line p-4">
            <div className="mb-1 font-semibold text-ink">Import an edited file</div>
            <p className="mb-3 text-xs text-ink-soft">
              Upload the Excel / CSV above after editing (or a Google Sheet downloaded as Excel, or an employee&apos;s own sheet). You&apos;ll see every change first. Days are only added or updated, never deleted.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label className={`${btn.secondary} cursor-pointer`}>
                <Upload className="size-4" /> {file ? file.name : "Choose file (.xlsx or .csv)"}
                <input
                  ref={ref}
                  type="file"
                  accept=".xlsx,.csv"
                  className="sr-only"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setFilePreview(null);
                  }}
                />
              </label>
              <button type="button" disabled={!file || pending || frozen} onClick={() => fileRun("preview")} className={btn.primary}>
                {pending && !shown ? "Reading…" : "Preview changes"}
              </button>
            </div>
          </div>

          {msg && (
            <div className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm ${msg.ok ? "bg-brand-soft text-brand" : "bg-red-500/10 text-red-600"}`}>
              {msg.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />} {msg.text}
            </div>
          )}
          {frozen && <div className="text-xs text-ink-faint">{monthName} payroll is frozen, so its attendance can be downloaded and viewed but not changed.</div>}

          {shown && (
            <div className="rounded-xl border-2 border-brand/40">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm">
                <span className="text-ink-soft">
                  {pull ? `Edits in the ${pull.category} Google Sheet` : <b className="text-ink">{shown.file}</b>} · {shown.entries} day(s) read
                </span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending || pendingCount(shown) === 0}
                    onClick={() => (pull ? pullRun(pull.category, "apply") : fileRun("apply"))}
                    className={btn.primary}
                  >
                    {pending ? "Saving…" : pendingCount(shown) ? `Save ${pendingCount(shown)} change(s)` : "Nothing to change"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPull(null);
                      setFilePreview(null);
                    }}
                    className={btn.ghost}
                  >
                    Close
                  </button>
                </span>
              </div>
              <PreviewDetails preview={shown} />
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
