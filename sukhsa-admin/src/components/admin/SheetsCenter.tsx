"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileUp,
  Link2,
  Link2Off,
  RefreshCw,
  Share2,
  Upload,
} from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { monthLabel } from "@/lib/dates";
import { confirmDialog } from "@/components/ui/dialogs";
import { openSheetHref } from "@/lib/sheet-link";
import { COMPANY } from "@/lib/company";

interface Emp {
  id: string;
  empCode: string;
  name: string;
  active: boolean;
  category: "permanent" | "temporary";
  hasData: boolean;
  url: string | null;
  syncedAt: string | null;
}
interface Props {
  months: string[];
  employees: Emp[];
  google: { connected: boolean; email?: string; connectedAt?: string; problem?: string | null };
  masters: Partial<Record<"permanent" | "temporary", { id: string; url: string; syncedAt: string }>>;
  notice: { kind: "ok" | "error"; text: string } | null;
}

export type Preview = {
  file: string;
  sheetsRead: number;
  rowsRead: number;
  entries: number;
  groups: { employeeId: string; empCode: string; name: string; month: string; label: string; days: number; newDays: number; changedDays: number; sameDays: number; blocked: string | null; changes: { date: string; from: string | null; to: string }[] }[];
  issues: { where: string; message: string }[];
};
export const pendingCount = (p: Preview) => p.groups.filter((g) => !g.blocked).reduce((s, g) => s + g.newDays + g.changedDays, 0);

/** What an import would change: per employee + month, expandable to each day; plus rows that could not be read. */
export function PreviewDetails({ preview }: { preview: Preview }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {preview.groups.length > 0 && (
        <ul className="divide-y divide-line">
          {preview.groups.map((g) => {
            const k = `${g.employeeId}|${g.month}`;
            return (
              <li key={k} className="px-4 py-2.5 text-sm">
                <button type="button" onClick={() => setOpen(open === k ? null : k)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left">
                  <ChevronDown className={`size-4 text-ink-faint transition ${open === k ? "rotate-180" : ""}`} />
                  <span className="font-semibold text-ink">{g.empCode} · {g.name}</span>
                  <span className="text-ink-soft">{g.label}</span>
                  {g.blocked ? (
                    <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold text-red-600">Skipped: {g.blocked}</span>
                  ) : (
                    <span className="text-xs text-ink-soft">
                      <b className="text-brand">{g.newDays} new</b> · <b className="text-accent">{g.changedDays} changed</b> · {g.sameDays} unchanged
                    </span>
                  )}
                </button>
                {open === k && g.changes.length > 0 && (
                  <ul className="mt-2 space-y-1 pl-7 text-xs">
                    {g.changes.map((c) => (
                      <li key={c.date} className="font-mono text-ink-soft">
                        {c.date}: {c.from ? <><s className="text-red-600">{c.from}</s> → </> : <span className="text-brand">new </span>}
                        <b className="text-ink">{c.to}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {preview.issues.length > 0 && (
        <div className="border-t border-line px-4 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-accent"><AlertTriangle className="size-4" /> {preview.issues.length} row(s) need attention (not imported)</div>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-ink-soft">
            {preview.issues.map((i, n) => (
              <li key={n}><b className="text-ink">{i.where}:</b> {i.message}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

const when = (d?: string | null) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never");

async function post<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/v1/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Failed (${res.status})`);
  return data as T;
}

function Section({ icon: Icon, title, subtitle, children }: { icon: typeof Download; title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface shadow-soft">
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <Icon className="size-5" />
        </span>
        <div>
          <h2 className="font-bold text-ink">{title}</h2>
          <p className="text-sm text-ink-soft">{subtitle}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function SheetsCenter({ months, employees, google, masters, notice }: Props) {
  const router = useRouter();
  const withData = employees.filter((e) => e.hasData);

  // ---------- downloads ----------
  const [megaCat, setMegaCat] = useState("");
  const [megaMonth, setMegaMonth] = useState("");
  const [empId, setEmpId] = useState(withData[0]?.id ?? employees[0]?.id ?? "");
  const [empMonth, setEmpMonth] = useState("");
  const q = (o: Record<string, string>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
  const megaHref = (format: string) => `/api/v1/exports?${q({ kind: "mega", category: megaCat, month: format === "csv" ? megaMonth || months[0] : megaMonth, format })}`;
  const empHref = (format: string) => `/api/v1/exports?${q({ kind: "employee", employeeId: empId, month: empMonth, format })}`;

  // ---------- import ----------
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [imported, setImported] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, startImport] = useTransition();

  const sendFile = (mode: "preview" | "apply") => {
    if (!file) return;
    setImportError(null);
    startImport(async () => {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);
      const res = await fetch("/api/v1/imports/attendance", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setImportError(data.error ?? `Failed (${res.status})`);
        return;
      }
      if (mode === "preview") {
        setPreview(data);
        setImported(null);
      } else {
        setImported(`Saved: ${data.created} day(s) added, ${data.updated} changed, ${data.unchanged} already correct${data.skipped.length ? `. Skipped (payroll frozen): ${data.skipped.join(", ")}` : ""}.`);
        setPreview(null);
        setFile(null);
        if (fileRef.current) fileRef.current.value = "";
        router.refresh();
      }
    });
  };
  const toImport = preview ? pendingCount(preview) : 0;

  // ---------- google ----------
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [gError, setGError] = useState<string | null>(null);
  const [gDone, setGDone] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  /** Edits found in one employee's Google Sheet, waiting for "Save" */
  const [pull, setPull] = useState<{ emp: Emp; preview: Preview } | null>(null);
  /** Sheets that were not rebuilt because someone edited them in Google and the edits aren't saved yet */
  const [held, setHeld] = useState<{ id: string; empCode: string; pending: number }[]>([]);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setGError(null);
    setGDone(null);
    try {
      await fn();
      if (ok) setGDone(ok);
      router.refresh();
    } catch (e) {
      setGError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  type SyncResult = { skipped?: boolean; pending?: number; empCode?: string };
  const syncEverything = () =>
    run("all", async () => {
      const targets: { label: string; id?: string; body: unknown }[] = [
        { label: "Permanent master sheet", body: { action: "sync_master", category: "permanent" } },
        { label: "Temporary master sheet", body: { action: "sync_master", category: "temporary" } },
        ...withData.map((e) => ({ label: `${e.empCode} ${e.name}`, id: e.id, body: { action: "sync_employee", employeeId: e.id } })),
        { label: "access (Admins and CEO only)", body: { action: "share_all" } },
      ];
      const kept: typeof held = [];
      let masterHeld = 0;
      try {
        for (let i = 0; i < targets.length; i++) {
          setProgress({ done: i, total: targets.length, label: targets[i].label });
          const r = await post<SyncResult>(targets[i].body);
          if (r.skipped && targets[i].id) kept.push({ id: targets[i].id!, empCode: r.empCode ?? "", pending: r.pending ?? 0 });
          if (r.skipped && !targets[i].id) masterHeld = r.pending ?? 0;
        }
      } finally {
        setProgress(null);
        setHeld(kept);
      }
      const notDone = kept.length + (masterHeld ? 1 : 0);
      setGDone(
        notDone
          ? `Updated ${targets.length - 1 - notDone} sheet(s). Not updated because they have edits made in Google: ${[
              ...(masterHeld ? [`Permanent master (${masterHeld} basic pay change(s): pull them in Employees → Basic pay)`] : []),
              ...(kept.length ? [`${kept.length} employee sheet(s) (below)`] : []),
            ].join(", ")}.`
          : `All ${targets.length - 1} sheets are up to date, and only Admins / CEO can open them.`,
      );
    });

  const syncOne = (e: Emp, force = false) =>
    run(e.id, async () => {
      const r = await post<SyncResult>({ action: "sync_employee", employeeId: e.id, force });
      setHeld((h) => h.filter((x) => x.id !== e.id));
      if (r.skipped) {
        setHeld((h) => [...h, { id: e.id, empCode: e.empCode, pending: r.pending ?? 0 }]);
        setGDone(null);
        throw new Error(`${e.empCode}'s Google Sheet has ${r.pending} edited day(s) that aren't saved yet. Use “Pull edits” to save them, or “Overwrite” to discard them.`);
      }
      setGDone(`${e.empCode} sheet ${force ? "rebuilt (Google edits discarded)" : "updated"}.`);
    });

  const pullPreview = (e: Emp) =>
    run(`pull-${e.id}`, async () => {
      const p = await post<Preview>({ action: "pull_employee", employeeId: e.id, mode: "preview" });
      setPull({ emp: e, preview: p });
    });

  const pullApply = () => {
    if (!pull) return;
    const e = pull.emp;
    return run(`pull-${e.id}`, async () => {
      const r = await post<{ created: number; updated: number; unchanged: number; skipped: string[] }>({ action: "pull_employee", employeeId: e.id, mode: "apply" });
      setPull(null);
      setHeld((h) => h.filter((x) => x.id !== e.id));
      setGDone(`${e.empCode}: saved ${r.created} new and ${r.updated} changed day(s) from Google${r.skipped.length ? ` (skipped, payroll frozen: ${r.skipped.join(", ")})` : ""}. The sheet's totals were recalculated.`);
    });
  };

  const visible = useMemo(() => (showAll ? employees : withData), [showAll, employees, withData]);

  return (
    <div className="space-y-6">
      {notice && (
        <div className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-sm ${notice.kind === "ok" ? "bg-brand-soft text-brand" : "bg-red-500/10 text-red-600"}`}>
          {notice.kind === "ok" ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />} {notice.text}
        </div>
      )}

      {/* 1. Download */}
      <Section icon={Download} title="Download Excel or CSV" subtitle="Works any time, no Google account needed. Excel has a tab per month; CSV is one month.">
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-line p-4">
            <div>
              <div className="font-semibold text-ink">Mega sheet: all employees</div>
              <p className="text-xs text-ink-soft">Per employee: days, working hours, P, overtime, Theka, normal H, net payable hours and ₹, with totals. Plus an Employees tab.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className={field.label}>Company list</span>
                <select value={megaCat} onChange={(e) => setMegaCat(e.target.value)} className={field.input}>
                  <option value="">All employees</option>
                  <option value="permanent">{COMPANY.category.permanent}</option>
                  <option value="temporary">{COMPANY.category.temporary}</option>
                </select>
              </label>
              <label>
                <span className={field.label}>Month</span>
                <select value={megaMonth} onChange={(e) => setMegaMonth(e.target.value)} className={field.input}>
                  <option value="">All months (Excel)</option>
                  {months.map((m) => (
                    <option key={m} value={m}>{monthLabel(m)}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={megaHref("xlsx")} className={btn.primary}><FileSpreadsheet className="size-4" /> Excel (.xlsx)</a>
              <a href={megaHref("csv")} className={btn.secondary}><Download className="size-4" /> CSV · {monthLabel(megaMonth || months[0])}</a>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-line p-4">
            <div>
              <div className="font-semibold text-ink">Individual sheet: one employee</div>
              <p className="text-xs text-ink-soft">Summary of every month + a tab per month with each day (In, Out, Away, Working, P, OT, H, ₹) and TOTAL → Less Theka → NET PAYABLE.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className={field.label}>Employee</span>
                <select value={empId} onChange={(e) => setEmpId(e.target.value)} className={field.input}>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.empCode} · {e.name}{e.hasData ? "" : " (no attendance)"}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className={field.label}>Month</span>
                <select value={empMonth} onChange={(e) => setEmpMonth(e.target.value)} className={field.input}>
                  <option value="">All months</option>
                  {months.map((m) => (
                    <option key={m} value={m}>{monthLabel(m)}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={empHref("xlsx")} className={btn.primary}><FileSpreadsheet className="size-4" /> Excel (.xlsx)</a>
              <a href={empHref("csv")} className={btn.secondary}><Download className="size-4" /> CSV ({empMonth ? monthLabel(empMonth) : "latest month"})</a>
            </div>
          </div>
        </div>
      </Section>

      {/* 2. Import */}
      <Section icon={FileUp} title="Import from Excel or CSV" subtitle="Upload a sheet you edited. You'll see exactly what changes before anything is saved.">
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
            <li>Use an <b className="text-ink">individual sheet</b> downloaded above (or from Google Sheets: File → Download → Microsoft Excel), or the <a href="/api/v1/imports/template" className="font-semibold text-brand underline">import template</a> for many employees at once.</li>
            <li>Change In / Out / Away times, or add missing days. Leave In Time empty for absent days.</li>
            <li>Upload it, check the preview, then save. Days are only added or updated, never deleted. Months with frozen payroll are skipped.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <label className={`${btn.secondary} cursor-pointer`}>
              <Upload className="size-4" /> {file ? file.name : "Choose file (.xlsx or .csv)"}
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.csv"
                className="sr-only"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                  setImported(null);
                  setImportError(null);
                }}
              />
            </label>
            <button type="button" disabled={!file || importing} onClick={() => sendFile("preview")} className={btn.primary}>
              {importing && !preview ? "Reading…" : "Preview changes"}
            </button>
          </div>
          {importError && <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-600">{importError}</div>}
          {imported && <div className="flex items-center gap-2 rounded-xl bg-brand-soft px-3 py-2.5 text-sm text-brand"><CheckCircle2 className="size-4" /> {imported}</div>}

          {preview && (
            <div className="space-y-3 rounded-xl border border-line">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm">
                <span className="text-ink-soft">
                  <b className="text-ink">{preview.file}</b> · {preview.sheetsRead} tab(s) · {preview.entries} day(s) read
                </span>
                <button type="button" disabled={importing || toImport === 0} onClick={() => sendFile("apply")} className={btn.primary}>
                  {importing ? "Saving…" : toImport ? `Save ${toImport} change(s)` : "Nothing to change"}
                </button>
              </div>
              <PreviewDetails preview={preview} />
            </div>
          )}
        </div>
      </Section>

      {/* 3. Google Sheets */}
      <Section icon={FileSpreadsheet} title="Google Sheets" subtitle="Live sheets in the company's Google Drive: master sheets per company list + one sheet per employee.">
        {!google.connected ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-soft">
              Connect the <b className="text-ink">company</b> Google account{COMPANY.googleAccountHint ? ` (for example ${COMPANY.googleAccountHint})` : ""}. The app can only see and edit the spreadsheets it creates, not the rest of your Drive.
            </p>
            <a href="/api/google/connect" className={btn.primary}><Link2 className="size-4" /> Connect Google account</a>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 px-4 py-3 text-sm">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <CheckCircle2 className="size-4 shrink-0 text-brand" /> Connected as <b className="break-all text-ink">{google.email}</b> <span className="text-ink-faint">since {when(google.connectedAt)}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!!busy} onClick={syncEverything} className={btn.primary}>
                  <RefreshCw className={`size-4 ${busy === "all" ? "animate-spin" : ""}`} /> Sync everything
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  title="Every active Admin and the CEO can edit every sheet; anyone else (old admins, supervisors, link sharing) is removed"
                  onClick={() =>
                    run("share", async () => {
                      const r = await post<{ sheets: number; added: number; removed: number }>({ action: "share_all" });
                      setGDone(`Access checked on ${r.sheets} sheet(s): ${r.added} added, ${r.removed} removed. Only Admins and the CEO can open them.`);
                    })
                  }
                  className={btn.secondary}
                >
                  <Share2 className="size-4" /> Admins-only access
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={async () => (await confirmDialog({ title: "Disconnect the Google account?", message: "The sheets stay in Drive, but they won't be updated until you connect again.", tone: "danger", confirmLabel: "Disconnect" })) && run("disc", () => post({ action: "disconnect" }))}
                  className={btn.ghost}
                >
                  <Link2Off className="size-3.5" /> Disconnect
                </button>
              </div>
            </div>
            {google.problem && <div className="flex items-start gap-2 rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-600"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {google.problem} <a href="/api/google/connect" className="font-semibold underline">Reconnect</a></div>}
            {progress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-ink-soft"><span>Updating {progress.label}…</span><span>{progress.done + 1} / {progress.total}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${((progress.done + 1) / progress.total) * 100}%` }} /></div>
              </div>
            )}
            {gError && <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-600">{gError}</div>}
            {gDone && <div className="flex items-center gap-2 rounded-xl bg-brand-soft px-3 py-2.5 text-sm text-brand"><CheckCircle2 className="size-4" /> {gDone}</div>}

            <div className="rounded-xl border border-line px-4 py-3 text-sm text-ink-soft">
              <div className="mb-1 font-semibold text-ink">How editing works</div>
              <ul className="list-disc space-y-0.5 pl-5 text-xs">
                <li>Only active <b className="text-ink">Admins and the CEO</b> can open the sheets (Google sign-in with their own Gmail). Supervisors and anyone else cannot.</li>
                <li>In an employee&apos;s sheet you may change <b className="text-ink">Date, In Time, Out Time and Away (mins)</b>, or fill an empty day. Totals and ₹ are recalculated by the panel.</li>
                <li>Then click <b className="text-ink">Pull edits</b> next to that employee: you&apos;ll see each changed day before saving. Edits are never overwritten by a sync until they are pulled or you choose Overwrite.</li>
                <li>Master sheets are summaries: change times in the employee&apos;s sheet, not there.</li>
              </ul>
            </div>

            {held.length > 0 && (
              <div className="rounded-xl bg-accent/10 px-4 py-3 text-sm text-ink">
                <div className="flex items-center gap-1.5 font-semibold text-accent"><AlertTriangle className="size-4" /> Not updated: these sheets have edits made in Google</div>
                <div className="mt-1 text-xs text-ink-soft">{held.map((h) => `${h.empCode} (${h.pending} day${h.pending === 1 ? "" : "s"})`).join(" · ")}. Use “Pull edits” on each one below.</div>
              </div>
            )}

            {pull && (
              <div className="rounded-xl border-2 border-brand/40">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm">
                  <span className="text-ink-soft">
                    Edits in <b className="text-ink">{pull.emp.empCode} · {pull.emp.name}</b>&apos;s Google Sheet · {pull.preview.entries} day(s) read
                  </span>
                  <span className="flex gap-2">
                    <button type="button" disabled={!!busy || pendingCount(pull.preview) === 0} onClick={pullApply} className={btn.primary}>
                      {busy === `pull-${pull.emp.id}` ? "Saving…" : pendingCount(pull.preview) ? `Save ${pendingCount(pull.preview)} change(s)` : "No edits to save"}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => setPull(null)} className={btn.ghost}>Close</button>
                  </span>
                </div>
                <PreviewDetails preview={pull.preview} />
              </div>
            )}

            <div>
              <h3 className="mb-2 text-sm font-bold text-ink">Master sheets</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {(["permanent", "temporary"] as const).map((c) => {
                  const m = masters[c];
                  return (
                    <div key={c} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-ink">{COMPANY.category[c]}</div>
                        <div className="text-xs text-ink-faint">{m ? `Updated ${when(m.syncedAt)}` : "Not created yet"}</div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {m && <a href={openSheetHref(m.url)} target="_blank" rel="noreferrer" className={btn.secondary}><ExternalLink className="size-4" /> Open</a>}
                        <button type="button" disabled={!!busy} onClick={() =>
                            run(c, async () => {
                              const r = await post<SyncResult>({ action: "sync_master", category: c });
                              if (r.skipped) throw new Error(`The Permanent master sheet has ${r.pending} basic pay change(s) typed in Google. Pull them in Employees → Basic pay first, so they aren't overwritten.`);
                              setGDone(`${c === "permanent" ? "Permanent" : "Temporary"} master sheet updated.`);
                            })
                          } className={btn.secondary}>
                          <RefreshCw className={`size-4 ${busy === c ? "animate-spin" : ""}`} /> {m ? "Update" : "Create"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">Individual sheets</h3>
                <button type="button" onClick={() => setShowAll((s) => !s)} className="text-xs font-semibold text-brand">
                  {showAll ? "Only employees with attendance" : `Show all ${employees.length} employees`}
                </button>
              </div>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {visible.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="font-semibold text-ink">{e.empCode} · {e.name}</span>
                      <span className="ml-2 text-xs text-ink-faint">{e.url ? `updated ${when(e.syncedAt)}` : e.hasData ? "no sheet yet" : "no attendance yet"}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {e.url && <a href={openSheetHref(e.url)} target="_blank" rel="noreferrer" className={btn.ghost}><ExternalLink className="size-3.5" /> Open</a>}
                      {e.url && (
                        <button type="button" disabled={!!busy} onClick={() => pullPreview(e)} className={btn.ghost} title="Read times edited in the Google Sheet and save them here">
                          <Download className={`size-3.5 ${busy === `pull-${e.id}` ? "animate-pulse" : ""}`} /> Pull edits
                        </button>
                      )}
                      <button type="button" disabled={!!busy} onClick={() => syncOne(e)} className={btn.ghost}>
                        <RefreshCw className={`size-3.5 ${busy === e.id ? "animate-spin" : ""}`} /> {e.url ? "Update" : "Create"}
                      </button>
                      {held.some((h) => h.id === e.id) && (
                        <button type="button" disabled={!!busy} onClick={async () => (await confirmDialog({ title: `Overwrite ${e.empCode}'s sheet?`, message: "It is rebuilt from the panel and the edits made in Google are discarded.", tone: "danger", confirmLabel: "Overwrite" })) && syncOne(e, true)} className={`${btn.ghost} text-red-600`}>
                          Overwrite
                        </button>
                      )}
                    </span>
                  </li>
                ))}
                {visible.length === 0 && <li className="px-4 py-3 text-sm text-ink-soft">No employees with attendance yet.</li>}
              </ul>
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
