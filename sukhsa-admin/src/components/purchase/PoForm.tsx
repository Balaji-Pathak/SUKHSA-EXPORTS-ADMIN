"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, ClipboardList, Package, Trash2, Undo2 } from "lucide-react";
import { Card, btn, field, table } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { api } from "@/lib/client/api";
import { GST_RATES, money, phoneLabel } from "@/lib/purchase/rfq";
import { poFigures } from "@/lib/purchase/po";

export interface PoDraftItem {
  id: string;
  name: string;
  productCode: string | null;
  uom: string;
  spec: string | null;
  quantity: number;
  /** The vendor's quoted rate (null: they didn't quote it) */
  quoted: number | null;
}
export interface PoDraft {
  rfqId: string;
  rfqNo: string;
  vendor: { name: string; phone: string; gstin: string | null; address: string | null; city: string | null; contactPerson: string | null };
  items: PoDraftItem[];
  date: string;
  deliveryBy: string | null;
  deliveryPlace: string;
  paymentTerms: string | null;
  terms: string | null;
  gstPercent: number;
  freight: number;
}

type Line = { id: string; quantity: string; rate: string; on: boolean };

/**
 * New Purchase Order, filled in from the RFQ and the chosen vendor's quote: their rates, GST %, freight, delivery
 * and payment terms. Everything can be changed (e.g. a better rate after bargaining); items can be left out.
 */
export function PoForm({ draft }: { draft: PoDraft }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() => draft.items.map((i) => ({ id: i.id, quantity: String(i.quantity), rate: i.quoted != null ? String(i.quoted) : "", on: i.quoted != null })));
  const [gst, setGst] = useState(String(draft.gstPercent));
  const [freight, setFreight] = useState(draft.freight ? String(draft.freight) : "");
  const setLine = (id: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const used = lines.filter((l) => l.on);
  const f = poFigures(
    used.map((l) => ({ rate: Number(l.rate) || 0, quantity: Number(l.quantity) || 0 })),
    Number(gst) || 0,
    Number(freight) || 0,
  );

  const submit = (fd: FormData) =>
    run(async () => {
      setError(null);
      const body = {
        rfqId: draft.rfqId,
        date: fd.get("date"),
        deliveryBy: fd.get("deliveryBy"),
        deliveryPlace: fd.get("deliveryPlace"),
        paymentTerms: fd.get("paymentTerms"),
        terms: fd.get("terms"),
        gstPercent: gst,
        freight: freight || 0,
        items: used.map((l) => ({ id: l.id, quantity: l.quantity, rate: l.rate })),
      };
      try {
        const res = await api<{ poNo: string }>("/api/v1/purchase-orders", { body });
        router.push(`/purchase/orders/${res.poNo}`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
        window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
      }
    });

  const opt = <span className="font-normal text-ink-faint">(optional)</span>;
  const req = <span className="text-red-600">*</span>;
  const section = (Icon: typeof Package, title: string, hint: string) => (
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
  const v = draft.vendor;

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card>
          {section(Building2, "Vendor", `Chosen on ${draft.rfqNo}.`)}
          <div className="space-y-1 px-5 py-4 text-sm">
            <div className="text-base font-bold text-ink">{v.name}</div>
            {v.contactPerson && <div className="text-ink-soft">Attn: {v.contactPerson}</div>}
            <div className="text-ink-soft">{phoneLabel(v.phone)}</div>
            {(v.address || v.city) && <div className="text-ink-soft">{[v.address, v.city].filter(Boolean).join(", ")}</div>}
            <div className={v.gstin ? "text-ink-soft" : "text-accent"}>{v.gstin ? `GSTIN ${v.gstin}` : "No GSTIN saved for this vendor"}</div>
          </div>
        </Card>
        <Card>
          {section(ClipboardList, "Order details", "Printed on the PO.")}
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <label className="block">
              <span className={field.label}>PO date {req}</span>
              <input name="date" type="date" defaultValue={draft.date} className={field.input} required />
            </label>
            <label className="block">
              <span className={field.label}>Deliver by {opt}</span>
              <input name="deliveryBy" type="date" defaultValue={draft.deliveryBy ?? ""} className={field.input} />
            </label>
            <label className="block sm:col-span-2">
              <span className={field.label}>Deliver to {req}</span>
              <input name="deliveryPlace" defaultValue={draft.deliveryPlace} maxLength={300} className={field.input} required />
            </label>
            <label className="block sm:col-span-2">
              <span className={field.label}>Payment terms {opt}</span>
              <input name="paymentTerms" defaultValue={draft.paymentTerms ?? ""} maxLength={200} placeholder="e.g. 30 days credit" className={field.input} />
            </label>
          </div>
        </Card>
      </div>

      <Card>
        {section(Package, "Items and rates", "The vendor's quoted rates are filled in. Change a rate if you agreed a better one; take out an item you don't want now.")}
        <div className={table.wrap}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr>
                <th className={table.th}>Item</th>
                <th className={table.thNum}>Quantity</th>
                <th className={table.thNum}>Rate per unit (₹, before GST)</th>
                <th className={table.thNum}>Amount</th>
                <th className={table.th} />
              </tr>
            </thead>
            <tbody>
              {draft.items.map((it) => {
                const l = lines.find((x) => x.id === it.id)!;
                const rate = Number(l.rate);
                const changed = l.on && it.quoted != null && l.rate !== "" && rate !== it.quoted;
                return (
                  <tr key={it.id} className={l.on ? "" : "opacity-50"}>
                    <td className={`${table.td} whitespace-normal`}>
                      <span className={`font-semibold ${l.on ? "text-ink" : "text-ink-faint line-through"}`}>{it.name}</span>
                      <span className="block text-xs text-ink-faint">
                        {[it.productCode, it.spec].filter(Boolean).join(" · ")}
                        {it.quoted == null && <span className="text-accent">{it.productCode || it.spec ? " · " : ""}Not quoted by this vendor</span>}
                      </span>
                    </td>
                    <td className="border-b border-line px-4 py-2">
                      <div className="ml-auto flex max-w-40 items-center gap-1.5">
                        <input value={l.quantity} onChange={(e) => setLine(it.id, { quantity: e.target.value })} disabled={!l.on} type="number" min={0} step="any" inputMode="decimal" aria-label={`Quantity of ${it.name}`} className={`${field.input} text-right tabular-nums`} required={l.on} />
                        <span className="text-xs text-ink-faint">{it.uom}</span>
                      </div>
                    </td>
                    <td className="border-b border-line px-4 py-2">
                      <input value={l.rate} onChange={(e) => setLine(it.id, { rate: e.target.value })} disabled={!l.on} type="number" min={0} step="any" inputMode="decimal" placeholder="Rate" aria-label={`Rate of ${it.name}`} className={`${field.input} ml-auto max-w-40 text-right tabular-nums`} required={l.on} />
                      {it.quoted != null && (
                        <span className={`mt-1 block text-right text-xs ${changed ? (rate < it.quoted ? "text-emerald-500" : "text-red-500") : "text-ink-faint"}`}>
                          Quoted {money(it.quoted)}
                          {changed && ` · ${rate < it.quoted ? "▼" : "▲"} ${money(Math.abs(Math.round((rate - it.quoted) * 100) / 100))}`}
                        </span>
                      )}
                    </td>
                    <td className={`${table.num} font-semibold`}>{l.on && l.rate && l.quantity ? money(Math.round(rate * Number(l.quantity) * 100) / 100) : "—"}</td>
                    <td className="border-b border-line px-2 py-2 text-right">
                      <button type="button" onClick={() => setLine(it.id, { on: !l.on })} className={btn.ghost} title={l.on ? "Leave this item out of the PO" : "Put this item back"}>
                        {l.on ? <Trash2 className="size-3.5" /> : <Undo2 className="size-3.5" />}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-4 border-t border-line p-5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className={field.label}>GST %</span>
            <select value={gst} onChange={(e) => setGst(e.target.value)} className={field.input}>
              {[...new Set([...GST_RATES.map(String), gst])].map((g) => (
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
              <span>Items ({used.length})</span>
              <span className="tabular-nums">{money(f.subtotal)}</span>
            </div>
            <div className="flex justify-between text-ink-soft">
              <span>Freight + GST ({Number(gst) || 0}%)</span>
              <span className="tabular-nums">
                {money(f.freight)} + {money(f.gst)}
              </span>
            </div>
            <div className="mt-1 flex justify-between border-t border-brand/20 pt-1 text-base font-extrabold text-brand">
              <span>PO total</span>
              <span className="tabular-nums">{money(f.total)}</span>
            </div>
          </div>
        </div>
        <div className="border-t border-line p-5">
          <label className="block">
            <span className={field.label}>Other terms {opt}</span>
            <textarea name="terms" defaultValue={draft.terms ?? ""} maxLength={1500} rows={2} placeholder="One per line, e.g. Test certificate required with every batch" className={field.input} />
            <span className={field.hint}>Delivery, payment, invoice and quality terms are printed on every PO already.</span>
          </label>
        </div>
      </Card>

      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-sm text-ink-soft">
          {used.length} of {draft.items.length} item{draft.items.length === 1 ? "" : "s"} on the PO
        </span>
        <Link href={`/purchase/rfq/${draft.rfqNo}`} className={btn.secondary}>
          Cancel
        </Link>
        <button type="submit" disabled={pending || !used.length} className={btn.primary}>
          {pending ? "Saving…" : `Create purchase order · ${money(f.total)}`}
        </button>
      </div>
    </form>
  );
}
