"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, ExternalLink, Pencil, Save, X } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { openSheetHref } from "@/lib/sheet-link";

interface Row {
  id: string;
  empCode: string;
  name: string;
  basicPay: number;
  fatherName: string;
}

/** One table to set every permanent employee's basic pay (minimum wages) and father's name, saved together. */
export function BasicPayEditor({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(() => Object.fromEntries(rows.map((r) => [r.id, { basicPay: String(r.basicPay || ""), fatherName: r.fatherName }])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const changed = useMemo(
    () => rows.filter((r) => Number(values[r.id].basicPay || 0) !== r.basicPay || values[r.id].fatherName.trim() !== r.fatherName),
    [rows, values],
  );
  const bad = rows.filter((r) => {
    const n = Number(values[r.id].basicPay || 0);
    return !Number.isFinite(n) || n < 0 || n > 1000000;
  });

  const save = () =>
    start(async () => {
      setMsg(null);
      const res = await fetch("/api/v1/employees/basics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: changed.map((r) => ({ employeeId: r.id, basicPay: Number(values[r.id].basicPay || 0), fatherName: values[r.id].fatherName.trim() })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg({ ok: false, text: data.error ?? `Failed (${res.status})` });
      setMsg({ ok: true, text: `Saved ${data.changed} employee(s). Payroll PF, ESI and in-hand are updated for every month that isn't sent for approval yet.` });
      setEditing(false);
      router.refresh();
    });

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setEditing(true)} className={btn.primary}>
          <Pencil className="size-4" /> Edit basic pay &amp; father&apos;s name
        </button>
        {msg && <span className={`flex items-center gap-1.5 text-sm ${msg.ok ? "text-brand" : "text-red-600"}`}>{msg.ok && <CheckCircle2 className="size-4" />} {msg.text}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border-2 border-brand/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-ink-soft">
          Type each permanent employee&apos;s <b className="text-ink">monthly basic pay</b> (minimum wages). Leave 0 for no PF / ESI.
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={pending || !changed.length || bad.length > 0} onClick={save} className={btn.primary}>
            <Save className="size-4" /> {pending ? "Saving…" : changed.length ? `Save ${changed.length} change(s)` : "No changes"}
          </button>
          <button type="button" disabled={pending} onClick={() => setEditing(false)} className={btn.ghost}>
            <X className="size-4" /> Cancel
          </button>
        </div>
      </div>
      {msg && !msg.ok && <div className="rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-600">{msg.text}</div>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-faint">
              <th className="px-2 py-1.5">Employee</th>
              <th className="px-2 py-1.5">Basic pay / month (₹)</th>
              <th className="px-2 py-1.5">Father&apos;s name</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = values[r.id];
              const dirty = Number(v.basicPay || 0) !== r.basicPay || v.fatherName.trim() !== r.fatherName;
              return (
                <tr key={r.id} className={dirty ? "bg-brand-soft/50" : ""}>
                  <td className="px-2 py-1 font-medium text-ink">
                    {r.empCode} · {r.name}
                  </td>
                  <td className="px-2 py-1">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      inputMode="decimal"
                      value={v.basicPay}
                      placeholder="0"
                      onChange={(e) => setValues((s) => ({ ...s, [r.id]: { ...s[r.id], basicPay: e.target.value } }))}
                      className={`${field.input} max-w-[160px]`}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <input
                      value={v.fatherName}
                      onChange={(e) => setValues((s) => ({ ...s, [r.id]: { ...s[r.id], fatherName: e.target.value } }))}
                      className={field.input}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface Change {
  employeeId: string;
  empCode: string;
  name: string;
  basicFrom: number;
  basicTo: number;
  fatherFrom: string;
  fatherTo: string;
}

/** Read basic pay / father's name typed into the Permanent master Google Sheet ("Employees" tab). */
export function PullBasicsFromGoogle({ url }: { url: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<{ changes: Change[]; issues: string[] } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const call = async (mode: "preview" | "apply") => {
    const res = await fetch("/api/v1/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "pull_basics", mode }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `Failed (${res.status})`);
    return data;
  };
  const run = (mode: "preview" | "apply") =>
    start(async () => {
      setMsg(null);
      try {
        const d = await call(mode);
        if (mode === "preview") {
          setPreview(d);
          if (!d.changes.length && !d.issues.length) setMsg({ ok: true, text: "The Google sheet matches the panel. Nothing to pull." });
        } else {
          setPreview(null);
          setMsg({ ok: true, text: `Saved ${d.changed} employee(s) from Google. The master sheet was refreshed.` });
          router.refresh();
        }
      } catch (e) {
        setMsg({ ok: false, text: (e as Error).message });
      }
    });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <a href={openSheetHref(url)} target="_blank" rel="noreferrer" className={btn.secondary}>
          <ExternalLink className="size-4" /> Open Permanent master sheet
        </a>
        <button type="button" disabled={pending} onClick={() => run("preview")} className={btn.secondary}>
          <Download className="size-4" /> {pending && !preview ? "Reading…" : "Pull basic pay from Google"}
        </button>
      </div>
      {msg && <div className={`rounded-xl px-3 py-2 text-sm ${msg.ok ? "bg-brand-soft text-brand" : "bg-red-500/10 text-red-600"}`}>{msg.text}</div>}
      {preview && (preview.changes.length > 0 || preview.issues.length > 0) && (
        <div className="rounded-xl border border-line">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2 text-sm">
            <span className="text-ink-soft">{preview.changes.length} change(s) found in the Google sheet&apos;s Employees tab</span>
            <span className="flex gap-2">
              <button type="button" disabled={pending || !preview.changes.length} onClick={() => run("apply")} className={btn.primary}>
                {pending ? "Saving…" : `Save ${preview.changes.length} change(s)`}
              </button>
              <button type="button" onClick={() => setPreview(null)} className={btn.ghost}>Close</button>
            </span>
          </div>
          <ul className="divide-y divide-line text-sm">
            {preview.changes.map((c) => (
              <li key={c.employeeId} className="px-3 py-2">
                <b className="text-ink">{c.empCode} · {c.name}</b>
                {c.basicFrom !== c.basicTo && (
                  <span className="ml-2 font-mono text-xs text-ink-soft">
                    basic <s className="text-red-600">₹{c.basicFrom}</s> → <b className="text-ink">₹{c.basicTo}</b>
                  </span>
                )}
                {c.fatherFrom !== c.fatherTo && (
                  <span className="ml-2 text-xs text-ink-soft">
                    father: <s className="text-red-600">{c.fatherFrom || "—"}</s> → <b className="text-ink">{c.fatherTo || "—"}</b>
                  </span>
                )}
              </li>
            ))}
          </ul>
          {preview.issues.length > 0 && <ul className="border-t border-line px-3 py-2 text-xs text-accent">{preview.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
        </div>
      )}
    </div>
  );
}
