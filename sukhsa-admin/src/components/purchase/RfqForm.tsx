"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, Boxes, Check, ClipboardList, Package, PencilRuler, Plus, Search, Trash2, Truck, UserPlus } from "lucide-react";
import { Card, btn, field } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client/api";
import { toast } from "@/components/ui/dialogs";
import { UOMS } from "@/lib/inventory/catalog";
import { GST_RATES, money, phoneLabel } from "@/lib/purchase/rfq";
import { poFigures } from "@/lib/purchase/po";
import type { ProductOption, RfqView, VendorView } from "@/lib/services/purchase";
import { VendorForm } from "./VendorsPanel";
import { ItemPicker } from "./ItemPicker";
import type { CategoryOption } from "@/components/inventory/ProductForm";

/**
 * One RFQ item. "existing" = an Inventory product picked from the list (its unit comes with it); "new" = an item filled in
 * here (name, category, unit), sent as it is or first saved to Inventory with "Save as product".
 */
type Line = { key: string; id?: string; mode: "existing" | "new"; productId: string | null; text: string; categoryId: string; uom: string; quantity: string; spec: string; rate: string };

const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
let n = 0;
const newKey = () => `l${++n}`;
const blank = (categoryId = ""): Line => ({ key: newKey(), mode: "existing", productId: null, text: "", categoryId, uom: "PCS", quantity: "", spec: "", rate: "" });
/** The item search covers Raw Material and Semi-Finished: one of them, or both ("Mix"). */
type Filter = "raw" | "semi" | "mix";
const isRaw = (c: string) => /raw/i.test(c);
const isSemi = (c: string) => /semi/i.test(c);

/**
 * New / edit Request for Quotation, in three parts: the details (dates, delivery, terms), the items (an inventory
 * product picked by code or name, or any item typed in, with unit, quantity and spec) and the vendors to ask
 * (optional: with none, a plain copy is shared with anyone).
 * mode "po": the same form makes a direct Purchase Order (no RFQ): one vendor, and the rate of each item typed in.
 */
export function RfqForm({
  mode = "rfq",
  rfq,
  products: initialProducts,
  categories,
  canCreateProduct,
  vendors,
  today,
  defaults,
}: {
  /** "po" = a direct Purchase Order: one vendor and a rate for each item */
  mode?: "rfq" | "po";
  rfq: RfqView | null;
  products: ProductOption[];
  /** Inventory categories (for the filter and a new product) */
  categories: CategoryOption[];
  /** Admin / CEO: may add a product to Inventory from here */
  canCreateProduct: boolean;
  vendors: VendorView[];
  today: string;
  defaults: { dueDate: string; deliveryPlace: string };
}) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() =>
    rfq
      ? rfq.items.map((i) => ({ key: newKey(), id: i.id, mode: i.productId ? "existing" : "new", productId: i.productId, text: i.name, categoryId: "", uom: i.uom, quantity: String(i.quantity), spec: i.spec ?? "", rate: "" }))
      : [blank()],
  );
  const [picked, setPicked] = useState<string[]>(() => rfq?.vendors.map((v) => v.vendorId) ?? []);
  const [vq, setVq] = useState("");
  const [addingVendor, setAddingVendor] = useState(false);
  const [products, setProducts] = useState(initialProducts);
  // Item search: Raw Material, Semi-Finished, or both (Mix)
  const [filter, setFilter] = useState<Filter>("mix");
  const searchable = useMemo(
    () => products.filter((p) => (filter === "raw" ? isRaw(p.category) : filter === "semi" ? isSemi(p.category) : isRaw(p.category) || isSemi(p.category))),
    [products, filter],
  );
  const counts = { raw: products.filter((p) => isRaw(p.category)).length, semi: products.filter((p) => isSemi(p.category)).length };
  // A new item's category: Raw Material or Semi-Finished (the filter's, Raw Material for Mix)
  const itemCategories = categories.filter((c) => c.active && (isRaw(c.name) || isSemi(c.name)));
  const defaultCategory = (itemCategories.find((c) => (filter === "semi" ? isSemi(c.name) : isRaw(c.name))) ?? itemCategories[0])?._id ?? "";
  const [saving, setSaving] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const quoted = new Set(rfq?.vendors.filter((v) => v.quote).map((v) => v.vendorId));
  const po = mode === "po";
  const [gst, setGst] = useState("18");
  const [freight, setFreight] = useState("");
  const filled = lines.filter((l) => l.text.trim() || l.quantity);
  const totals = poFigures(
    filled.map((l) => ({ rate: Number(l.rate) || 0, quantity: Number(l.quantity) || 0 })),
    Number(gst) || 0,
    Number(freight) || 0,
  );

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const lineError = (key: string, msg: string | null) => setLineErrors((e) => { const n = { ...e }; if (msg) n[key] = msg; else delete n[key]; return n; });
  const pick = (l: Line, p: ProductOption) => (setLine(l.key, { productId: p.id, text: p.name, uom: p.uom }), lineError(l.key, null));
  /** Switch an item between "Select existing product" and "Create new product" (quantity and spec stay). */
  const setMode = (l: Line, mode: Line["mode"]) => {
    if (l.mode === mode) return;
    setLine(l.key, mode === "new" ? { mode, productId: null, text: l.productId ? "" : l.text, categoryId: l.categoryId || defaultCategory } : { mode, productId: null, text: "" });
    lineError(l.key, null);
  };
  /** "Save as product": add the new item to Products & Inventory, then the line uses that product. */
  const saveAsProduct = async (l: Line) => {
    if (l.text.trim().length < 2) return lineError(l.key, "Enter the item name first");
    if (!l.categoryId) return lineError(l.key, "Choose the category first");
    setSaving(l.key);
    lineError(l.key, null);
    try {
      const { product: p } = await api<{ product: { _id: string; code: string; name: string; uom: string | null; categoryName: string } }>("/api/v1/inventory/products", { body: { name: l.text, categoryId: l.categoryId, uom: l.uom } });
      const opt = { id: p._id, code: p.code, name: p.name, uom: p.uom ?? l.uom, category: p.categoryName } as ProductOption;
      setProducts((list) => [...list, opt].sort((a, b) => a.name.localeCompare(b.name)));
      setLine(l.key, { mode: "existing", productId: opt.id, text: opt.name, uom: opt.uom });
      toast(`${opt.code} · ${opt.name} saved in Products & Inventory`);
    } catch (e) {
      lineError(l.key, (e as Error).message);
    } finally {
      setSaving(null);
    }
  };
  const words = loose(vq).split(" ").filter(Boolean);
  // Vendors on the RFQ first, then the rest; removed vendors only when already on it.
  const vendorList = vendors
    .filter((v) => v.active || picked.includes(v.id))
    .filter((v) => picked.includes(v.id) || words.every((w) => loose(`${v.name} ${v.city ?? ""} ${v.supplies ?? ""} ${v.contactPerson ?? ""}`).includes(w)));
  // A PO has one vendor; an RFQ any number (or none)
  const toggle = (id: string) => setPicked((p) => (po ? (p.includes(id) ? [] : [id]) : p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const submit = (f: FormData) =>
    run(async () => {
      setError(null);
      // "Select existing product" needs a product picked from the list
      const unpicked = lines.findIndex((l) => l.mode === "existing" && !l.productId && (l.text.trim() || l.quantity));
      if (unpicked >= 0) {
        lineError(lines[unpicked]!.key, "Pick a product from the list, or use Create new product");
        setError(`Item ${unpicked + 1}: pick a product from the list, or use Create new product.`);
        return;
      }
      const items = lines
        .filter((l) => l.text.trim() || l.quantity)
        .map((l) => {
          const p = l.productId ? products.find((x) => x.id === l.productId) : undefined;
          return { id: l.id, productId: l.productId, name: p ? p.name : l.text.trim(), uom: l.uom, quantity: l.quantity, spec: l.spec, ...(po ? { rate: l.rate } : {}) };
        });
      if (po) {
        const noRate = lines.findIndex((l) => (l.text.trim() || l.quantity) && !(Number(l.rate) > 0));
        if (noRate >= 0) {
          lineError(lines[noRate]!.key, "Enter the rate");
          setError(`Item ${noRate + 1}: enter the rate per unit.`);
          return;
        }
        try {
          const res = await api<{ poNo: string }>("/api/v1/purchase-orders", {
            body: { vendorId: picked[0] ?? null, date: f.get("date"), deliveryBy: f.get("deliveryBy"), deliveryPlace: f.get("deliveryPlace"), paymentTerms: f.get("paymentTerms"), terms: f.get("terms"), gstPercent: gst, freight: freight || 0, items },
          });
          router.push(`/purchase/orders/${res.poNo}`);
          router.refresh();
        } catch (e) {
          setError((e as Error).message);
          window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        }
        return;
      }
      const body = {
        subject: f.get("subject"),
        date: f.get("date"),
        dueDate: f.get("dueDate"),
        deliveryBy: f.get("deliveryBy"),
        deliveryPlace: f.get("deliveryPlace"),
        paymentTerms: f.get("paymentTerms"),
        terms: f.get("terms"),
        items,
        vendorIds: picked,
      };
      try {
        const res = rfq ? await api<{ rfqNo: string }>(`/api/v1/rfqs/${rfq.id}`, { method: "PUT", body }) : await api<{ rfqNo: string }>("/api/v1/rfqs", { body });
        router.push(`/purchase/rfq/${res.rfqNo}`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      }
    });

  const opt = <span className="font-normal text-ink-faint">(optional)</span>;
  const seg = (on: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`;
  const req = <span className="text-red-600">*</span>;
  const section = (icon: typeof Package, title: string, hint: string) => {
    const Icon = icon;
    return (
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
          <Icon className="size-4.5" />
        </span>
        <div>
          <div className="font-bold text-ink">{title}</div>
          <div className="text-xs text-ink-soft">{hint}</div>
        </div>
      </div>
    );
  };

  return (
    <>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit(new FormData(e.currentTarget));
        }}
      >
        <Card>
          {section(ClipboardList, po ? "Order details" : "RFQ details", po ? "Printed on the PO." : "Printed on the RFQ every vendor gets.")}
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {!po && (
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className={field.label}>Subject {opt}</span>
                <input name="subject" defaultValue={rfq?.subject ?? ""} maxLength={120} placeholder="e.g. Paint and thinner for January" className={field.input} />
              </label>
            )}
            <label className="block">
              <span className={field.label}>{po ? "PO date" : "RFQ date"} {req}</span>
              <input name="date" type="date" defaultValue={rfq?.date ?? today} className={field.input} required />
            </label>
            {!po && (
              <label className="block">
                <span className={field.label}>Quotes wanted by {req}</span>
                <input name="dueDate" type="date" defaultValue={rfq?.dueDate ?? defaults.dueDate} className={field.input} required />
                <span className={field.hint}>The last date for vendors to reply.</span>
              </label>
            )}
            <label className="block">
              <span className={field.label}>{po ? "Deliver by" : "Goods wanted by"} {opt}</span>
              <input name="deliveryBy" type="date" defaultValue={rfq?.deliveryBy ?? ""} className={field.input} />
            </label>
            <label className="block sm:col-span-2">
              <span className={field.label}>Deliver to {req}</span>
              <input name="deliveryPlace" defaultValue={rfq?.deliveryPlace ?? defaults.deliveryPlace} maxLength={300} className={field.input} required />
            </label>
            <label className="block">
              <span className={field.label}>{po ? "Payment terms" : "Our payment terms"} {opt}</span>
              <input name="paymentTerms" defaultValue={rfq?.paymentTerms ?? ""} maxLength={200} placeholder="e.g. 30 days credit" className={field.input} />
            </label>
            <label className="block sm:col-span-2 lg:col-span-3">
              <span className={field.label}>Other terms / instructions {opt}</span>
              <textarea name="terms" defaultValue={rfq?.terms ?? ""} maxLength={1500} rows={2} placeholder="One per line, e.g. Test certificate required with every batch" className={field.input} />
            </label>
          </div>
        </Card>

        <Card>
          {section(Package, "Items", "For each item, select an existing product (its unit is filled in) or create a new one.")}
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <span className="text-xs font-semibold text-ink-faint">Search in</span>
            <div className="inline-flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Search products in">
              {(
                [
                  ["raw", "Raw Material", counts.raw],
                  ["semi", "Semi-Finished", counts.semi],
                  ["mix", "Mix", counts.raw + counts.semi],
                ] as const
              ).map(([k, name, count]) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={seg(filter === k)}>
                  {name} <span className={filter === k ? "opacity-80" : "text-ink-faint"}>{count}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="divide-y divide-line">
            {lines.map((l, i) => {
              const chosen = l.productId ? products.find((p) => p.id === l.productId) : undefined;
              const unitBox = (
                <label className="block">
                  <span className={field.label}>Unit</span>
                  <select value={l.uom} onChange={(e) => setLine(l.key, { uom: e.target.value })} className={field.input}>
                    {[...new Set([...UOMS, l.uom])].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
              );
              const qtySpec = (
                <>
                  <label className="block">
                    <span className={field.label}>Quantity {req}</span>
                    <input value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} type="number" min={0} step="any" inputMode="decimal" placeholder="0" className={`${field.input} tabular-nums`} />
                  </label>
                  <label className="block sm:col-span-2 lg:col-span-1">
                    <span className={field.label}>Specification / make / grade {opt}</span>
                    <input value={l.spec} onChange={(e) => setLine(l.key, { spec: e.target.value })} maxLength={300} placeholder="e.g. IS 2062, Tata / JSW" className={field.input} />
                  </label>
                  {po && (
                    <label className="block">
                      <span className={field.label}>Rate / unit (₹) {req}</span>
                      <input value={l.rate} onChange={(e) => (setLine(l.key, { rate: e.target.value }), lineError(l.key, null))} type="number" min={0} step="any" inputMode="decimal" placeholder="Before GST" aria-label={`Rate of item ${i + 1}`} className={`${field.input} text-right tabular-nums`} />
                      <span className={field.hint}>{Number(l.rate) > 0 && Number(l.quantity) > 0 ? `Amount ${money(Math.round(Number(l.rate) * Number(l.quantity) * 100) / 100)}` : "\u00a0"}</span>
                    </label>
                  )}
                </>
              );
              return (
                <div key={l.key} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="text-sm font-bold text-ink">Item {i + 1}</h3>
                      <div className="inline-flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label={`Item ${i + 1}: how to add it`}>
                        <button type="button" role="tab" aria-selected={l.mode === "existing"} onClick={() => setMode(l, "existing")} className={seg(l.mode === "existing")}>
                          <Boxes className="size-3.5" /> Select existing product
                        </button>
                        <button type="button" role="tab" aria-selected={l.mode === "new"} onClick={() => setMode(l, "new")} className={seg(l.mode === "new")}>
                          <PencilRuler className="size-3.5" /> Create new product
                        </button>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]))}
                      className={`${btn.ghost} text-red-600`}
                      aria-label={`Remove item ${i + 1}`}
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </button>
                  </div>
                  {l.mode === "existing" ? (
                    <div className={`grid gap-3 sm:grid-cols-2 ${po ? "lg:grid-cols-[minmax(0,2.2fr)_7rem_8rem_minmax(0,1.6fr)_9rem]" : "lg:grid-cols-[minmax(0,2.2fr)_7rem_8rem_minmax(0,1.6fr)]"}`}>
                      <div className="sm:col-span-2 lg:col-span-1">
                        <span className={field.label}>Product {req}</span>
                        <ItemPicker products={searchable} allProducts={products} productId={l.productId} text={l.text} onPick={(p) => pick(l, p)} onType={(text) => (setLine(l.key, { text, productId: null }), lineError(l.key, null))} label={`Item ${i + 1}`} placeholder={filter === "raw" ? "Search Raw Material" : filter === "semi" ? "Search Semi-Finished" : "Search Raw Material and Semi-Finished"} />
                        {chosen ? <span className="mt-1 block text-xs font-semibold text-brand">{chosen.category} · unit {chosen.uom}</span> : null}
                      </div>
                      {unitBox}
                      {qtySpec}
                    </div>
                  ) : (
                    <div className={`grid gap-3 sm:grid-cols-2 ${po ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_7rem_8rem_minmax(0,1.6fr)_9rem]" : "lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_7rem_8rem_minmax(0,1.6fr)]"}`}>
                      <label className="block sm:col-span-2 lg:col-span-1">
                        <span className={field.label}>Item name {req}</span>
                        <input value={l.text} onChange={(e) => (setLine(l.key, { text: e.target.value }), lineError(l.key, null))} maxLength={150} placeholder="e.g. MS Pipe 25 NB" className={field.input} />
                      </label>
                      <label className="block">
                        <span className={field.label}>Category</span>
                        <select value={l.categoryId} onChange={(e) => (setLine(l.key, { categoryId: e.target.value }), lineError(l.key, null))} className={field.input}>
                          <option value="">Choose…</option>
                          {itemCategories.map((c) => (
                            <option key={c._id} value={c._id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {unitBox}
                      {qtySpec}
                    </div>
                  )}
                  {(l.mode === "new" || lineErrors[l.key]) && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`text-xs ${lineErrors[l.key] ? "text-red-600" : "text-ink-faint"}`}>
                        {lineErrors[l.key] ?? "Not in Products & Inventory yet: sent as typed. Save it as a product to use it again later."}
                      </span>
                      {l.mode === "new" && canCreateProduct && (
                        <button type="button" disabled={saving === l.key} onClick={() => void saveAsProduct(l)} className={`${btn.secondary} px-3 py-2 text-xs`} title="Add this item to Products & Inventory (name, category and unit)">
                          <BookmarkPlus className="size-3.5" /> {saving === l.key ? "Saving…" : "Save as product"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="border-t border-line px-5 py-3">
            <button type="button" onClick={() => setLines((ls) => [...ls, blank()])} className={btn.secondary}>
              <Plus className="size-4" /> Add item
            </button>
          </div>
        </Card>

        <Card>
          {po
            ? section(Truck, "Vendor (optional)", picked.length ? `${vendors.find((v) => v.id === picked[0])?.name ?? "1"} chosen. The PO is made for this vendor.` : "None chosen: the PO is saved without a vendor. You can choose one later on the PO's page.")
            : section(Truck, "Vendors to ask (optional)", picked.length ? `${picked.length} chosen. Each one gets their own copy of the RFQ on WhatsApp.` : "None chosen: you can still share a plain copy of the RFQ with anyone on WhatsApp, and add vendors later.")}
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
              <input value={vq} onChange={(e) => setVq(e.target.value)} placeholder="Search vendor, city, supplies" className={`${field.input} pl-9`} />
            </div>
            <button type="button" onClick={() => setAddingVendor(true)} className={btn.secondary}>
              <UserPlus className="size-4" /> Add vendor
            </button>
          </div>
          {vendorList.length ? (
            <div className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {vendorList.map((v) => {
                const on = picked.includes(v.id);
                const locked = on && quoted.has(v.id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => !locked && toggle(v.id)}
                    aria-pressed={on}
                    title={locked ? "This vendor already sent a quote: remove the quote first to take them off" : undefined}
                    className={`flex items-start gap-3 rounded-2xl border p-3 text-left transition ${on ? "border-brand bg-brand-soft/50 ring-1 ring-brand/30" : "border-line bg-surface hover:border-brand/40"} ${locked ? "cursor-not-allowed" : ""}`}
                  >
                    <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border ${on ? "border-brand bg-brand text-on-brand" : "border-line"}`}>{on && <Check className="size-3.5" />}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ink">{v.name}</span>
                      <span className="block truncate text-xs text-ink-soft">{[v.city, v.supplies].filter(Boolean).join(" · ") || phoneLabel(v.phone)}</span>
                      {locked && <span className="mt-0.5 block text-[11px] font-semibold text-accent">Quote received</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="px-5 py-8 text-center text-sm text-ink-soft">{vendors.length ? "No vendor matches the search." : "No vendors yet. Use “Add vendor” to add the first one."}</div>
          )}
        </Card>

        {po && (
          <Card>
            <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block">
                <span className={field.label}>GST %</span>
                <select value={gst} onChange={(e) => setGst(e.target.value)} className={field.input}>
                  {GST_RATES.map(String).map((g) => (
                    <option key={g} value={g}>
                      {g === "0" ? "0% (rates include GST / none)" : `${g}%`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={field.label}>Freight (₹) {opt}</span>
                <input value={freight} onChange={(e) => setFreight(e.target.value)} type="number" min={0} step="any" inputMode="decimal" placeholder="0 = free delivery" className={field.input} />
              </label>
              <div className="rounded-2xl bg-brand-soft/60 px-4 py-3 text-sm sm:col-span-2">
                <div className="flex justify-between text-ink-soft">
                  <span>Items ({filled.length})</span>
                  <span className="tabular-nums">{money(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-ink-soft">
                  <span>Freight + GST ({Number(gst) || 0}%)</span>
                  <span className="tabular-nums">
                    {money(totals.freight)} + {money(totals.gst)}
                  </span>
                </div>
                <div className="mt-1 flex justify-between border-t border-brand/20 pt-1 text-base font-extrabold text-brand">
                  <span>PO total</span>
                  <span className="tabular-nums">{money(totals.total)}</span>
                </div>
              </div>
            </div>
          </Card>
        )}

        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Link href={po ? "/purchase/orders" : rfq ? `/purchase/rfq/${rfq.rfqNo}` : "/purchase/rfq"} className={btn.secondary}>
            Cancel
          </Link>
          <button type="submit" disabled={pending} className={btn.primary}>
            {pending ? "Saving…" : po ? `Create purchase order · ${money(totals.total)}` : rfq ? "Save changes" : "Create RFQ"}
          </button>
        </div>
      </form>

      <Modal open={addingVendor} onClose={() => setAddingVendor(false)} title="Add vendor" subtitle={`They are added to the vendor list and chosen for this ${po ? "PO" : "RFQ"}.`} size="lg">
        {addingVendor && <VendorForm vendor={null} onDone={() => setAddingVendor(false)} onSaved={(id) => setPicked((p) => (po ? [id] : [...p, id]))} />}
      </Modal>
    </>
  );
}
