"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus, Search, X } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";

export interface MasterList {
  field: string;
  /** spareOption lists: the spare part they belong to */
  part?: string | null;
  label: string;
  hint: string;
  values: { value: string; label: string; builtIn: boolean; id: string | null; addedBy: string | null }[];
}

/** One card per list: its choices (built-in ones locked, added ones removable) and a box to add a new one. */
export function ProductMaster({ lists, canRemove, title }: { lists: MasterList[]; canRemove: boolean; title?: string }) {
  const [q, setQ] = useState("");
  const words = q.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? lists
        .map((l) => (l.label.toUpperCase().includes(words.join(" ")) ? l : { ...l, values: l.values.filter((v) => words.every((w) => `${v.value} ${v.label}`.toUpperCase().includes(w))) }))
        .filter((l) => l.values.length || l.label.toUpperCase().includes(words.join(" ")))
    : lists;
  const addedCount = lists.reduce((s, l) => s + l.values.filter((v) => !v.builtIn).length, 0);
  return (
    <div className="space-y-4">
      {title && <h2 className="text-base font-bold text-ink">{title}</h2>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. shaft, 45 MM or brand" className={`${field.input} pl-9`} autoComplete="off" />
        </div>
        <span className="text-xs text-ink-faint">
          {lists.length} lists · {addedCount} added here · <Lock className="inline size-3" /> built-in choices can&apos;t be removed
        </span>
      </div>
      {shown.length === 0 && <p className="rounded-2xl border border-dashed border-line px-5 py-8 text-center text-sm text-ink-faint">Nothing matches &quot;{q}&quot;</p>}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {shown.map((l) => (
          <MasterCard key={`${l.field}:${l.part ?? ""}`} list={l} canRemove={canRemove} />
        ))}
      </div>
    </div>
  );
}

function MasterCard({ list, canRemove }: { list: MasterList; canRemove: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const variant = list.field === "variant";

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    run(async () => {
      setError(null);
      try {
        await api("/api/v1/order-options", { body: { field: list.field, value, label: variant ? label : null, part: list.part ?? null } });
        toast(`${list.label} "${value.trim()}" added`);
        setValue("");
        setLabel("");
        router.refresh();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };
  const remove = async (v: MasterList["values"][number]) => {
    if (!v.id) return;
    if (!(await confirmDialog({ title: `Remove ${list.label.toLowerCase()} "${v.label}"?`, message: "It won't be offered in new orders or models. Orders already placed keep it.", tone: "danger", confirmLabel: "Remove" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/order-options/${v.id}`, { method: "DELETE" });
        toast(`${list.label} "${v.label}" removed`);
        router.refresh();
      } catch (err) {
        toast((err as Error).message, "error");
      }
    });
  };

  return (
    <section className="flex flex-col rounded-2xl border border-line bg-surface shadow-soft">
      <div className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3">
        <h2 className="text-sm font-bold text-ink">{list.label}</h2>
        <span className="text-xs text-ink-faint">{list.values.length} choices</span>
      </div>
      <div className="flex flex-1 flex-wrap content-start gap-1.5 px-5 py-4">
        {list.values.map((v) =>
          v.builtIn ? (
            <span key={v.value} className="rounded-lg border border-line bg-surface-2/60 px-2 py-1 text-xs font-semibold text-ink-soft">{v.label}</span>
          ) : (
            <span key={v.value} className="inline-flex items-center gap-1 rounded-lg border border-brand/40 bg-brand-soft py-1 pl-2 pr-1 text-xs font-semibold text-brand" title={v.addedBy ? `Added by ${v.addedBy}` : "Added here"}>
              {v.label}
              {canRemove ? (
                <button type="button" disabled={pending} onClick={() => void remove(v)} className="rounded p-0.5 hover:bg-brand/15" aria-label={`Remove ${v.label}`}>
                  <X className="size-3" />
                </button>
              ) : (
                <span className="w-1" />
              )}
            </span>
          ),
        )}
      </div>
      <form onSubmit={add} className="border-t border-line px-5 py-3">
        <div className="flex flex-wrap gap-2">
          <input value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} maxLength={variant ? 4 : 40} placeholder={variant ? "Code" : `New ${list.label.toLowerCase()}`} className={`${field.input} mt-0 ${variant ? "w-24! shrink-0" : "min-w-[8rem] flex-1"}`} aria-label={`New ${list.label.toLowerCase()}`} />
          {variant && <input value={label} onChange={(e) => { setLabel(e.target.value); setError(null); }} maxLength={40} placeholder="Name, e.g. Medium" className={`${field.input} mt-0 min-w-[8rem] flex-1`} aria-label="Variant name" />}
          <button type="submit" disabled={pending || !value.trim() || (variant && !label.trim())} className={`${btn.primary} shrink-0`}>
            <Plus className="size-4" /> Add
          </button>
        </div>
        {error ? <p className="mt-1.5 text-xs text-red-600">{error}</p> : list.hint ? <p className="mt-1.5 text-xs text-ink-faint">{list.hint}</p> : null}
      </form>
    </section>
  );
}
