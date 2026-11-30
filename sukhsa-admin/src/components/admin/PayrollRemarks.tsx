"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, MessageSquarePlus, RotateCcw, StickyNote, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { confirmDialog } from "@/components/ui/dialogs";

export interface RemarkView {
  id: string;
  employeeId: string | null;
  empCode: string | null;
  employeeName: string | null;
  date: string | null;
  text: string;
  by: string;
  at: string;
  status: "open" | "done";
  doneBy?: string | null;
  doneAt?: string | null;
  reply?: string | null;
}

const when = (d?: string | null) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "");

/** CEO: write a note on the month, an employee, or an employee + date. The month stays unapproved. */
export function AddRemark({
  month,
  employees,
  employeeId,
  compact = false,
}: {
  month: string;
  employees: { id: string; name: string; empCode: string }[];
  employeeId?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();

  const save = (fd: FormData) => {
    setError(null);
    start(async () => {
      try {
        await api(`/api/v1/payroll/${month}/remarks`, {
          body: { text: fd.get("text"), employeeId: fd.get("employeeId") || undefined, date: fd.get("date") || undefined },
        });
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  const who = employees.find((e) => e.id === employeeId);
  return (
    <>
      {compact ? (
        <button type="button" onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-ink-faint transition hover:bg-accent-soft hover:text-accent" title="Add a note for Accounts" aria-label={`Add a note about ${who?.name ?? "this employee"}`}>
          <MessageSquarePlus className="size-4" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={btn.secondary}>
          <MessageSquarePlus className="size-4" /> Add note
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={who ? `Note about ${who.name}` : "Note for Accounts"}>
        <form action={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_170px]">
            <label>
              <span className={field.label}>About</span>
              <select name="employeeId" defaultValue={employeeId ?? ""} className={field.input}>
                <option value="">Whole month</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.empCode} · {e.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={field.label}>Date (optional)</span>
              <input type="date" name="date" min={`${month}-01`} max={`${month}-${String(last).padStart(2, "0")}`} className={field.input} />
            </label>
          </div>
          <label>
            <span className={field.label}>What should change?</span>
            <textarea name="text" rows={4} required minLength={3} placeholder="e.g. Out time on this day looks wrong, please check with the gate register" className={field.input} />
          </label>
          <p className="text-xs text-ink-faint">The month stays unapproved and Accounts can edit it until every note is marked done and they resubmit.</p>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending} className={btn.primary}>{pending ? "Sending…" : "Send note"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** All notes for the month. Accounts marks them done; the CEO can reopen or delete. */
export function RemarksPanel({
  month,
  remarks,
  role,
  editable,
  employees,
}: {
  month: string;
  remarks: RemarkView[];
  role: string;
  editable: boolean;
  employees: { id: string; name: string; empCode: string }[];
}) {
  const router = useRouter();
  const [doneFor, setDoneFor] = useState<RemarkView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isCeo = role === "super_admin";
  const open = remarks.filter((r) => r.status === "open");
  const list = [...open, ...remarks.filter((r) => r.status === "done")];

  const act = async (r: RemarkView, action: "done" | "reopen" | "delete", reply?: string) => {
    if (action === "delete" && !(await confirmDialog({ title: "Delete this note?", message: "It can't be brought back.", tone: "danger", confirmLabel: "Delete note" }))) return;
    setError(null);
    start(async () => {
      try {
        await api(`/api/v1/payroll/${month}/remarks/${r.id}`, { method: "PATCH", body: { action, reply: reply || undefined } });
        setDoneFor(null);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <div id="notes" className="scroll-mt-20 rounded-2xl border border-line bg-surface shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
          <StickyNote className="size-4 text-accent" /> CEO notes
          <span className="font-normal text-ink-faint">· {open.length} open, {remarks.length - open.length} done</span>
        </h2>
        {isCeo && editable && <AddRemark month={month} employees={employees} />}
      </div>
      {error && <div className="mx-5 mt-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</div>}
      {list.length === 0 ? (
        <p className="px-5 py-4 text-sm text-ink-soft">No notes yet. Use the note button on any employee row, or “Add note”, to ask Accounts for a change.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((r) => (
            <li key={r.id} id={`note-${r.id}`} className={`scroll-mt-24 px-5 py-3.5 ${r.status === "done" ? "opacity-70" : ""}`}>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {r.status === "open" ? (
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 font-semibold text-red-600">Open</span>
                    ) : (
                      <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">Done</span>
                    )}
                    {r.employeeId ? (
                      <Link href={`/admin/employees/${r.employeeId}?month=${month}`} className="font-semibold text-ink hover:text-brand">
                        {r.empCode} · {r.employeeName}
                      </Link>
                    ) : (
                      <span className="font-semibold text-ink">Whole month</span>
                    )}
                    {r.date && <span className="text-ink-soft">· {r.date}</span>}
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink">{r.text}</p>
                  <p className="mt-1 text-xs text-ink-faint">
                    {r.by} · {when(r.at)}
                  </p>
                  {r.status === "done" && (
                    <p className="mt-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs text-ink-soft">
                      Done by {r.doneBy} · {when(r.doneAt)}
                      {r.reply ? ` — “${r.reply}”` : ""}
                    </p>
                  )}
                </div>
                {editable && (
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {r.status === "open" && (
                      <button type="button" disabled={pending} onClick={() => setDoneFor(r)} className={btn.ghost}>
                        <CheckCircle2 className="size-3.5" /> Mark done
                      </button>
                    )}
                    {isCeo && r.status === "done" && (
                      <button type="button" disabled={pending} onClick={() => act(r, "reopen")} className={btn.ghost}>
                        <RotateCcw className="size-3.5" /> Reopen
                      </button>
                    )}
                    {isCeo && (
                      <button type="button" disabled={pending} onClick={() => act(r, "delete")} className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10" aria-label="Delete note">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal open={!!doneFor} onClose={() => setDoneFor(null)} title="Mark note as done">
        {doneFor && (
          <form action={(fd) => act(doneFor, "done", String(fd.get("reply") ?? "").trim())} className="space-y-4">
            <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-ink">{doneFor.text}</p>
            <label>
              <span className={field.label}>Reply to the CEO (optional)</span>
              <textarea name="reply" rows={3} placeholder="e.g. Corrected Out time to 17:30 as per register" className={field.input} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDoneFor(null)} className={btn.secondary}>Cancel</button>
              <button type="submit" disabled={pending} className={btn.primary}>{pending ? "Saving…" : "Mark done"}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
