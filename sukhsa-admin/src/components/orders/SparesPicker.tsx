"use client";

import { useState } from "react";
import { Cog, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { MAX_REPLACEMENTS, MAX_SPARES, QTY_MAX, REASON_MAX, SPARE_OTHER, SPARE_PARTS, SPARE_SIZES, spareLabel, type Replacement } from "@/lib/orders/fields";
import { ReplacementPhoto, ViewPhotoButton } from "./ReplacementPhoto";

/** One line in the pop-up, as typed. Replacements also have a reason and a photo. */
type Row = { id: number; part: string; value: string; size: string; qty: string; reason: string; photoId: string; uploading?: boolean };
let nextId = 1;
const row = (r: Partial<Omit<Row, "id">> = {}): Row => ({ id: nextId++, part: "", value: "", size: "", qty: "", reason: "", photoId: "", ...r });

const isEmpty = (r: Row) => !r.part && !r.value.trim() && !r.qty.trim() && !r.reason.trim() && !r.photoId;
const problem = (r: Row): Partial<Record<"part" | "value" | "qty", string>> => {
  if (isEmpty(r)) return {};
  const e: Partial<Record<"part" | "value" | "qty", string>> = {};
  if (!r.part) e.part = "Choose the part";
  // (a part added in Product Master may have no options)
  else if (!r.value.trim() && (r.part === SPARE_OTHER || SPARE_PARTS.find((p) => p.key === r.part)?.options.length)) e.value = r.part === SPARE_OTHER ? "Type the item" : "Choose the option";
  const q = Number(r.qty);
  if (!r.qty.trim()) e.qty = "Enter qty";
  else if (!Number.isInteger(q) || q < 1) e.qty = "1 or more";
  else if (q > QTY_MAX) e.qty = `At most ${QTY_MAX}`;
  return e;
};

/** The words that differ between Spares and Replacements. */
const TEXT = {
  spares: {
    one: "spare",
    many: "spares",
    Many: "Spares",
    hint: "loose parts wanted with this product",
    none: "None. Use “Add spares” if the customer wants extra pulleys, shafts, hoppers… along with it (any size).",
    subtitle: "One line per spare: the part, its option, which size it is for, and how many.",
    max: MAX_SPARES,
  },
  replacements: {
    one: "replacement",
    many: "replacements",
    Many: "Replacements",
    hint: "parts sent to replace faulty ones",
    none: "None. Use “Add replacements” when parts go to replace faulty ones the customer has (with a reason and photo if you like).",
    subtitle: "One line per part: the part, its option, which size it is for, and how many. Reason and photo are optional.",
    max: MAX_REPLACEMENTS,
  },
} as const;

/**
 * Spares for one product: loose parts the customer wants along with it (not fitted on it).
 * Each line: Part (Pulley, Shaft, Hoper…) → its option → the machine size it is for (any size: a 14JT order can ask
 * for a 16JT pulley; starts as this product's size) → quantity.
 * kind="replacements": the same lines for parts sent to replace faulty ones, each with an optional reason and photo
 * (staff only: the photo is uploaded when picked and the line keeps its id).
 */
export function SparesPicker({
  spares,
  onChange,
  title,
  productSize = "",
  kind = "spares",
}: {
  spares: Replacement[];
  onChange: (s: Replacement[]) => void;
  title: string;
  productSize?: string;
  kind?: "spares" | "replacements";
}) {
  const T = TEXT[kind];
  const isRep = kind === "replacements";
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const sizes = SPARE_SIZES();
  const startSize = sizes.includes(productSize) ? productSize : "";

  const start = () => {
    setRows(
      spares.length
        ? spares.map((s) => row({ part: s.part, value: s.value, size: s.size ?? "", qty: String(s.qty), reason: s.reason ?? "", photoId: s.photoId ?? "" }))
        : [row({ size: startSize })],
    );
    setShowErrors(false);
    setOpen(true);
  };
  const set = (id: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => setRows((list) => [...list, row({ size: list.at(-1)?.size ?? startSize })]);
  const filled = rows.filter((r) => !isEmpty(r));
  const bad = filled.some((r) => Object.keys(problem(r)).length);
  const uploading = rows.some((r) => r.uploading);
  const save = () => {
    if (uploading) return;
    if (bad || filled.length > T.max) return setShowErrors(true);
    onChange(
      filled.map((r) => ({
        part: r.part,
        value: r.value.trim(),
        size: r.size,
        qty: Number(r.qty),
        ...(isRep ? { reason: r.reason.trim(), photoId: r.photoId || null } : {}),
      })),
    );
    setOpen(false);
  };
  const total = spares.reduce((s, x) => s + x.qty, 0);
  const photos = spares.filter((s) => s.photoId).length;

  return (
    <div className={`sm:col-span-2 lg:col-span-3 ${isRep ? "border-t border-dashed border-line pt-4" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={field.label}>
          {T.Many} <span className="font-normal text-ink-faint">(optional · {T.hint})</span>
        </span>
        <button type="button" onClick={start} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
          {spares.length ? <Pencil className="size-3.5" /> : isRep ? <RefreshCw className="size-3.5" /> : <Plus className="size-3.5" />} {spares.length ? `Edit ${T.many}` : `Add ${T.many}`}
        </button>
      </div>
      {spares.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {spares.map((s, i) => (
            <span
              key={i}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${isRep ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-500/10 dark:text-amber-200" : "border-line bg-surface-2 text-ink"}`}
              title={s.reason || undefined}
            >
              {isRep ? <RefreshCw className="size-3 opacity-70" /> : <Cog className="size-3 text-ink-faint" />} {spareLabel(s)} <span className={isRep ? "opacity-80" : "text-ink-soft"}>× {s.qty}</span>
              {s.photoId && <ViewPhotoButton photoId={s.photoId} title={`${spareLabel(s)} × ${s.qty}`} reason={s.reason} />}
            </span>
          ))}
          <span className="self-center text-xs text-ink-faint">
            {spares.length} {spares.length === 1 ? T.one : T.many} · {total} pcs{isRep && photos ? ` · ${photos} photo${photos === 1 ? "" : "s"}` : ""}
          </span>
        </div>
      ) : (
        <p className="mt-1 text-xs text-ink-faint">{T.none}</p>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={title} subtitle={T.subtitle} size="lg">
        <div className="space-y-4">
          <div className="max-h-[58dvh] space-y-2 overflow-y-auto pr-1">
            <div className="hidden grid-cols-[8.5rem_minmax(0,1fr)_6.5rem_5rem_2.25rem] gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint sm:grid">
              <span>Part</span>
              <span>Option</span>
              <span>For size</span>
              <span>Qty</span>
              <span />
            </div>
            {rows.map((r, i) => {
              const part = SPARE_PARTS.find((p) => p.key === r.part);
              const err = showErrors ? problem(r) : {};
              const n = `${isRep ? "Replacement" : "Spare"} ${i + 1}`;
              return (
                <div key={r.id} className={`rounded-xl border border-line p-2 ${isRep ? "space-y-2" : "sm:border-0 sm:p-1"}`}>
                  <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_6.5rem_5rem_2.25rem]">
                    <div className="min-w-0">
                      <select value={r.part} onChange={(e) => set(r.id, { part: e.target.value, value: "" })} className={`${field.input} ${err.part ? "border-red-400" : ""}`} aria-label={`${n} part`}>
                        <option value="">Part…</option>
                        {SPARE_PARTS.map((p) => (
                          <option key={p.key} value={p.key}>
                            {p.label}
                          </option>
                        ))}
                        <option value={SPARE_OTHER}>Other (type it)</option>
                      </select>
                      {err.part && <span className="mt-1 block text-xs text-red-600">{err.part}</span>}
                    </div>
                    <div className="min-w-0">
                      {r.part === SPARE_OTHER ? (
                        <input value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} maxLength={80} placeholder="e.g. Bearing 6205" className={`${field.input} ${err.value ? "border-red-400" : ""}`} aria-label={`${n} item`} />
                      ) : (
                        <select value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} disabled={!part || !part.options.length} className={`${field.input} ${err.value ? "border-red-400" : ""}`} aria-label={`${n} option`}>
                          <option value="">{!part ? "Choose the part first" : part.options.length ? `Choose ${part.label.toLowerCase()}…` : "No options"}</option>
                          {part?.options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      )}
                      {err.value && <span className="mt-1 block text-xs text-red-600">{err.value}</span>}
                    </div>
                    <select value={r.size} onChange={(e) => set(r.id, { size: e.target.value })} className={field.input} aria-label={`${n} for size`} title={`Which machine size this ${T.one} is for`}>
                      <option value="">Any size</option>
                      {sizes.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-start gap-1">
                      <div className="min-w-0 flex-1">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={QTY_MAX}
                          step={1}
                          value={r.qty}
                          onChange={(e) => set(r.id, { qty: e.target.value })}
                          placeholder="Qty"
                          className={`${field.input} ${err.qty ? "border-red-400" : ""}`}
                          aria-label={`${n} quantity`}
                        />
                        {err.qty && <span className="mt-1 block text-xs text-red-600">{err.qty}</span>}
                      </div>
                      <button type="button" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} className={`${btn.ghost} px-2 py-2.5 text-red-600 sm:hidden`} aria-label={`Remove ${n.toLowerCase()}`}>
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <button type="button" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} className={`${btn.ghost} px-2 py-2.5 text-red-600 max-sm:hidden`} aria-label={`Remove ${n.toLowerCase()}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  {isRep && (
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
                      <textarea
                        value={r.reason}
                        onChange={(e) => set(r.id, { reason: e.target.value })}
                        rows={1}
                        maxLength={REASON_MAX}
                        placeholder="Reason for replacement (optional)"
                        className={`${field.input} min-h-10 resize-y`}
                        aria-label={`${n} reason for replacement`}
                      />
                      <ReplacementPhoto photoId={r.photoId} onChange={(photoId) => set(r.id, { photoId })} onBusy={(uploading) => set(r.id, { uploading })} label={n} />
                    </div>
                  )}
                </div>
              );
            })}
            {!rows.length && <p className="px-1 py-4 text-center text-sm text-ink-faint">No {T.many}. Saving now removes them all.</p>}
            <button type="button" onClick={add} disabled={rows.length >= T.max} className={`${btn.secondary} w-full border-dashed`}>
              <Plus className="size-4" /> Add {rows.length ? "another " : ""}
              {T.one}
            </button>
          </div>

          {showErrors && filled.length > T.max && (
            <p className="text-sm font-medium text-red-600">
              At most {T.max} {T.many} per product.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <span className="text-sm text-ink-soft">
              <b className="text-ink">{filled.length}</b> {filled.length === 1 ? T.one : T.many}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
                Cancel
              </button>
              <button type="button" onClick={save} disabled={uploading} className={btn.primary}>
                {uploading ? "Uploading…" : `Save ${T.many}`}
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
