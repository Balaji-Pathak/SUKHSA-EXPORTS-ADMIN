"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PackagePlus } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { UOMS, UOM_LABEL } from "@/lib/inventory/catalog";
import type { ProductOption } from "@/lib/services/purchase";
import { ItemPicker } from "./ItemPicker";

export interface CategoryOption {
  id: string;
  name: string;
  tracksStock: boolean;
}

/**
 * A PO line typed by hand: create it as a new Inventory product (name, category, unit) or pick an existing one, and
 * link it to the line. From then on its good qty goes into stock.
 */
export function LinkToInventory({ poId, item, categories, products }: { poId: string; item: { id: string; name: string; uom: string }; categories: CategoryOption[]; products: ProductOption[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState(item.name);
  const [categoryId, setCategory] = useState("");
  const unit = item.uom.toUpperCase();
  const [uom, setUom] = useState<string>((UOMS as readonly string[]).includes(unit) ? unit : "");
  const [pick, setPick] = useState<ProductOption | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cat = categories.find((c) => c.id === categoryId);

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${btn.ghost} mt-1 px-0! text-brand!`}>
        <PackagePlus className="size-3.5" /> Add to Inventory
      </button>
    );

  const save = () => {
    setError(null);
    if (mode === "existing" && !pick) return setError("Pick the product from the list");
    if (mode === "new" && (!name.trim() || !categoryId || !uom)) return setError("Enter the name, and choose the category and unit");
    start(async () => {
      try {
        const body = mode === "existing" ? { mode, productId: pick!.id } : { mode, product: { name, categoryId, uom } };
        const r = await api<{ product: { code: string; name: string; tracksStock: boolean } }>(`/api/v1/purchase-orders/${poId}/items/${item.id}/link`, { body });
        toast(`${item.name} linked to ${r.product.code} ${r.product.name}${r.product.tracksStock ? "" : " (its category keeps no stock)"}`);
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <div className="mt-2 space-y-3 rounded-xl border border-brand/30 bg-brand-soft/30 p-3">
      <div className="inline-flex gap-1 rounded-xl border border-line bg-surface p-1 text-xs font-semibold">
        {(["new", "existing"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={`rounded-lg px-2.5 py-1 transition ${mode === m ? "bg-brand text-on-brand" : "text-ink-soft hover:text-ink"}`}>
            {m === "new" ? "Create new product" : "Pick existing product"}
          </button>
        ))}
      </div>
      {mode === "new" ? (
        <div className="grid gap-2.5 sm:grid-cols-3">
          <label className="block sm:col-span-3">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Product name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} className={field.input} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Category</span>
            <select value={categoryId} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className={field.input}>
              <option value="">Choose category…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.tracksStock ? "" : " (keeps no stock)"}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Unit</span>
            <select value={uom} onChange={(e) => setUom(e.target.value)} aria-label="Unit" className={field.input}>
              <option value="">Choose…</option>
              {UOMS.map((u) => (
                <option key={u} value={u}>
                  {UOM_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
          {cat && !cat.tracksStock && <p className="text-xs text-accent sm:col-span-3">{cat.name} keeps no stock, so this item will still be recorded on the PO only.</p>}
        </div>
      ) : (
        <ItemPicker products={products} allProducts={products} productId={pick?.id ?? null} text={text} onPick={(p) => { setPick(p); setText(p.name); }} onType={(t) => { setText(t); setPick(null); }} label="Product" placeholder="Type the code or name" emptyHint="Not there? Use Create new product." />
      )}
      {error && <div className="text-xs font-semibold text-red-600">{error}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className={btn.ghost}>
          Cancel
        </button>
        <button type="button" onClick={save} disabled={pending} className={`${btn.primary} px-3! py-1.5!`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <PackagePlus className="size-4" />} {mode === "new" ? "Create and link" : "Link"}
        </button>
      </div>
    </div>
  );
}
