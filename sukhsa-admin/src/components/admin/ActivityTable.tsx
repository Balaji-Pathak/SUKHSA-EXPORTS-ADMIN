"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { History, Trash2 } from "lucide-react";
import { EmptyState, btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { actionLabel } from "@/lib/audit-labels";

export interface ActivityRow {
  id: string;
  action: string;
  entityId: string;
  at: string;
  actor: string;
  reason: string | null;
  changes: { key: string; from: string; to: string }[];
}

/** Person filter for the activity log (keeps the area filter, goes back to page 1). */
export function PersonFilter({ actors, value }: { actors: string[]; value: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  return (
    <select
      value={value}
      onChange={(e) => {
        const q = new URLSearchParams(sp.toString());
        q.delete("page");
        if (e.target.value) q.set("who", e.target.value);
        else q.delete("who");
        router.push(`/admin/activity${q.size ? `?${q}` : ""}`);
      }}
      className={`${field.input.replace("w-full", "")} w-64 py-1.5`}
      aria-label="Filter by person"
    >
      <option value="">Everyone</option>
      {actors.map((a) => (
        <option key={a} value={a}>{a}</option>
      ))}
    </select>
  );
}

/** One page of the activity log. The CEO can tick entries and delete them permanently. */
export function ActivityTable({ rows, canDelete }: { rows: ActivityRow[]; canDelete: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pending, run] = useTransition();
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const remove = async (ids: string[]) => {
    const ok = await confirmDialog({
      title: ids.length === 1 ? "Delete this entry permanently?" : `Delete ${ids.length} entries permanently?`,
      message: "They are removed from the activity log for good and can't be brought back.",
      tone: "danger",
      confirmLabel: "Delete permanently",
    });
    if (!ok) return;
    run(async () => {
      try {
        const r = await api<{ deleted: number }>("/api/v1/audit", { method: "DELETE", body: { ids } });
        setPicked(new Set());
        toast(`${r.deleted} ${r.deleted === 1 ? "entry" : "entries"} deleted`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };

  if (!rows.length) return <EmptyState icon={History} title="No activity here" />;

  return (
    <>
      {canDelete && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2/40 px-5 py-2.5">
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--brand)]" />
            Select all on this page
          </label>
          <button type="button" disabled={!picked.size || pending} onClick={() => void remove([...picked])} className={`${btn.danger} px-3 py-1.5 text-xs`}>
            <Trash2 className="size-3.5" /> Delete selected{picked.size ? ` (${picked.size})` : ""}
          </button>
        </div>
      )}
      <ul className="divide-y divide-line">
        {rows.map((e) => (
          <li key={e.id} className={`flex gap-3 px-5 py-3.5 ${picked.has(e.id) ? "bg-red-500/5" : ""}`}>
            {canDelete && (
              <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} className="mt-1 size-4 shrink-0 accent-[var(--brand)]" aria-label="Select entry" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-sm font-semibold text-ink">
                  {actionLabel(e.action)}
                  <span className="font-normal text-ink-faint"> · {e.entityId}</span>
                </span>
                <span className="text-xs text-ink-faint">
                  {new Date(e.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} · {e.actor}
                </span>
              </div>
              {e.reason && <div className="mt-1 text-sm text-ink-soft">Reason: {e.reason}</div>}
              {e.changes.length > 0 && (
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {e.changes.map((c) => (
                    <li key={c.key} className="rounded-lg bg-surface-2 px-2 py-1 text-xs text-ink-soft">
                      <b className="text-ink">{c.key}</b>: {c.from} → {c.to}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canDelete && (
              <button type="button" disabled={pending} onClick={() => void remove([e.id])} className="h-fit shrink-0 rounded-lg p-1.5 text-ink-faint hover:bg-red-500/10 hover:text-red-600" aria-label="Delete entry">
                <Trash2 className="size-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
