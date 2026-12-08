"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { UOMS, UOM_LABEL, type Uom } from "@/lib/inventory/catalog";

export interface CategoryOption {
  _id: string;
  name: string;
  tracksStock: boolean;
  active: boolean;
}
export interface ProductValues {
  _id: string;
  name: string;
  categoryId: string;
  uom: Uom;
  salePrice: number;
  reorderLevel: number | null;
  stockQty: number;
  description: string;
}

/**
 * Add or edit a product. The category decides whether it keeps stock.
 * While the product has stock, the unit is locked and only stock-keeping categories can be picked (the server checks it too).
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
    const reorder = String(fd.get("reorderLevel") ?? "").trim();
    const body = {
      name: String(fd.get("name") ?? ""),
      categoryId,
      uom: String(fd.get("uom") ?? ""),
      salePrice: Number(fd.get("salePrice") || 0),
      reorderLevel: tracksStock && reorder !== "" ? Number(reorder) : null,
      description: String(fd.get("description") ?? ""),
    };
    if (!body.categoryId) return setError("Choose a category");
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
                {!c.active ? " (off)" : ""}
                {hasStock && !c.tracksStock ? " (keeps no stock)" : ""}
              </option>
            ))}
          </select>
          {category && <span className={field.hint}>{tracksStock ? "Keeps stock" : "No stock (services, charges and other non-inventory lines)"}</span>}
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

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Sale price (₹ per unit)</span>
          <input name="salePrice" type="number" min={0} step="0.01" inputMode="decimal" defaultValue={product?.salePrice ?? 0} className={field.input} />
          <span className={field.hint}>0 = not set yet</span>
        </label>
        {tracksStock && (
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
