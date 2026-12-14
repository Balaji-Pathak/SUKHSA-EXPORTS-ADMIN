"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Accessible dialog built on the native <dialog> element (Esc closes, focus is trapped). */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = "md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** "xl" = wide working screen (e.g. Build Monthly Attendance) */
  size?: "md" | "lg" | "xl";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal() focuses the close button; move focus to the field marked data-autofocus, if any.
      requestAnimationFrame(() => d.querySelector<HTMLElement>("[data-autofocus]")?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto w-[calc(100%-2rem)] rounded-3xl border text-left font-normal whitespace-normal border-line bg-surface p-0 text-ink shadow-soft backdrop:bg-black/40 backdrop:backdrop-blur-sm ${size === "xl" ? "max-w-6xl" : size === "lg" ? "max-w-2xl" : "max-w-lg"}`}
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-ink-faint">{subtitle}</p>}
        </div>
        <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-2 hover:text-ink" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      {size === "xl" ? (
        // Wide screens manage their own scrolling (sticky table header, fixed footer).
        <div className="px-0 py-0">{open && children}</div>
      ) : (
        <div className="max-h-[75dvh] overflow-x-hidden overflow-y-auto px-6 py-5">{open && children}</div>
      )}
    </dialog>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="rounded-xl bg-red-500/10 px-3 py-2.5 text-sm text-red-600">{message}</div>;
}
