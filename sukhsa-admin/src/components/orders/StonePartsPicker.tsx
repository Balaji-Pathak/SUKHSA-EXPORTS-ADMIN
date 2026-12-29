"use client";

import { useMemo, useState } from "react";
import { Gem, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { MAX_REPLACEMENTS, MAX_SPARES, QTY_MAX, REASON_MAX, SPARE_STONE, spareLabel, type Replacement } from "@/lib/orders/fields";
import { withSaved, type StoneLists, type StoneOption } from "@/lib/orders/stone";
import { ReplacementPhoto, ViewPhotoButton } from "./ReplacementPhoto";

/** One line in the pop-up, as typed. */
type Row = { id: number; type: string; size: string; productId: string; brand: string; brandOther: boolean; color: string; packing: string; qty: string; reason: string; photoId: string; uploading?: boolean };
type Defaults = Pick<Row, "productId" | "brand" | "color" | "packing">;
let nextId = 1;
const row = (brands: string[], r: Partial<Omit<Row, "id">> = {}): Row => {
  const brand = r.brand ?? "";
  return { id: nextId++, type: "", size: "", productId: "", color: "", packing: "", qty: "", reason: "", photoId: "", ...r, brand, brandOther: brand !== "" && !brands.includes(brand) };
};

const isEmpty = (r: Row) => !r.productId && !r.qty.trim() && !r.reason.trim() && !r.photoId;
type Field = "productId" | "brand" | "color" | "packing" | "qty";
const problem = (r: Row): Partial<Record<Field, string>> => {
  if (isEmpty(r)) return {};
  const e: Partial<Record<Field, string>> = {};
  if (!r.productId) e.productId = !r.type ? "Choose the type" : !r.size && r.type !== SAVED ? "Choose the size" : "Choose the variant";
  if (!r.brand.trim()) e.brand = "Choose the brand";
  if (!r.color) e.color = "Choose the color";
  if (!r.packing) e.packing = "Choose the packing";
  const q = Number(r.qty);
  if (!r.qty.trim()) e.qty = "Enter qty";
  else if (!Number.isInteger(q) || q < 1) e.qty = "1 or more";
  else if (q > QTY_MAX) e.qty = `At most ${QTY_MAX}`;
  return e;
};

const TEXT = {
  spares: {
    one: "spare",
    many: "spares",
    Many: "Spares",
    hint: "loose stones wanted with this product",
    none: "None. Use “Add spares” if the customer wants extra stones along with it (any stone).",
    subtitle: "One line per stone: which stone, its brand, color and packing, and how many.",
    max: MAX_SPARES,
  },
  replacements: {
    one: "replacement",
    many: "replacements",
    Many: "Replacements",
    hint: "stones sent to replace faulty ones",
    none: "None. Use “Add replacements” when stones go to replace faulty ones the customer has (with a reason and photo if you like).",
    subtitle: "One line per stone: which stone, its brand, color and packing, and how many. Reason and photo are optional.",
    max: MAX_REPLACEMENTS,
  },
} as const;

const OTHER = "__other__";
const SAVED = "Saved";
const Err = ({ msg }: { msg?: string }) => (msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : null);

/**
 * Spares or replacements on a stone order line (Sarvottam), the stone version of SparesPicker.
 * Each line has the same choices as an order line: the stone (any stone from the list), Brand, Color and Packing,
 * then a quantity. A new line starts as this product line's stone, brand, color and packing.
 * kind="replacements": each line also has an optional reason and photo (staff only).
 */
export function StonePartsPicker({
  kind,
  value,
  onChange,
  title,
  catalog,
  line,
  lists,
}: {
  kind: "spares" | "replacements";
  value: Replacement[];
  onChange: (v: Replacement[]) => void;
  title: string;
  catalog: StoneOption[];
  /** The product line's own choices, used to start a new line */
  line: Defaults;
  /** Brand, Color and Packing choices (Settings page) */
  lists: StoneLists;
}) {
  const T = TEXT[kind];
  const isRep = kind === "replacements";
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [showErrors, setShowErrors] = useState(false);

  // The stones, picked like an order line: Type → Size → Variant. A stone kept on a saved line but no longer offered
  // still shows, under the type "Saved".
  const opts = useMemo(() => {
    const saved = value
      .filter((r) => r.productId && !catalog.some((s) => s.id === r.productId))
      .map((r): StoneOption => ({ id: r.productId!, name: r.value, type: SAVED, size: "", variant: r.value }));
    return [...catalog, ...saved.filter((x, k) => saved.findIndex((y) => y.id === x.id) === k)];
  }, [catalog, value]);
  const types = useMemo(() => [...new Set(opts.map((s) => s.type))], [opts]);
  const nameOf = (id: string) => opts.find((s) => s.id === id)?.name ?? "";
  const sizesOf = (type: string) => [...new Set(opts.filter((s) => s.type === type).map((s) => s.size))];
  /** A row with its Type and Size filled in from its stone. */
  const withPlace = (r: Partial<Omit<Row, "id">>) => {
    const s = opts.find((x) => x.id === r.productId);
    return row(lists.brands, { ...r, type: s?.type ?? "", size: s?.size ?? "" });
  };

  const start = () => {
    setRows(
      value.length
        ? value.map((r) => withPlace({ productId: r.productId ?? "", brand: r.brand ?? "", color: r.color ?? "", packing: r.packing ?? "", qty: String(r.qty), reason: r.reason ?? "", photoId: r.photoId ?? "" }))
        : [withPlace(line)],
    );
    setShowErrors(false);
    setOpen(true);
  };
  const set = (id: number, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  // Another line: this product's stone, with the brand, color and packing of the line above
  const add = () =>
    setRows((list) => {
      const last = list.at(-1);
      return [...list, withPlace(last ? { productId: line.productId, brand: last.brand, color: last.color, packing: last.packing } : line)];
    });
  const filled = rows.filter((r) => !isEmpty(r));
  const bad = filled.some((r) => Object.keys(problem(r)).length);
  const uploading = rows.some((r) => r.uploading);
  const save = () => {
    if (uploading) return;
    if (bad || filled.length > T.max) return setShowErrors(true);
    onChange(
      filled.map((r) => ({
        part: SPARE_STONE,
        value: nameOf(r.productId),
        size: "",
        qty: Number(r.qty),
        productId: r.productId,
        brand: r.brand.trim(),
        color: r.color,
        packing: r.packing,
        ...(isRep ? { reason: r.reason.trim(), photoId: r.photoId || null } : {}),
      })),
    );
    setOpen(false);
  };
  const total = value.reduce((s, x) => s + x.qty, 0);
  const photos = value.filter((r) => r.photoId).length;

  return (
    <div className={isRep ? "border-t border-dashed border-line pt-4" : ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={field.label}>
          {T.Many} <span className="font-normal text-ink-faint">(optional · {T.hint})</span>
        </span>
        <button type="button" onClick={start} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
          {value.length ? <Pencil className="size-3.5" /> : isRep ? <RefreshCw className="size-3.5" /> : <Plus className="size-3.5" />} {value.length ? `Edit ${T.many}` : `Add ${T.many}`}
        </button>
      </div>
      {value.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {value.map((r, i) => (
            <span
              key={i}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${isRep ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-500/10 dark:text-amber-200" : "border-line bg-surface-2 text-ink"}`}
              title={r.reason || undefined}
            >
              {isRep ? <RefreshCw className="size-3 opacity-70" /> : <Gem className="size-3 text-ink-faint" />} {spareLabel(r)} <span className={isRep ? "opacity-80" : "text-ink-soft"}>× {r.qty}</span>
              {r.photoId && <ViewPhotoButton photoId={r.photoId} title={`${spareLabel(r)} × ${r.qty}`} reason={r.reason} />}
            </span>
          ))}
          <span className="self-center text-xs text-ink-faint">
            {value.length} {value.length === 1 ? T.one : T.many} · {total} pcs{isRep && photos ? ` · ${photos} photo${photos === 1 ? "" : "s"}` : ""}
          </span>
        </div>
      ) : (
        <p className="mt-1 text-xs text-ink-faint">{T.none}</p>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={title} subtitle={T.subtitle} size="lg">
        <div className="space-y-4">
          <div className="max-h-[58dvh] space-y-2 overflow-y-auto pr-1">
            {rows.map((r, i) => {
              const err = showErrors ? problem(r) : {};
              const n = `${isRep ? "Replacement" : "Spare"} ${i + 1}`;
              return (
                <div key={r.id} className="space-y-2 rounded-xl border border-line p-2">
                  <div className="flex items-start gap-2">
                    <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.6fr)]">
                      <div className="min-w-0">
                        <select value={r.type} onChange={(e) => set(r.id, { type: e.target.value, size: "", productId: "" })} className={`${field.input} ${err.productId && !r.type ? "border-red-400" : ""}`} aria-label={`${n} type`}>
                          <option value="">Type…</option>
                          {types.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <select
                          value={r.size}
                          onChange={(e) => {
                            // the same variant is kept when the new size has it (e.g. Jaam, Red in 30 BT → 24 BT)
                            const was = opts.find((x) => x.id === r.productId);
                            const same = was && opts.find((x) => x.type === r.type && x.size === e.target.value && x.variant === was.variant);
                            set(r.id, { size: e.target.value, productId: same?.id ?? "" });
                          }}
                          disabled={!r.type}
                          className={`${field.input} ${err.productId && r.type && !r.productId ? "border-red-400" : ""}`}
                          aria-label={`${n} size`}
                        >
                          <option value="">{r.type ? "Size…" : "Type first"}</option>
                          {sizesOf(r.type).map((z) => (
                            <option key={z} value={z}>
                              {z || "No size"}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2 min-w-0 sm:col-span-1">
                        <select
                          value={r.productId}
                          onChange={(e) => set(r.id, { productId: e.target.value })}
                          disabled={!r.type || !sizesOf(r.type).includes(r.size)}
                          className={`${field.input} ${err.productId && r.type ? "border-red-400" : ""}`}
                          aria-label={`${n} variant`}
                        >
                          <option value="">{r.type && sizesOf(r.type).includes(r.size) ? "Variant…" : "Size first"}</option>
                          {opts
                            .filter((x) => x.type === r.type && x.size === r.size)
                            .map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.variant}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div className="col-span-2 sm:col-span-3">
                        <Err msg={err.productId} />
                      </div>
                    </div>
                    <button type="button" onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))} className={`${btn.ghost} px-2 py-2.5 text-red-600`} aria-label={`Remove ${n.toLowerCase()}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem]">
                    <div className="min-w-0">
                      <select
                        value={r.brandOther ? OTHER : r.brand}
                        onChange={(e) => (e.target.value === OTHER ? set(r.id, { brandOther: true, brand: "" }) : set(r.id, { brandOther: false, brand: e.target.value }))}
                        className={`${field.input} ${err.brand && !r.brandOther ? "border-red-400" : ""}`}
                        aria-label={`${n} brand`}
                      >
                        <option value="">Brand…</option>
                        {lists.brands.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                        <option value={OTHER}>Other (type it)</option>
                      </select>
                      {r.brandOther && <input value={r.brand} onChange={(e) => set(r.id, { brand: e.target.value })} maxLength={80} placeholder="Type the brand" className={`${field.input} mt-1.5 ${err.brand ? "border-red-400" : ""}`} aria-label={`${n} brand name`} />}
                      <Err msg={err.brand} />
                    </div>
                    <div className="min-w-0">
                      <select value={r.color} onChange={(e) => set(r.id, { color: e.target.value })} className={`${field.input} ${err.color ? "border-red-400" : ""}`} aria-label={`${n} color`}>
                        <option value="">Color…</option>
                        {withSaved(lists.colors, r.color).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <Err msg={err.color} />
                    </div>
                    <div className="min-w-0">
                      <select value={r.packing} onChange={(e) => set(r.id, { packing: e.target.value })} className={`${field.input} ${err.packing ? "border-red-400" : ""}`} aria-label={`${n} packing`}>
                        <option value="">Packing…</option>
                        {withSaved(lists.packing, r.packing).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <Err msg={err.packing} />
                    </div>
                    <div className="min-w-0">
                      <input type="number" inputMode="numeric" min={1} max={QTY_MAX} step={1} value={r.qty} onChange={(e) => set(r.id, { qty: e.target.value })} placeholder="Qty" className={`${field.input} ${err.qty ? "border-red-400" : ""}`} aria-label={`${n} quantity`} />
                      <Err msg={err.qty} />
                    </div>
                  </div>
                  {isRep && (
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
                      <textarea value={r.reason} onChange={(e) => set(r.id, { reason: e.target.value })} rows={1} maxLength={REASON_MAX} placeholder="Reason for replacement (optional)" className={`${field.input} min-h-10 resize-y`} aria-label={`${n} reason for replacement`} />
                      <ReplacementPhoto photoId={r.photoId} onChange={(photoId) => set(r.id, { photoId })} onBusy={(busy) => set(r.id, { uploading: busy })} label={n} />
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
