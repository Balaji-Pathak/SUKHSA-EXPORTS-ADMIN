"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { COMPANY } from "@/lib/company";
import { LEVEL_KEYS, UOMS, UOM_LABEL, levelsProblem, type StockLevels, type Uom } from "@/lib/inventory/catalog";

export interface CategoryOption {
  _id: string;
  name: string;
  tracksStock: boolean;
  active: boolean;
}
export interface ProductValues extends StockLevels {
  _id: string;
  name: string;
  categoryId: string;
  uom: Uom | null;
  /** Sarvottam only */
  size?: string | null;
  weight?: number | null;
  salePrice: number;
  stockQty: number;
  description: string;
}

/** Sarvottam: products have Size and Weight, and the unit may be left blank. */
const SIZE_WEIGHT = !!COMPANY.productSizeWeight;

/**
 * Add or edit a product. The category decides whether it keeps stock.
 * While the product has stock, only stock-keeping categories can be picked (the server checks it too).
 */
export function ProductForm({ categories, product, onDone }: { categories: CategoryOption[]; product?: ProductValues; onDone: (id: string) => void }) {
  const editing = !!product;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const usable = categories.filter((c) => c.active || c._id === product?.categoryId);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const hasStock = (product?.stockQty ?? 0) !== 0;
  const category = categories.find((x) => x._id === categoryId);
  const tracksStock = category?.tracksStock ?? false;

  const submit = (fd: FormData) => {
    setError(null);
    const levels = Object.fromEntries(
      LEVEL_KEYS.map((k) => {
        const v = String(fd.get(k) ?? "").trim();
        return [k, tracksStock && v !== "" ? Number(v) : null];
      }),
    ) as unknown as StockLevels;
    const body = {
      name: String(fd.get("name") ?? ""),
      categoryId,
      uom: String(fd.get("uom") ?? ""),
      ...(SIZE_WEIGHT ? { size: String(fd.get("size") ?? ""), weight: String(fd.get("weight") ?? "").trim() } : {}),
      salePrice: Number(fd.get("salePrice") || 0),
      ...levels,
      description: String(fd.get("description") ?? ""),
    };
    if (!body.categoryId) return setError("Choose a category");
    const bad = levelsProblem(levels);
    if (bad) return setError(bad);
    start(async () => {
      try {
        const res = editing
          ? await api<{ product: { _id: string } }>(`/api/v1/inventory/products/${product!._id}`, { method: "PATCH", body })
          : await api<{ product: { _id: string } }>("/api/v1/inventory/products", { body });
        onDone(res.product._id);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <form action={submit} className="space-y-4">
      <label className="block">
        <span className={field.label}>Product name</span>
        <input name="name" required minLength={2} maxLength={160} defaultValue={product?.name} placeholder={'e.g. 14JT HANDI 35MM or Angle 40x5'} className={field.input} data-autofocus />
        <span className={field.hint}>Must be unique. Case, spaces and * / x don&apos;t make a new name (&quot;Angle 32*14G&quot; = &quot;ANGLE 32x14G&quot;).</span>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Category</span>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required className={field.input}>
            <option value="" disabled>
              Choose a category
            </option>
            {usable.map((c) => (
              <option key={c._id} value={c._id} disabled={hasStock && !c.tracksStock}>
                {c.name}
                {!c.active ? " (inactive)" : ""}
                {hasStock && !c.tracksStock ? " (stock not tracked)" : ""}
              </option>
            ))}
          </select>
          {category && <span className={field.hint}>{tracksStock ? "Stock is tracked" : "Stock is not tracked (services and charges)"}</span>}
          {!usable.length && <span className={`${field.hint} text-red-600!`}>Add a category first (Products &amp; Inventory → Categories).</span>}
        </label>
        <label className="block">
          <span className={field.label}>Unit</span>
          <select name="uom" required={!SIZE_WEIGHT} defaultValue={product?.uom ?? ""} className={field.input}>
            <option value="" disabled={!SIZE_WEIGHT}>
              {SIZE_WEIGHT ? "No unit" : "Choose a unit"}
            </option>
            {UOMS.map((u) => (
              <option key={u} value={u}>
                {UOM_LABEL[u]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {SIZE_WEIGHT && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={field.label}>Size in MM (optional)</span>
            <input name="size" maxLength={60} defaultValue={product?.size ?? ""} placeholder="e.g. 2615*50*2.5" className={field.input} />
          </label>
          <label className="block">
            <span className={field.label}>Weight (optional)</span>
            <input name="weight" type="number" min={0} step="any" inputMode="decimal" defaultValue={product?.weight ?? ""} placeholder="e.g. 117.5" className={field.input} />
          </label>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Sale price (₹ per unit)</span>
          <input name="salePrice" type="number" min={0} step="0.01" inputMode="decimal" defaultValue={product?.salePrice ?? 0} className={field.input} />
          <span className={field.hint}>0 = not set yet</span>
        </label>
      </div>

      {tracksStock && (
        <fieldset className="rounded-2xl border border-line p-4">
          <legend className="px-1.5 text-sm font-bold text-ink">Stock levels (optional)</legend>
          <div className="grid grid-cols-2 gap-4">
            {(
              [
                ["minStock", "Minimum stock", "e.g. 10", "Keep at least this much"],
                ["maxStock", "Maximum stock", "e.g. 50", "Don't keep more than this"],
                ["criticalStock", "Critical stock", "e.g. 5", "Below this, it shows in Needs attention"],
                ["leadTimeDays", "Lead time (days)", "e.g. 15", "Average days to receive it after ordering"],
              ] as const
            ).map(([k, label, eg, hint]) => (
              <label key={k} className="block">
                <span className={field.label}>{label}</span>
                <input name={k} type="number" min={0} max={k === "leadTimeDays" ? 730 : undefined} step={k === "leadTimeDays" ? 1 : "any"} inputMode="decimal" defaultValue={product?.[k] ?? ""} placeholder={eg} className={field.input} />
                <span className={field.hint}>{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <label className="block">
        <span className={field.label}>Description (optional)</span>
        <textarea name="description" rows={2} maxLength={500} defaultValue={product?.description} className={field.input} />
      </label>

      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add product"}
        </button>
      </div>
    </form>
  );
}

/** Edit button + dialog (product list and product page). */
export function EditProductButton({ categories, product, compact = false }: { categories: CategoryOption[]; product: ProductValues; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={compact ? btn.ghost : btn.secondary} aria-label={`Edit ${product.name}`}>
        <Pencil className={compact ? "size-3.5" : "size-4"} /> Edit
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Edit ${product.name}`} subtitle="Changes are saved to the activity log.">
        <ProductForm
          categories={categories}
          product={product}
          onDone={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}

/** The Add Product page: after saving, open the new product. */
export function NewProductForm({ categories }: { categories: CategoryOption[] }) {
  const router = useRouter();
  return <ProductForm categories={categories} onDone={(id) => router.push(`/inventory/products/${id}?added=1`)} />;
}
