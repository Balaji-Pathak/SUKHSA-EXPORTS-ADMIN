"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { PRODUCT_TYPES, TYPE_LABEL, UOMS, UOM_LABEL, isStocked, type ProductType, type Uom } from "@/lib/inventory/catalog";

export interface CategoryOption {
  _id: string;
  name: string;
  defaultType: ProductType;
  active: boolean;
}
export interface ProductValues {
  _id: string;
  name: string;
  categoryId: string;
  type: ProductType;
  uom: Uom;
  salePrice: number;
  reorderLevel: number | null;
  stockQty: number;
  description: string;
}

const TYPE_HINT: Record<ProductType, string> = {
  raw_material: "Bought and used in production. Keeps stock.",
  semi_finished: "Made in-house, used in a finished product. Keeps stock.",
  finished_good: "Ready to sell. Keeps stock.",
  service: "Work we charge for (e.g. delivery). No stock.",
  non_inventory: "Payments and other lines that aren't goods. No stock.",
};

/**
 * Add or edit a product. Picking a category sets its default type (until the type is picked by hand).
 * The unit and a no-stock type can't be chosen while the product has stock (the server checks it too).
 */
export function ProductForm({ categories, product, onDone }: { categories: CategoryOption[]; product?: ProductValues; onDone: (id: string) => void }) {
  const editing = !!product;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const usable = categories.filter((c) => c.active || c._id === product?.categoryId);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [type, setType] = useState<ProductType | "">(product?.type ?? "");
  const [typeTouched, setTypeTouched] = useState(editing);
  const hasStock = (product?.stockQty ?? 0) !== 0;

  const pickCategory = (id: string) => {
    setCategoryId(id);
    const c = categories.find((x) => x._id === id);
    if (c && !typeTouched) setType(c.defaultType);
  };

  const submit = (fd: FormData) => {
    setError(null);
    const reorder = String(fd.get("reorderLevel") ?? "").trim();
    const body = {
      name: String(fd.get("name") ?? ""),
      categoryId,
      type,
      uom: String(fd.get("uom") ?? ""),
      salePrice: Number(fd.get("salePrice") || 0),
      reorderLevel: type && isStocked(type) && reorder !== "" ? Number(reorder) : null,
      description: String(fd.get("description") ?? ""),
    };
    if (!body.categoryId) return setError("Choose a category");
    if (!body.type) return setError("Choose a product type");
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
          <select value={categoryId} onChange={(e) => pickCategory(e.target.value)} required className={field.input}>
            <option value="" disabled>
              Choose a category
            </option>
            {usable.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
                {!c.active ? " (off)" : ""}
              </option>
            ))}
          </select>
          {!usable.length && <span className={`${field.hint} text-red-600!`}>Add a category first (Products &amp; Inventory → Categories).</span>}
        </label>
        <label className="block">
          <span className={field.label}>Unit (UOM)</span>
          <select name="uom" required defaultValue={product?.uom ?? ""} disabled={hasStock} className={field.input}>
            <option value="" disabled>
              Choose a unit
            </option>
            {UOMS.map((u) => (
              <option key={u} value={u}>
                {UOM_LABEL[u]}
              </option>
            ))}
          </select>
          {hasStock && (
            <>
              <input type="hidden" name="uom" value={product!.uom} />
              <span className={field.hint}>Locked while there is stock ({product!.stockQty} {product!.uom}).</span>
            </>
          )}
        </label>
      </div>

      <fieldset>
        <legend className={field.label}>Type</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PRODUCT_TYPES.map((t) => {
            const blocked = hasStock && !isStocked(t);
            return (
              <label
                key={t}
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition ${
                  type === t ? "border-brand bg-brand-soft/60" : "border-line hover:border-brand/40"
                } ${blocked ? "cursor-not-allowed opacity-50" : ""}`}
              >
                <input
                  type="radio"
                  name="type"
                  value={t}
                  checked={type === t}
                  disabled={blocked}
                  onChange={() => {
                    setType(t);
                    setTypeTouched(true);
                  }}
                  className="mt-0.5 accent-[var(--color-brand)]"
                />
                <span>
                  <span className="block font-semibold text-ink">{TYPE_LABEL[t]}</span>
                  <span className="block text-xs text-ink-faint">{blocked ? "Bring the stock to 0 first" : TYPE_HINT[t]}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Sale price (₹ per unit)</span>
          <input name="salePrice" type="number" min={0} step="0.01" inputMode="decimal" defaultValue={product?.salePrice ?? 0} className={field.input} />
          <span className={field.hint}>0 = not set yet</span>
        </label>
        {type && isStocked(type) && (
          <label className="block">
            <span className={field.label}>Reorder level (optional)</span>
            <input name="reorderLevel" type="number" min={0} step="any" inputMode="decimal" defaultValue={product?.reorderLevel ?? ""} placeholder="e.g. 50" className={field.input} />
            <span className={field.hint}>Shown as low stock at or below this</span>
          </label>
        )}
      </div>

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
