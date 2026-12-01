"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, PackagePlus, Plus, Send, Trash2 } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { CHOICE_FIELDS, MAX_PRODUCTS, QTY_MAX, ddmmyyyy, type ChoiceKey } from "@/lib/orders/fields";
import { todayIST } from "@/lib/dates";

/** A product while being typed: quantity stays text until it's checked. */
type Draft = Record<ChoiceKey, string> & { key: number; quantity: string; expectedDelivery: string; note: string };
type Errors = Record<string, string>;

let nextKey = 1;
const emptyProduct = (): Draft => ({
  key: nextKey++,
  ...(Object.fromEntries(CHOICE_FIELDS.map((f) => [f.key, ""])) as Record<ChoiceKey, string>),
  quantity: "",
  expectedDelivery: "",
  note: "",
});

const OTHER = "__other__";

/** A choice field. With allowOther (Brand), "Other" lets the vendor type a value that isn't listed. */
function Choice({ label, options, allowOther = false, value, onChange, error, id }: { label: string; options: string[]; allowOther?: boolean; value: string; onChange: (v: string) => void; error?: string; id: string }) {
  const [other, setOther] = useState(value !== "" && !options.includes(value));
  return (
    <label className="block min-w-0">
      <span className={field.label}>{label} <span className="text-red-600">*</span></span>
      <select
        id={id}
        value={other ? OTHER : value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            onChange("");
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
        className={`${field.input} ${error && !other ? "border-red-400" : ""}`}
        aria-invalid={!!error}
      >
        <option value="">Choose…</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        {allowOther && <option value={OTHER}>Other (type it)</option>}
      </select>
      {other && (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Type the ${label.toLowerCase()}`} maxLength={80} className={`${field.input} mt-1.5 ${error ? "border-red-400" : ""}`} autoFocus />
      )}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

/** Check one product the same way the server will (so mistakes show next to the field straight away). */
function checkProduct(p: Draft, i: number, today: string): Errors {
  const e: Errors = {};
  for (const f of CHOICE_FIELDS) if (!p[f.key].trim()) e[`items.${i}.${f.key}`] = `Choose ${f.label.toLowerCase()}`;
  const q = Number(p.quantity);
  if (!p.quantity.trim()) e[`items.${i}.quantity`] = "Enter the quantity";
  else if (!Number.isInteger(q) || q < 1) e[`items.${i}.quantity`] = "A whole number, 1 or more";
  else if (q > QTY_MAX) e[`items.${i}.quantity`] = `At most ${QTY_MAX}`;
  if (!p.expectedDelivery) e[`items.${i}.expectedDelivery`] = "Choose the expected delivery date";
  else if (p.expectedDelivery < today) e[`items.${i}.expectedDelivery`] = "Can't be in the past";
  return e;
}

/**
 * The order form: order details once, then any number of products ("Add another product").
 * `mode`: "public" = the vendor link (no sign-in), "panel" = staff entering an order.
 */
export function OrderForm({ mode }: { mode: "public" | "panel" }) {
  const router = useRouter();
  const today = todayIST();
  const [vendorName, setVendorName] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // hidden spam trap
  const [items, setItems] = useState<Draft[]>(() => [emptyProduct()]);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const listEnd = useRef<HTMLDivElement>(null);

  const setItem = (i: number, k: keyof Draft, v: string) => {
    setFormError(null);
    setItems((list) => list.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
    setErrors((e) => {
      const n = { ...e };
      delete n[`items.${i}.${String(k)}`];
      return n;
    });
  };
  const add = (copyOf?: number) => {
    if (items.length >= MAX_PRODUCTS) return toast(`At most ${MAX_PRODUCTS} products in one order`, "error");
    setItems((list) => [...list, copyOf === undefined ? emptyProduct() : { ...list[copyOf], key: nextKey++ }]);
    setTimeout(() => listEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
  };
  const remove = async (i: number) => {
    const p = items[i];
    const filled = CHOICE_FIELDS.some((f) => p[f.key]) || p.quantity || p.expectedDelivery || p.note;
    if (filled && !(await confirmDialog({ title: `Remove product ${i + 1}?`, message: "What you entered for this product will be cleared.", tone: "danger", confirmLabel: "Remove" }))) return;
    setItems((list) => list.filter((_, j) => j !== i));
    setErrors({});
  };

  const submit = async () => {
    setFormError(null);
    const e: Errors = {};
    if (vendorName.trim().length < 2) e.vendorName = "Enter the vendor / firm name";
    if (address.trim().length < 2) e.address = "Enter the address";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = "Enter a valid email address";
    items.forEach((p, i) => Object.assign(e, checkProduct(p, i, today)));
    setErrors(e);
    if (Object.keys(e).length) {
      setFormError("Please fix the highlighted fields.");
      setTimeout(() => document.querySelector("[aria-invalid='true'], .field-error")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
      return;
    }
    setBusy(true);
    try {
      const body = {
        vendorName: vendorName.trim(),
        address: address.trim(),
        email: email.trim(),
        website,
        items: items.map(({ key: _k, quantity, note, ...p }) => ({ ...p, quantity: Number(quantity), note: note.trim() })),
      };
      const res = await fetch(mode === "public" ? "/api/public/orders" : "/api/v1/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; details?: { field: string; message: string }[]; orderNo?: string };
      if (!res.ok) {
        if (Array.isArray(data.details)) setErrors(Object.fromEntries(data.details.map((d) => [d.field, d.message])));
        setFormError(data.error ?? "Could not send the order. Please try again.");
        return;
      }
      if (mode === "panel") {
        toast(`Order ${data.orderNo} saved`);
        router.push(`/orders/${data.orderNo}`);
        router.refresh();
      } else {
        setDone(data.orderNo ?? "received");
      }
    } catch {
      setFormError("No connection. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 py-4 text-center shadow-soft">
        <CheckCircle2 className="mx-auto size-12 text-brand" />
        <h2 className="mt-3 text-xl font-bold text-ink">Order received</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Your order number is <b className="text-ink">{done}</b>. Thank you, {vendorName.trim()}. We will contact you at {email.trim()}.
        </p>
        <button
          type="button"
          onClick={() => {
            setDone(null);
            setItems([emptyProduct()]);
            setErrors({});
          }}
          className={`${btn.secondary} mt-5`}
        >
          Send another order
        </button>
      </div>
    );
  }

  const totalQty = items.reduce((s, p) => s + (Number(p.quantity) > 0 ? Number(p.quantity) : 0), 0);
  const err = (k: string) => errors[k];

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate className="space-y-5">
      {/* Order details (once per order) */}
      <section className="rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-5 py-3.5"><h2 className="text-sm font-bold text-ink">Order details</h2></div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className={field.label}>Vendor / firm name <span className="text-red-600">*</span></span>
            <input value={vendorName} onChange={(e) => { setVendorName(e.target.value); setFormError(null); setErrors((x) => ({ ...x, vendorName: "" })); }} maxLength={120} placeholder="e.g. Shree Ram Traders" autoComplete="organization" className={`${field.input} ${err("vendorName") ? "border-red-400" : ""}`} aria-invalid={!!err("vendorName")} />
            {err("vendorName") && <span className="mt-1 block text-xs text-red-600">{err("vendorName")}</span>}
          </label>
          <label className="block sm:col-span-1">
            <span className={field.label}>Address <span className="text-red-600">*</span></span>
            <textarea value={address} onChange={(e) => { setAddress(e.target.value); setFormError(null); setErrors((x) => ({ ...x, address: "" })); }} rows={2} maxLength={300} placeholder="e.g. Bagru, Jaipur" className={`${field.input} ${err("address") ? "border-red-400" : ""}`} aria-invalid={!!err("address")} />
            {err("address") && <span className="mt-1 block text-xs text-red-600">{err("address")}</span>}
          </label>
          <label className="block">
            <span className={field.label}>Email address <span className="text-red-600">*</span></span>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setFormError(null); setErrors((x) => ({ ...x, email: "" })); }} maxLength={120} placeholder="name@example.com" autoComplete="email" className={`${field.input} ${err("email") ? "border-red-400" : ""}`} aria-invalid={!!err("email")} />
            {err("email") && <span className="mt-1 block text-xs text-red-600">{err("email")}</span>}
          </label>
          {/* Spam trap: hidden from people, bots fill it */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
        </div>
      </section>

      {/* Products: one card each */}
      {items.map((p, i) => (
        <section key={p.key} className="rounded-2xl border border-line bg-surface shadow-soft">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 className="text-sm font-bold text-ink">Product {i + 1}</h2>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => add(i)} className={btn.ghost} title="Add a copy of this product, then change what's different">
                <Copy className="size-3.5" /> Duplicate
              </button>
              {items.length > 1 && (
                <button type="button" onClick={() => void remove(i)} className={`${btn.ghost} text-red-600`}>
                  <Trash2 className="size-3.5" /> Remove
                </button>
              )}
            </div>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            <Choice id={`p${p.key}-size`} label="Size" options={CHOICE_FIELDS[0].options} value={p.size} onChange={(v) => setItem(i, "size", v)} error={err(`items.${i}.size`)} />
            <label className="block">
              <span className={field.label}>Quantity <span className="text-red-600">*</span></span>
              <input type="number" inputMode="numeric" min={1} max={QTY_MAX} step={1} value={p.quantity} onChange={(e) => setItem(i, "quantity", e.target.value)} placeholder="e.g. 25" className={`${field.input} ${err(`items.${i}.quantity`) ? "border-red-400" : ""}`} aria-invalid={!!err(`items.${i}.quantity`)} />
              {err(`items.${i}.quantity`) && <span className="mt-1 block text-xs text-red-600">{err(`items.${i}.quantity`)}</span>}
            </label>
            {CHOICE_FIELDS.slice(1).map((f) => (
              <Choice key={f.key} id={`p${p.key}-${f.key}`} label={f.label} options={f.options} allowOther={f.allowOther} value={p[f.key]} onChange={(v) => setItem(i, f.key, v)} error={err(`items.${i}.${f.key}`)} />
            ))}
            <label className="block sm:col-span-2">
              <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
              <textarea value={p.note} onChange={(e) => setItem(i, "note", e.target.value)} rows={2} maxLength={500} placeholder="Anything special about this product" className={field.input} />
            </label>
            <label className="block">
              <span className={field.label}>Expected delivery date <span className="text-red-600">*</span></span>
              <input type="date" min={today} value={p.expectedDelivery} onChange={(e) => setItem(i, "expectedDelivery", e.target.value)} className={`${field.input} ${err(`items.${i}.expectedDelivery`) ? "border-red-400" : ""}`} aria-invalid={!!err(`items.${i}.expectedDelivery`)} />
              {p.expectedDelivery && !err(`items.${i}.expectedDelivery`) && <span className={field.hint}>{ddmmyyyy(p.expectedDelivery)}</span>}
              {err(`items.${i}.expectedDelivery`) && <span className="mt-1 block text-xs text-red-600">{err(`items.${i}.expectedDelivery`)}</span>}
            </label>
          </div>
        </section>
      ))}
      <div ref={listEnd} />

      <button type="button" onClick={() => add()} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-sm font-semibold text-ink-soft transition hover:border-brand/50 hover:text-brand">
        <PackagePlus className="size-5" /> Add another product
      </button>

      {/* Submit bar */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-5 py-3 shadow-soft backdrop-blur">
        <div className="text-sm text-ink-soft">
          <b className="text-ink">{items.length}</b> product{items.length === 1 ? "" : "s"} · <b className="text-ink">{totalQty}</b> pcs
          {formError && <span className="ml-2 font-medium text-red-600">{formError}</span>}
        </div>
        <button type="submit" disabled={busy} className={btn.primary}>
          {mode === "public" ? <Send className="size-4" /> : <Plus className="size-4" />} {busy ? "Sending…" : mode === "public" ? "Submit order" : "Save order"}
        </button>
      </div>
    </form>
  );
}
