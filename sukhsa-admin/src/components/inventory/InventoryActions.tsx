"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownToLine, Pencil, Plus, Power, Scale, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { WHOLE_UOMS, fmtQty, type Uom } from "@/lib/inventory/catalog";

// ---------- list filters ----------

/** Set one query parameter (empty = remove it) and go back to page 1. */
function useSetParam() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (name: string, value: string) => {
    const q = new URLSearchParams(sp.toString());
    if (value) q.set(name, value);
    else q.delete(name);
    q.delete("page");
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
}

/** A select that updates one query parameter. `compact` = small, for a table's filter row. */
export function FilterSelect({ name, value, options, label, compact = false }: { name: string; value: string; options: { value: string; label: string }[]; label: string; compact?: boolean }) {
  const setParam = useSetParam();
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => setParam(name, e.target.value)}
      className={compact ? `${field.input} w-full min-w-0 px-2 py-1.5 text-xs font-normal ${value ? "border-brand" : ""}` : `${field.input} w-auto py-2`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// ---------- categories ----------

export interface CategoryRow {
  _id: string;
  name: string;
  tracksStock: boolean;
  description: string;
  active: boolean;
  products: number;
}

/** Add a category, or edit one (pass `category`). */
export function CategoryDialog({ category }: { category?: CategoryRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const editing = !!category;

  const submit = (fd: FormData) => {
    setError(null);
    const body = { name: String(fd.get("name") ?? ""), tracksStock: fd.get("tracksStock") === "1", description: String(fd.get("description") ?? "") };
    start(async () => {
      try {
        if (editing) await api(`/api/v1/inventory/categories/${category!._id}`, { method: "PATCH", body });
        else await api("/api/v1/inventory/categories", { body });
        setOpen(false);
        toast(editing ? "Category saved" : "Category added");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true); }} className={editing ? btn.ghost : btn.primary}>
        {editing ? <Pencil className="size-3.5" /> : <Plus className="size-4" />} {editing ? "Edit" : "Add category"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${category!.name}` : "Add category"} subtitle="Products are grouped, filtered and shown in tabs by category.">
        <form action={submit} className="space-y-4">
          <label className="block">
            <span className={field.label}>Category name</span>
            <input name="name" required minLength={2} maxLength={80} defaultValue={category?.name} placeholder="e.g. Bearings, Castings, Paint" className={field.input} data-autofocus />
          </label>
          <label className="block">
            <span className={field.label}>Stock</span>
            <select name="tracksStock" required defaultValue={category && !category.tracksStock ? "0" : "1"} className={field.input}>
              <option value="1">Keeps stock (goods: raw material, paint, finished goods …)</option>
              <option value="0">No stock (services, charges, deposits …)</option>
            </select>
            {editing && category!.products > 0 && <span className={field.hint}>Applies to all {category!.products} product(s) in it. Switching to No stock needs their stock at 0.</span>}
          </label>
          <label className="block">
            <span className={field.label}>Description (optional)</span>
            <textarea name="description" rows={2} maxLength={300} defaultValue={category?.description} className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn.primary}>
              {pending ? "Saving…" : editing ? "Save" : "Add category"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** Switch a category on / off, or delete an empty one. */
export function CategoryActions({ category }: { category: CategoryRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<unknown>, done: string) =>
    start(async () => {
      try {
        await fn();
        toast(done);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={pending}
        className={btn.ghost}
        onClick={() => run(() => api(`/api/v1/inventory/categories/${category._id}`, { method: "PATCH", body: { active: !category.active } }), category.active ? "Category switched off" : "Category switched on")}
        title={category.active ? "Hide it when adding products" : "Use it again"}
      >
        <Power className="size-3.5" /> {category.active ? "Switch off" : "Switch on"}
      </button>
      {category.products === 0 && (
        <button
          type="button"
          disabled={pending}
          className={`${btn.ghost} hover:text-red-600!`}
          onClick={async () => {
            if (await confirmDialog({ title: `Delete ${category.name}?`, message: "It has no products. This can't be undone.", confirmLabel: "Delete", tone: "danger" }))
              run(() => api(`/api/v1/inventory/categories/${category._id}`, { method: "DELETE" }), "Category deleted");
          }}
        >
          <Trash2 className="size-3.5" /> Delete
        </button>
      )}
    </span>
  );
}

// ---------- product status ----------

/** Switch a product on / off; delete one that has no stock history. */
export function ProductStatusActions({ id, name, active, canDelete }: { id: string; name: string; active: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className={btn.secondary}
        onClick={() =>
          start(async () => {
            try {
              await api(`/api/v1/inventory/products/${id}`, { method: "PATCH", body: { active: !active } });
              toast(active ? `${name} switched off` : `${name} switched on`);
              router.refresh();
            } catch (e) {
              toast((e as Error).message, "error");
            }
          })
        }
      >
        <Power className="size-4" /> {active ? "Switch off" : "Switch on"}
      </button>
      {canDelete && (
        <button
          type="button"
          disabled={pending}
          className={btn.danger}
          onClick={async () => {
            if (!(await confirmDialog({ title: `Delete ${name}?`, message: "It has no stock history. This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
            start(async () => {
              try {
                await api(`/api/v1/inventory/products/${id}`, { method: "DELETE" });
                toast(`${name} deleted`);
                router.push("/inventory/products");
                router.refresh();
              } catch (e) {
                toast((e as Error).message, "error");
              }
            });
          }}
        >
          <Trash2 className="size-4" /> Delete
        </button>
      )}
    </>
  );
}

// ---------- stock ----------

type Mode = "add" | "remove" | "count" | "opening";
const MODE_LABEL: Record<Mode, string> = { opening: "Opening stock", add: "Add", remove: "Remove", count: "Physical count" };
const MODE_HINT: Record<Mode, string> = {
  opening: "The stock on hand when you start using the app. Only before any other change.",
  add: "Goods came in (found, returned, received without a purchase entry).",
  remove: "Goods went out (damaged, scrapped, used, given away).",
  count: "Set the stock to what was counted; the difference is recorded.",
};

/** Change stock: opening (first time), add, remove or set to a counted quantity. */
export function StockDialog({
  product,
  hasHistory,
  compact = false,
}: {
  product: { _id: string; name: string; uom: Uom; stockQty: number };
  hasHistory: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const modes: Mode[] = hasHistory ? ["add", "remove", "count"] : ["opening", "add", "remove", "count"];
  const [mode, setMode] = useState<Mode>(modes[0]!);
  const [qty, setQty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = Number(qty);
  const after = qty === "" || !Number.isFinite(n) ? null : mode === "add" || mode === "opening" ? product.stockQty + n : mode === "remove" ? product.stockQty - n : n;
  const whole = WHOLE_UOMS.includes(product.uom);

  const submit = (fd: FormData) => {
    setError(null);
    start(async () => {
      try {
        await api(`/api/v1/inventory/products/${product._id}/stock`, { body: { mode, qty: Number(qty), note: String(fd.get("note") ?? "") } });
        setOpen(false);
        setQty("");
        toast(`Stock of ${product.name} saved`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setMode(modes[0]!);
          setOpen(true);
        }}
        className={compact ? btn.ghost : btn.secondary}
      >
        {compact ? <Scale className="size-3.5" /> : <ArrowDownToLine className="size-4" />} {compact ? "Adjust" : "Change stock"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Stock · ${product.name}`} subtitle={`Now ${fmtQty(product.stockQty)} ${product.uom}. Every change is kept in Stock Movements.`}>
        <form action={submit} className="space-y-4">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind of change">
            {modes.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${mode === m ? "bg-ink text-bg" : "bg-surface-2 text-ink-soft hover:text-ink"}`}
              >
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
          <p className="text-xs text-ink-faint">{MODE_HINT[mode]}</p>
          <label className="block">
            <span className={field.label}>{mode === "count" ? `Counted quantity (${product.uom})` : `Quantity (${product.uom})`}</span>
            <input
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              type="number"
              min={0}
              step={whole ? 1 : "0.001"}
              inputMode="decimal"
              required
              className={field.input}
              data-autofocus
            />
            {after !== null && (
              <span className={`${field.hint} ${after < 0 ? "text-red-600!" : ""}`}>
                Stock after: {fmtQty(Math.round(after * 1000) / 1000)} {product.uom}
                {after < 0 ? " (not enough stock)" : ""}
              </span>
            )}
          </label>
          <label className="block">
            <span className={field.label}>Reason {mode === "remove" || mode === "count" ? "" : "(optional)"}</span>
            <input name="note" maxLength={300} required={mode === "remove" || mode === "count"} placeholder={mode === "remove" ? "e.g. damaged in transit" : mode === "count" ? "e.g. monthly count" : "e.g. opening count on 1 Dec"} className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end">
            <button type="submit" disabled={pending || qty === "" || (after !== null && after < 0)} className={btn.primary}>
              {pending ? "Saving…" : "Save stock"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
