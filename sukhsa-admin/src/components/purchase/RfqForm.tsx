"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardList, Package, Plus, Search, Trash2, Truck, UserPlus } from "lucide-react";
import { Card, btn, field } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { api } from "@/lib/client/api";
import { UOMS } from "@/lib/inventory/catalog";
import { phoneLabel } from "@/lib/purchase/rfq";
import type { ProductOption, RfqView, VendorView } from "@/lib/services/purchase";
import { VendorForm } from "./VendorsPanel";

type Line = { key: string; id?: string; productId: string | null; text: string; uom: string; quantity: string; spec: string };

const productLabel = (p: ProductOption) => `${p.code} · ${p.name}`;
const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
let n = 0;
const newKey = () => `l${++n}`;
const blank = (): Line => ({ key: newKey(), productId: null, text: "", uom: "PCS", quantity: "", spec: "" });

/**
 * New / edit Request for Quotation, in three parts: the details (dates, delivery, terms), the items (an inventory
 * product picked by code or name, or any item typed in, with unit, quantity and spec) and the vendors to ask.
 */
export function RfqForm({ rfq, products, vendors, today, defaults }: { rfq: RfqView | null; products: ProductOption[]; vendors: VendorView[]; today: string; defaults: { dueDate: string; deliveryPlace: string } }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() =>
    rfq ? rfq.items.map((i) => ({ key: newKey(), id: i.id, productId: i.productId, text: i.productId && i.productCode ? `${i.productCode} · ${i.name}` : i.name, uom: i.uom, quantity: String(i.quantity), spec: i.spec ?? "" })) : [blank()],
  );
  const [picked, setPicked] = useState<string[]>(() => rfq?.vendors.map((v) => v.vendorId) ?? []);
  const [vq, setVq] = useState("");
  const [addingVendor, setAddingVendor] = useState(false);
  const byLabel = useMemo(() => new Map(products.map((p) => [loose(productLabel(p)), p])), [products]);
  const quoted = new Set(rfq?.vendors.filter((v) => v.quote).map((v) => v.vendorId));

  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const onItemText = (l: Line, text: string) => {
    const p = byLabel.get(loose(text));
    setLine(l.key, p ? { text, productId: p.id, uom: p.uom } : { text, productId: null });
  };
  const words = loose(vq).split(" ").filter(Boolean);
  // Vendors on the RFQ first, then the rest; removed vendors only when already on it.
  const vendorList = vendors
    .filter((v) => v.active || picked.includes(v.id))
    .filter((v) => picked.includes(v.id) || words.every((w) => loose(`${v.name} ${v.city ?? ""} ${v.supplies ?? ""} ${v.contactPerson ?? ""}`).includes(w)));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const submit = (f: FormData) =>
    run(async () => {
      setError(null);
      const items = lines
        .filter((l) => l.text.trim() || l.quantity)
        .map((l) => {
          const p = l.productId ? products.find((x) => x.id === l.productId) : undefined;
          return { id: l.id, productId: l.productId, name: p ? p.name : l.text.trim(), uom: l.uom, quantity: l.quantity, spec: l.spec };
        });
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
          {section(ClipboardList, "RFQ details", "Printed on the RFQ every vendor gets.")}
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block sm:col-span-2 lg:col-span-3">
              <span className={field.label}>Subject {opt}</span>
              <input name="subject" defaultValue={rfq?.subject ?? ""} maxLength={120} placeholder="e.g. Paint and thinner for January" className={field.input} />
            </label>
            <label className="block">
              <span className={field.label}>RFQ date {req}</span>
              <input name="date" type="date" defaultValue={rfq?.date ?? today} className={field.input} required />
            </label>
            <label className="block">
              <span className={field.label}>Quotes wanted by {req}</span>
              <input name="dueDate" type="date" defaultValue={rfq?.dueDate ?? defaults.dueDate} className={field.input} required />
              <span className={field.hint}>The last date for vendors to reply.</span>
            </label>
            <label className="block">
              <span className={field.label}>Goods wanted by {opt}</span>
              <input name="deliveryBy" type="date" defaultValue={rfq?.deliveryBy ?? ""} className={field.input} />
            </label>
            <label className="block sm:col-span-2">
              <span className={field.label}>Deliver to {req}</span>
              <input name="deliveryPlace" defaultValue={rfq?.deliveryPlace ?? defaults.deliveryPlace} maxLength={300} className={field.input} required />
            </label>
            <label className="block">
              <span className={field.label}>Our payment terms {opt}</span>
              <input name="paymentTerms" defaultValue={rfq?.paymentTerms ?? ""} maxLength={200} placeholder="e.g. 30 days credit" className={field.input} />
            </label>
            <label className="block sm:col-span-2 lg:col-span-3">
              <span className={field.label}>Other terms / instructions {opt}</span>
              <textarea name="terms" defaultValue={rfq?.terms ?? ""} maxLength={1500} rows={2} placeholder="One per line, e.g. Test certificate required with every batch" className={field.input} />
            </label>
          </div>
        </Card>

        <Card>
          {section(Package, "Items", "Pick an inventory product by code or name, or type any item that isn't in Inventory.")}
          <div className="divide-y divide-line">
            <div className="hidden grid-cols-[2rem_minmax(0,2.2fr)_6.5rem_7rem_minmax(0,1.8fr)_2.25rem] gap-3 bg-surface-2/60 px-5 py-2 text-xs font-semibold uppercase tracking-wider text-ink-faint md:grid">
              <span>#</span>
              <span>Item</span>
              <span>Unit</span>
              <span className="text-right">Quantity</span>
              <span>Specification / make / grade</span>
              <span />
            </div>
            {lines.map((l, i) => (
              <div key={l.key} className="grid grid-cols-2 gap-3 px-5 py-3 md:grid-cols-[2rem_minmax(0,2.2fr)_6.5rem_7rem_minmax(0,1.8fr)_2.25rem] md:items-start">
                <span className="hidden pt-2.5 text-sm font-semibold text-ink-faint md:block">{i + 1}</span>
                <label className="col-span-2 block md:col-span-1">
                  <span className={`${field.label} md:sr-only`}>Item {i + 1}</span>
                  <input list="rfq-products" value={l.text} onChange={(e) => onItemText(l, e.target.value)} placeholder="Search product or type an item" className={field.input} maxLength={150} />
                  <span className={`mt-1 block text-xs ${l.productId ? "font-semibold text-brand" : "text-ink-faint"}`}>{l.productId ? "From Inventory" : l.text.trim() ? "Typed item (not in Inventory)" : ""}</span>
                </label>
                <label className="block">
                  <span className={`${field.label} md:sr-only`}>Unit</span>
                  <select value={l.uom} onChange={(e) => setLine(l.key, { uom: e.target.value })} className={field.input}>
                    {[...new Set([...UOMS, l.uom])].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={`${field.label} md:sr-only`}>Quantity</span>
                  <input value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} type="number" min={0} step="any" inputMode="decimal" placeholder="0" className={`${field.input} text-right tabular-nums`} />
                </label>
                <label className="col-span-2 block md:col-span-1">
                  <span className={`${field.label} md:sr-only`}>Specification</span>
                  <input value={l.spec} onChange={(e) => setLine(l.key, { spec: e.target.value })} maxLength={300} placeholder="Optional" className={field.input} />
                </label>
                <button
                  type="button"
                  onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]))}
                  className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg p-2 text-sm text-ink-faint hover:bg-red-500/10 hover:text-red-600 md:col-span-1 md:mt-0.5"
                  aria-label={`Remove item ${i + 1}`}
                >
                  <Trash2 className="size-4" /> <span className="md:hidden">Remove</span>
                </button>
              </div>
            ))}
          </div>
          <datalist id="rfq-products">
            {products.map((p) => (
              <option key={p.id} value={productLabel(p)}>
                {p.category}
              </option>
            ))}
          </datalist>
          <div className="border-t border-line px-5 py-3">
            <button type="button" onClick={() => setLines((ls) => [...ls, blank()])} className={btn.secondary}>
              <Plus className="size-4" /> Add item
            </button>
          </div>
        </Card>

        <Card>
          {section(Truck, "Vendors to ask", `${picked.length} chosen. Each one gets their own copy of the RFQ on WhatsApp.`)}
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

        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Link href={rfq ? `/purchase/rfq/${rfq.rfqNo}` : "/purchase/rfq"} className={btn.secondary}>
            Cancel
          </Link>
          <button type="submit" disabled={pending} className={btn.primary}>
            {pending ? "Saving…" : rfq ? "Save changes" : "Create RFQ"}
          </button>
        </div>
      </form>

      <Modal open={addingVendor} onClose={() => setAddingVendor(false)} title="Add vendor" subtitle="They are added to the vendor list and chosen for this RFQ." size="lg">
        {addingVendor && <VendorForm vendor={null} onDone={() => setAddingVendor(false)} onSaved={(id) => setPicked((p) => [...p, id])} />}
      </Modal>
    </>
  );
}
