"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

/**
 * The panel's own pop-ups, used instead of the browser's confirm() / prompt() / alert().
 * They slide down from the top of the screen.
 *
 *   if (!(await confirmDialog({ title: "Delete this note?", tone: "danger", confirmLabel: "Delete" }))) return;
 *   const reason = await promptDialog({ title: "Delete record", label: "Reason", required: true });
 *   toast("Saved");  toast("Could not save", "error");
 *
 * <DialogHost /> is mounted once in the root layout.
 */

type Tone = "default" | "danger";
interface Base {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: Tone;
}
export interface PromptOptions extends Base {
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  multiline?: boolean;
}
type Req =
  | ({ kind: "confirm"; resolve: (v: boolean) => void } & Base)
  | ({ kind: "alert"; resolve: () => void } & Base)
  | ({ kind: "prompt"; resolve: (v: string | null) => void } & PromptOptions);

type ToastTone = "success" | "error" | "info";
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  leaving?: boolean;
}

let showReq: ((r: Req) => void) | null = null;
let showToast: ((t: ToastItem) => void) | null = null;
const waiting: Req[] = [];
let toastId = 0;

function open(r: Req) {
  if (showReq) showReq(r);
  else waiting.push(r);
}

export function confirmDialog(opts: Base): Promise<boolean> {
  return new Promise((resolve) => open({ kind: "confirm", ...opts, resolve }));
}
export function promptDialog(opts: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => open({ kind: "prompt", ...opts, resolve }));
}
export function alertDialog(opts: Base): Promise<void> {
  return new Promise((resolve) => open({ kind: "alert", ...opts, resolve }));
}
export function toast(text: string, tone: ToastTone = "success") {
  showToast?.({ id: ++toastId, text, tone });
}

export function DialogHost() {
  const [queue, setQueue] = useState<Req[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [value, setValue] = useState("");
  const [closing, setClosing] = useState(false);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const dlgRef = useRef<HTMLDialogElement>(null);
  const toastRef = useRef<HTMLDivElement>(null);
  const cur = queue[0];

  // Use the browser's top layer (a modal <dialog>, a popover) so pop-ups and toasts always show
  // above any open form, which is itself a modal <dialog>.
  useEffect(() => {
    const d = dlgRef.current;
    if (!d) return;
    if (cur && !d.open) d.showModal();
    if (!cur && d.open) d.close();
  }, [cur]);
  useEffect(() => {
    const el = toastRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el?.showPopover) return;
    try {
      if (el.matches(":popover-open")) el.hidePopover!();
      if (toasts.length) el.showPopover(); // re-shown so it stays above a dialog opened after it
    } catch {}
  }, [toasts, cur]);

  useEffect(() => {
    showReq = (r) => setQueue((q) => [...q, r]);
    showToast = (t) => {
      setToasts((list) => [...list.slice(-3), t]);
      const leave = () => {
        // Another tab is in front (building a Google Sheet opens it): wait, so the message is still here on return.
        if (document.hidden) {
          document.addEventListener("visibilitychange", () => setTimeout(leave, 3000), { once: true });
          return;
        }
        setToasts((list) => list.map((x) => (x.id === t.id ? { ...x, leaving: true } : x)));
        setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), 350);
      };
      // Long messages stay longer, up to 12 seconds.
      setTimeout(leave, Math.min(12_000, Math.max(4200, t.text.length * 60)));
    };
    if (waiting.length) setQueue(waiting.splice(0));
    return () => {
      showReq = null;
      showToast = null;
    };
  }, []);

  useEffect(() => {
    if (!cur) return;
    setValue(cur.kind === "prompt" ? (cur.defaultValue ?? "") : "");
    setClosing(false);
    const t = setTimeout(() => (cur.kind === "prompt" ? inputRef.current?.focus() : okRef.current?.focus()), 60);
    return () => clearTimeout(t);
  }, [cur]);

  const finish = (ok: boolean) => {
    if (!cur || closing) return;
    if (ok && cur.kind === "prompt" && cur.required && !value.trim()) {
      inputRef.current?.focus();
      return;
    }
    setClosing(true);
    setTimeout(() => {
      if (cur.kind === "confirm") cur.resolve(ok);
      else if (cur.kind === "prompt") cur.resolve(ok ? value.trim() : null);
      else cur.resolve();
      // Reset "closing" together with removing this dialog: otherwise the NEXT dialog would first render with the
      // closing animation (fade / drop out) and only then switch to opening, which looked like the screen hanging.
      setClosing(false);
      setQueue((q) => q.slice(1));
    }, 160);
  };

  const danger = cur?.tone === "danger";
  const Icon = danger ? AlertTriangle : Info;

  return (
    <>
      <dialog
        ref={dlgRef}
        onCancel={(e) => {
          e.preventDefault();
          finish(cur?.kind === "alert");
        }}
        className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-transparent"
      >
      {cur && (
        <div className={`fixed inset-0 flex justify-center px-4 pt-4 sm:pt-10 ${closing ? "animate-fade-out" : "animate-fade-in"}`}>
          <div className="absolute inset-0 bg-black/35 backdrop-blur-[2px]" onClick={() => finish(cur.kind === "alert")} />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dlg-title"
            className={`relative h-fit w-full max-w-md overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl ${closing ? "animate-drop-out" : "animate-drop-in"}`}
          >
            <div className={`h-1 ${danger ? "bg-red-500" : "bg-brand"}`} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                finish(true);
              }}
              className="p-5"
            >
              <div className="flex items-start gap-3">
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${danger ? "bg-red-500/10 text-red-600" : "bg-brand-soft text-brand"}`}>
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 id="dlg-title" className="text-base font-bold">{cur.title}</h2>
                  {cur.message && <p className="mt-1 text-sm whitespace-pre-line text-ink-soft">{cur.message}</p>}
                </div>
              </div>
              {cur.kind === "prompt" && (
                <label className="mt-4 block">
                  {cur.label && <span className="mb-1.5 block text-sm font-medium text-ink">{cur.label}{cur.required && <span className="text-red-600"> *</span>}</span>}
                  {cur.multiline ? (
                    <textarea ref={inputRef} value={value} onChange={(e) => setValue(e.target.value)} placeholder={cur.placeholder} rows={3} maxLength={500}
                      className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-brand focus:ring-2 focus:ring-brand/20" />
                  ) : (
                    <input ref={inputRef} value={value} onChange={(e) => setValue(e.target.value)} placeholder={cur.placeholder} maxLength={300}
                      className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-brand focus:ring-2 focus:ring-brand/20" />
                  )}
                </label>
              )}
              <div className="mt-5 flex justify-end gap-2">
                {cur.kind !== "alert" && (
                  <button type="button" onClick={() => finish(false)} className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-surface-2">
                    {cur.cancelLabel ?? "Cancel"}
                  </button>
                )}
                <button
                  ref={okRef}
                  type="submit"
                  disabled={cur.kind === "prompt" && cur.required && !value.trim()}
                  className={`rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:opacity-50 ${danger ? "bg-red-600 hover:bg-red-700" : "bg-brand text-on-brand hover:opacity-90"}`}
                >
                  {cur.confirmLabel ?? (cur.kind === "alert" ? "OK" : "Continue")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      </dialog>

      <div
        ref={toastRef}
        popover="manual"
        className="pointer-events-none m-0 flex-col items-center gap-2 overflow-visible border-0 bg-transparent p-0 px-4 [&:popover-open]:flex"
        style={{ inset: "12px 0 auto 0", width: "100%", height: "auto" }}
      >
          {toasts.map((t) => {
            const TIcon = t.tone === "error" ? XCircle : t.tone === "info" ? Info : CheckCircle2;
            const color = t.tone === "error" ? "text-red-600" : t.tone === "info" ? "text-sky-600" : "text-brand";
            return (
              <div key={t.id} role="status" className={`pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-medium text-ink shadow-xl ${t.leaving ? "animate-drop-out" : "animate-drop-in"}`}>
                <TIcon className={`size-5 shrink-0 ${color}`} />
                <span className="flex-1">{t.text}</span>
                <button type="button" onClick={() => setToasts((l) => l.filter((x) => x.id !== t.id))} className="text-ink-faint hover:text-ink" aria-label="Dismiss">
                  <X className="size-4" />
                </button>
              </div>
            );
          })}
      </div>
    </>
  );
}
