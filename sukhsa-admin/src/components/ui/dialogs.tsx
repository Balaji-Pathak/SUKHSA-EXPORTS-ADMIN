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
  const cur = queue[0];

  useEffect(() => {
    showReq = (r) => setQueue((q) => [...q, r]);
    showToast = (t) => {
      setToasts((list) => [...list.slice(-3), t]);
      setTimeout(() => setToasts((list) => list.map((x) => (x.id === t.id ? { ...x, leaving: true } : x))), 4200);
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== t.id)), 4550);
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
      setQueue((q) => q.slice(1));
    }, 160);
  };

  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(cur.kind === "alert");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const danger = cur?.tone === "danger";
  const Icon = danger ? AlertTriangle : Info;

  return (
    <>
      {cur && (
        <div className={`fixed inset-0 z-[100] flex justify-center px-4 pt-4 sm:pt-10 ${closing ? "animate-fade-out" : "animate-fade-in"}`}>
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

      {toasts.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-[110] flex flex-col items-center gap-2 px-4">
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
      )}
    </>
  );
}
