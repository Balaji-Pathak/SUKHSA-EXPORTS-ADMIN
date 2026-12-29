"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Card, btn, field } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { forgetAppConfig } from "@/lib/client/app-config";
import { LIST_INFO, type AppConfig, type AppLists } from "@/lib/settings";

const small = `${field.input} py-2!`;

/** One list: its items as chips (move up / down, remove) and a box to add one. */
function ListEditor({ label, items, onChange }: { label: string; items: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const v = text.trim().replace(/\s+/g, " ");
    if (!v) return;
    if (items.some((x) => x.toLowerCase() === v.toLowerCase())) return setError(`${v} is already on the list`);
    onChange([...items, v]);
    setText("");
    setError(null);
  };
  const move = (i: number, by: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x!);
    onChange(next);
  };
  return (
    <div>
      <ul className="flex flex-wrap gap-1.5" aria-label={label}>
        {items.map((v, i) => (
          <li key={v} className="inline-flex items-center gap-0.5 rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-ink">
            {v}
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${v} up`} className="rounded-full p-0.5 text-ink-faint hover:text-brand disabled:opacity-30">
              <ArrowUp className="size-3" />
            </button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Move ${v} down`} className="rounded-full p-0.5 text-ink-faint hover:text-brand disabled:opacity-30">
              <ArrowDown className="size-3" />
            </button>
            <button type="button" onClick={() => onChange(items.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="rounded-full p-0.5 text-ink-faint hover:text-red-600">
              <X className="size-3" />
            </button>
          </li>
        ))}
        {!items.length && <li className="text-xs text-ink-faint">Empty</li>}
      </ul>
      <div className="mt-2 flex max-w-md gap-2">
        <input value={text} maxLength={60} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} placeholder={`Add to ${label.toLowerCase()}`} className={small} aria-label={`New item for ${label}`} />
        <button type="button" onClick={add} disabled={!text.trim()} className={btn.secondary}>
          <Plus className="size-4" /> Add
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/**
 * Product Master's own lists (kept with the Settings): Sarvottam's order brands, colors and packing, and the reject
 * reasons of both companies. Each card saves on its own. Taking an item off only affects new entries.
 */
export function PickLists({ initial, keys, title, canEdit }: { initial: AppLists; keys: (keyof AppLists)[]; title?: string; canEdit: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [lists, setLists] = useState(initial);
  return (
    <div className="space-y-4">
      {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
      <div className="grid gap-4 lg:grid-cols-2">
        {keys.map((k) => (
          <ListCard key={k} k={k} items={lists[k]} saved={saved[k]} canEdit={canEdit} onChange={(v) => setLists({ ...lists, [k]: v })} onSaved={(c) => (setSaved(c.lists), setLists((l) => ({ ...l, [k]: c.lists[k] })))} />
        ))}
      </div>
    </div>
  );
}

function ListCard({ k, items, saved, canEdit, onChange, onSaved }: { k: keyof AppLists; items: string[]; saved: string[]; canEdit: boolean; onChange: (v: string[]) => void; onSaved: (c: AppConfig) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = items.join("\n") !== saved.join("\n");
  const info = LIST_INFO[k];
  const save = () =>
    start(async () => {
      setError(null);
      try {
        const c = await api<AppConfig>("/api/v1/settings/config", { method: "PUT", body: { lists: { [k]: items } } });
        forgetAppConfig();
        onSaved(c);
        toast(`${info.label} saved`);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Card>
      <div className="border-b border-line px-5 py-3">
        <h3 className="text-sm font-semibold text-ink">
          {info.label} <span className="font-normal text-ink-faint">({items.length})</span>
        </h3>
        <p className="mt-0.5 text-xs text-ink-soft">{info.help} Saved entries keep what they saved.</p>
      </div>
      <div className="flex flex-col gap-3 px-5 py-4">
        {canEdit ? (
          <ListEditor label={info.label} items={items} onChange={onChange} />
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {items.map((v) => (
              <li key={v} className="rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-ink">
                {v}
              </li>
            ))}
          </ul>
        )}
        {error && <FormError message={error} />}
        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {dirty && <span className="text-xs font-medium text-accent">Not saved</span>}
            <button type="button" onClick={() => onChange(saved)} disabled={!dirty || pending} className={btn.secondary}>
              Undo
            </button>
            <button type="button" onClick={save} disabled={!dirty || pending} className={btn.primary}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
