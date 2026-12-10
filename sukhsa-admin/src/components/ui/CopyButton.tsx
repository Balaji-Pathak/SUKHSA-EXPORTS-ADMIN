"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "@/components/ui/dialogs";

/** Small copy icon beside a number (UAN, bank account …). */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
    } catch {
      toast("Could not copy", "error");
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={done ? `${label} copied` : `Copy ${label}`}
      title={done ? "Copied" : "Copy"}
      className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-faint transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      {done ? <Check className="size-3.5 text-brand" /> : <Copy className="size-3.5" />}
    </button>
  );
}
