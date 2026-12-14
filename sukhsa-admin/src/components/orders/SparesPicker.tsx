"use client";

import { useState } from "react";
import { Cog, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { MAX_SPARES, QTY_MAX, SPARE_OTHER, SPARE_PARTS, SPARE_SIZES, spareLabel, type Spare } from "@/lib/orders/fields";

/** One spare line in the pop-up, as typed. */
type Row = { id: number; part: string; value: string; size: string; qty: string };
let nextId = 1;
const row = (r: Partial<Omit<Row, "id">> = {}): Row => ({ id: nextId++, part: "", value: "", size: "", qty: "", ...r });

const isEmpty = (r: Row) => !r.part && !r.value.trim() && !r.qty.trim();
const problem = (r: Row): Partial<Record<"part" | "value" | "qty", string>> => {
  if (isEmpty(r)) return {};
  const e: Partial<Record<"part" | "value" | "qty", string>> = {};
  if (!r.part) e.part = "Choose the part";
  else if (!r.value.trim()) e.value = r.part === SPARE_OTHER ? "Type the item" : "Choose the option";
  const q = Number(r.qty);
  if (!r.qty.trim()) e.qty = "Enter qty";
  else if (!Number.isInteger(q) || q < 1) e.qty = "1 or more";
  else if (q > QTY_MAX) e.qty = `At most ${QTY_MAX}`;
  return e;
};

/**
 * Spares for one product: loose parts the customer wants along with it (not fitted on it).
 * Each line: Part (Pulley, Shaft, Hoper…) → its option → the machine size it is for (any size: a 14JT order can ask
 * for a 16JT pulley; starts as this product's size) → quantity.
 */
export function SparesPicker({ spares, onChange, title, productSize = "" }: { spares: Spare[]; onChange: (s: Spare[]) => void; title: string; productSize?: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [showErrors, setShowErrors] = useState(false);
  const sizes = SPARE_SIZES();
  const startSize = sizes.includes(productSize) ? productSize : "";

  const start = () => {
    setRows(spares.length ? spares.map((s) => row({ part: s.part, value: s.value, size: s.size ?? "", qty: String(s.qty) })) : [row({ size: startSize })]);
    setShowErrors(false);
    setOpen(true);
  };
  const set = (id: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => setRows((list) => [...list, row({ size: list.at(-1)?.size ?? startSize })]);
  const filled = rows.filter((r) => !isEmpty(r));
  const bad = filled.some((r) => Object.keys(problem(r)).length);
  const save = () => {
    if (bad || filled.length > MAX_SPARES) return setShowErrors(true);
    onChange(filled.map((r) => ({ part: r.part, value: r.value.trim(), size: r.size, qty: Number(r.qty) })));
    setOpen(false);
  };
  const total = spares.reduce((s, x) => s + x.qty, 0);

  return (
    <div className="sm:col-span-2 lg:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={field.label}>
          Spares <span className="font-normal text-ink-faint">(optional · loose parts wanted with this product)</span>
        </span>
        <button type="button" onClick={start} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
          {spares.length ? <Pencil className="size-3.5" /> : <Plus className="size-3.5" />} {spares.length ? "Edit spares" : "Add spares"}
        </button>
      </div>
      {spares.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {spares.map((s, i) => (
            <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink">
              <Cog className="size-3 text-ink-faint" /> {spareLabel(s)} <span className="text-ink-soft">× {s.qty}</span>
            </span>
          ))}
          <span className="self-center text-xs text-ink-faint">
            {spares.length} spare{spares.length === 1 ? "" : "s"} · {total} pcs
          </span>
        </div>
      ) : (
        <p className="mt-1 text-xs text-ink-faint">None. Use “Add spares” if the customer wants extra pulleys, shafts, hoppers… along with it (any size).</p>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={title} subtitle="One line per spare: the part, its option, which size it is for, and how many." size="lg">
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
              return (
                <div key={r.id} className="grid grid-cols-2 items-start gap-2 rounded-xl border border-line p-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_6.5rem_5rem_2.25rem] sm:border-0 sm:p-1">
                  <div className="min-w-0">
                    <select value={r.part} onChange={(e) => set(r.id, { part: e.target.value, value: "" })} className={`${field.input} ${err.part ? "border-red-400" : ""}`} aria-label={`Spare ${i + 1} part`}>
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
                      <input value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} maxLength={80} placeholder="e.g. Bearing 6205" className={`${field.input} ${err.value ? "border-red-400" : ""}`} aria-label={`Spare ${i + 1} item`} />
                    ) : (
                      <select value={r.value} onChange={(e) => set(r.id, { value: e.target.value })} disabled={!part} className={`${field.input} ${err.value ? "border-red-400" : ""}`} aria-label={`Spare ${i + 1} option`}>
                        <option value="">{part ? `Choose ${part.label.toLowerCase()}…` : "Choose the part first"}</option>
                        {part?.options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    )}
                    {err.value && <span className="mt-1 block text-xs text-red-600">{err.value}</span>}
                  </div>
                  <select value={r.size} onChange={(e) => set(r.id, { size: e.target.value })} className={field.input} aria-label={`Spare ${i + 1} for size`} title="Which machine size this spare is for">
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
                        aria-label={`Spare ${i + 1} quantity`}
                      />
                      {err.qty && <span className="mt-1 block text-xs text-red-600">{err.qty}</span>}
                    </div>
                    <button type="button" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} className={`${btn.ghost} px-2 py-2.5 text-red-600 sm:hidden`} aria-label={`Remove spare ${i + 1}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <button type="button" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} className={`${btn.ghost} hidden px-2 py-2.5 text-red-600 sm:inline-flex`} aria-label={`Remove spare ${i + 1}`}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              );
            })}
            {!rows.length && <p className="px-1 py-4 text-center text-sm text-ink-faint">No spares. Saving now removes them all.</p>}
            <button type="button" onClick={add} disabled={rows.length >= MAX_SPARES} className={`${btn.secondary} w-full border-dashed`}>
              <Plus className="size-4" /> Add {rows.length ? "another " : ""}spare
            </button>
          </div>

          {showErrors && filled.length > MAX_SPARES && <p className="text-sm font-medium text-red-600">At most {MAX_SPARES} spares per product.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <span className="text-sm text-ink-soft">
              <b className="text-ink">{filled.length}</b> spare{filled.length === 1 ? "" : "s"}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
                Cancel
              </button>
              <button type="button" onClick={save} className={btn.primary}>
                Save spares
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
