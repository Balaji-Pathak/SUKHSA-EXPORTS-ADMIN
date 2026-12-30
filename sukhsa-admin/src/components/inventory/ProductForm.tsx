"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { COMPANY } from "@/lib/company";
import { LEVEL_KEYS, UOMS, UOM_LABEL, levelsProblem, type StockLevels, type Uom } from "@/lib/inventory/catalog";
import { GLASS_OPTIONS, MILL_SIZES, MODEL_SPEC_KEYS, TAPA_OPTIONS, VARIANTS, applyExtraOptions, codeOfModel, fieldOf, isBT, isOpenVariant, isSimple, optionsFor, variantLabel, type ExtraOption } from "@/lib/orders/fields";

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
/** Sukhsa: a finished chakki can be described with the order form's fields (they fill the name and description). */
const CHAKKI_DETAILS = !COMPANY.stoneOrders;
const isFinished = (name?: string) => !!name && /finished/i.test(name) && !/semi/i.test(name);

type Spec = { size: string; variant: string; plate: string; glass: string; millSize: string; tapa: string; color: string } & Record<(typeof MODEL_SPEC_KEYS)[number], string>;
const blankSpec = (): Spec => ({ size: "", variant: "", plate: "", glass: "", millSize: "", tapa: "", color: "", ...(Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, ""])) as Record<(typeof MODEL_SPEC_KEYS)[number], string>) });
/** The fields that apply to the chosen size, as label / value pairs (only the ones filled in). */
function specLines(x: Spec): [string, string][] {
  if (!x.size) return [];
  const simple = isSimple(x.size);
  const list: [string, string][] = [["Size", x.size]];
  if (simple) {
    if (x.millSize) list.push(["Size in MM", x.millSize]);
  } else {
    if (x.variant) list.push(["Variant", variantLabel(x.variant)]);
    if (x.plate) list.push(["Plate", x.plate]);
    if (x.glass) list.push(["Glass", x.glass]);
    for (const k of MODEL_SPEC_KEYS) if (x[k]) list.push([fieldOf(k).label, x[k]]);
    if (x.tapa) list.push(["Tapa", x.tapa]);
  }
  if (x.color) list.push(["Color", x.color]);
  return list;
}
/** "14JT 3MM E - 30MM" (like a model's name), from what is filled in. */
const nameOf = (x: Spec) => (x.size ? codeOfModel({ ...x, glass: x.glass || null, shaft: x.shaft || null }) : "");

/**
 * Add or edit a product. The category decides whether it keeps stock.
 * While the product has stock, only stock-keeping categories can be picked (the server checks it too).
 */
export function ProductForm({ categories, product, onDone, options }: { categories: CategoryOption[]; product?: ProductValues; onDone: (id: string) => void; options?: ExtraOption[] }) {
  // Choices added in Product Master (for the chakki fields)
  if (options) applyExtraOptions(options);
  const editing = !!product;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const usable = categories.filter((c) => c.active || c._id === product?.categoryId);
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const hasStock = (product?.stockQty ?? 0) !== 0;
  const category = categories.find((x) => x._id === categoryId);
  const tracksStock = category?.tracksStock ?? false;
  // Chakki details (adding a Finished Goods product): they fill the name and description until those are typed by hand
  const chakki = CHAKKI_DETAILS && !editing && isFinished(category?.name);
  const [spec, setSpec] = useState<Spec>(blankSpec);
  const [name, setName] = useState(product?.name ?? "");
  const [nameTyped, setNameTyped] = useState(editing);
  const [desc, setDesc] = useState(product?.description ?? "");
  const [descTyped, setDescTyped] = useState(editing);
  const lines = chakki ? specLines(spec) : [];
  const autoName = chakki ? nameOf(spec) : "";
  const autoDesc = lines.map(([l, v]) => `${l}: ${v}`).join(" · ");
  const shownName = nameTyped || !autoName ? name : autoName;
  const shownDesc = descTyped || !autoDesc ? desc : autoDesc.slice(0, 500);
  const setS = (k: keyof Spec, v: string) =>
    setSpec((x) => {
      const n = { ...x, [k]: v };
      if (k === "size") {
        // Fields that don't belong to the new size are cleared
        if (isSimple(v)) return { ...blankSpec(), size: v, color: x.color };
        n.millSize = "";
        if (isBT(v)) n.variant = "";
        else n.glass = "";
        for (const f of MODEL_SPEC_KEYS) if (n[f] && !optionsFor(f, v, n.variant).includes(n[f])) n[f] = "";
      }
      return n;
    });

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
        <input name="name" required minLength={2} maxLength={160} value={shownName} onChange={(e) => { setName(e.target.value); setNameTyped(true); }} placeholder={'e.g. 14JT HANDI 35MM or Angle 40x5'} className={field.input} data-autofocus />
        <span className={field.hint}>
          {chakki && autoName && !nameTyped ? "Made from the chakki details below. Type to change it. " : ""}Must be unique. Case, spaces and * / x don&apos;t make a new name (&quot;Angle 32*14G&quot; = &quot;ANGLE 32x14G&quot;).
        </span>
        {chakki && nameTyped && autoName && name.trim().toUpperCase() !== autoName.toUpperCase() && (
          <button type="button" onClick={() => setNameTyped(false)} className="mt-1 text-xs font-semibold text-brand hover:underline">Use {autoName}</button>
        )}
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

      {chakki && <ChakkiDetails spec={spec} set={setS} />}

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
        <textarea name="description" rows={chakki && autoDesc ? 3 : 2} maxLength={500} value={shownDesc} onChange={(e) => { setDesc(e.target.value); setDescTyped(true); }} className={field.input} />
        {chakki && autoDesc && !descTyped && <span className={field.hint}>Written from the chakki details. Type to change it.</span>}
        {chakki && descTyped && autoDesc && (
          <button type="button" onClick={() => setDescTyped(false)} className="mt-1 text-xs font-semibold text-brand hover:underline">Write it from the chakki details again</button>
        )}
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

/**
 * The order form's fields for a finished chakki (all optional): Size, then the fields that apply to it.
 * 3 Leg Mill / Fix Stone / Runner Stone: only a size in MM and Color.
 */
function ChakkiDetails({ spec, set }: { spec: Spec; set: (k: keyof Spec, v: string) => void }) {
  const simple = isSimple(spec.size);
  const pick = (k: keyof Spec, label: string, list: string[], none = "Not given") => (
    <label key={k} className="block min-w-0">
      <span className={field.label}>{label}</span>
      <select value={spec[k]} onChange={(e) => set(k, e.target.value)} className={field.input}>
        <option value="">{none}</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
  return (
    <fieldset className="rounded-2xl border border-line p-4">
      <legend className="px-1.5 text-sm font-bold text-ink">Chakki details (optional)</legend>
      <p className="mb-3 text-xs text-ink-faint">The same choices as the order form. Pick only what applies: they fill the product name and description.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {pick("size", "Size", fieldOf("size").options, "Choose…")}
        {spec.size && simple && pick("millSize", "Size in MM", MILL_SIZES)}
        {spec.size && !simple && (
          <>
            {!isBT(spec.size) && (
              <label className="block min-w-0">
                <span className={field.label}>Variant</span>
                <select value={spec.variant} onChange={(e) => set("variant", e.target.value)} className={field.input}>
                  <option value="">None</option>
                  {VARIANTS.map((v) => <option key={v.code} value={v.code}>{v.label}</option>)}
                </select>
              </label>
            )}
            {!isOpenVariant(spec.variant) && pick("plate", "Plate", fieldOf("plate").options)}
            {isBT(spec.size) && pick("glass", "Glass", GLASS_OPTIONS)}
            {MODEL_SPEC_KEYS.map((k) => pick(k, fieldOf(k).label, optionsFor(k, spec.size, spec.variant)))}
            {pick("tapa", "Tapa", TAPA_OPTIONS, "None")}
          </>
        )}
        {spec.size && pick("color", "Color", fieldOf("color").options)}
      </div>
    </fieldset>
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
export function NewProductForm({ categories, options }: { categories: CategoryOption[]; options?: ExtraOption[] }) {
  const router = useRouter();
  return <ProductForm categories={categories} options={options} onDone={(id) => router.push(`/inventory/products/${id}?added=1`)} />;
}
