"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, Gem, PackagePlus, Plus, Save, Send, Trash2, Scale } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { MAX_PRODUCTS, QTY_MAX, ddmmyyyy, type Replacement, type Spare } from "@/lib/orders/fields";
import { withSaved, type StoneLists, pairId, stoneParts, type StoneOption, fmtKg, kg, lineWeight } from "@/lib/orders/stone";
import { todayIST } from "@/lib/dates";
import { cameFromApp } from "@/lib/client/nav-history";
import { StonePartsPicker } from "./StonePartsPicker";
import { CommonDelivery, SharedDateNote, checkSharedDate, itemDateError, sharedDate, withDate } from "./CommonDelivery";

/** A saved stone order, as the edit form receives it. */
export interface StoneOrderToEdit {
  id: string;
  orderNo: string;
  address: string;
  email: string;
  items: {
    id: string;
    productId?: string | null;
    pairProductId?: string | null;
    productName?: string | null;
    stoneType?: string | null;
    quantity: number;
    brand: string;
    color: string;
    packing?: string | null;
    weightEach?: number | null;
    expectedDelivery: string;
    note: string;
    spares?: Spare[] | null;
    replacements?: Replacement[] | null;
    delivered: boolean;
  }[];
}

/** One product while being filled in. Type and Size narrow the list; the Variant picks the product. */
type Draft = {
  key: number;
  type: string;
  size: string;
  productId: string;
  quantity: string;
  brand: string;
  color: string;
  packing: string;
  expectedDelivery: string;
  note: string;
  /** Loose stones wanted with this line */
  spares: Spare[];
  /** Stones sent to replace faulty ones (staff only) */
  replacements: Replacement[];
  /** Editing: the saved line's id and delivery date, delivered or not */
  itemId?: string;
  savedDate?: string;
  delivered?: boolean;
  /** Editing: the stone and weight per piece saved with the line (kept while the same stone stays chosen) */
  savedProductId?: string;
  savedWeight?: number | null;
};
type Errors = Record<string, string>;

let nextKey = 1;
const emptyLine = (key = nextKey++): Draft => ({ key, type: "", size: "", productId: "", quantity: "", brand: "", color: "", packing: "", expectedDelivery: "", note: "", spares: [], replacements: [] });
const contentOf = (address: string, email: string, items: Draft[]) =>
  JSON.stringify([address.trim(), email.trim(), items.map(({ key: _k, savedDate: _d, delivered: _v, savedProductId: _s, savedWeight: _w, ...p }) => p)]);

const OTHER = "__other__";
const req = <span className="text-red-600">*</span>;
const Err = ({ msg }: { msg?: string }) => (msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : null);
const sizeText = (s: string) => s || "No size";
/** The form's id for a saved line: the product, or "<fix>+<runner>" for a pair. */
const savedId = (it: { productId?: string | null; pairProductId?: string | null }) => (it.productId ? (it.pairProductId ? pairId(it.productId, it.pairProductId) : it.productId) : "");

/** A dropdown. With allowOther (Brand), "Other" lets a value that isn't listed be typed. */
function Pick({ label, options, value, onChange, error, allowOther = false, disabled = false, placeholder = "Choose…", optional = false }: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  allowOther?: boolean;
  disabled?: boolean;
  placeholder?: string;
  optional?: boolean;
}) {
  const [other, setOther] = useState(allowOther && value !== "" && !options.some((o) => o.value === value));
  return (
    <label className="block min-w-0">
      <span className={field.label}>{label} {optional ? null : req}</span>
      <select
        value={other ? OTHER : value}
        disabled={disabled}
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
        aria-label={label}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {allowOther && <option value={OTHER}>Other (type it)</option>}
      </select>
      {other && <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Type the ${label.toLowerCase()}`} maxLength={80} className={`${field.input} mt-1.5 ${error ? "border-red-400" : ""}`} autoFocus />}
      <Err msg={error} />
    </label>
  );
}
const list = (values: string[]) => values.map((v) => ({ value: v, label: v }));

/** Check one line the same way the server will. (Editing: a saved line may keep a delivery date that is now in the past.) */
function checkLine(p: Draft, i: number, today: string): Errors {
  const e: Errors = {};
  const k = (f: string) => `items.${i}.${f}`;
  if (!p.type) e[k("type")] = "Choose the type";
  else if (!p.size) e[k("size")] = "Choose the size";
  if (!p.productId) e[k("productId")] = "Choose the variant";
  const q = Number(p.quantity);
  if (!p.quantity.trim()) e[k("quantity")] = "Enter the quantity";
  else if (!Number.isInteger(q) || q < 1) e[k("quantity")] = "A whole number, 1 or more";
  else if (q > QTY_MAX) e[k("quantity")] = `At most ${QTY_MAX}`;
  if (!p.brand.trim()) e[k("brand")] = "Choose the brand";
  if (!p.color) e[k("color")] = "Choose the color";
  if (!p.packing) e[k("packing")] = "Choose the packing";
  if (!p.expectedDelivery) e[k("expectedDelivery")] = "Choose the delivery date";
  else if (p.expectedDelivery < today && p.expectedDelivery !== p.savedDate) e[k("expectedDelivery")] = "Can't be in the past";
  return e;
}

/**
 * The stone order form (Sarvottam): order details once, then any number of stones ("Add another product").
 * Each stone: Type → Size → Variant (that picks the product from the inventory), then Quantity, Brand, Color, Packing,
 * a special note and the delivery date.
 * `mode`: "public" = the vendor link (no sign-in), "panel" = staff. `edit`: staff editing a saved order.
 */
export function StoneOrderForm({ mode, catalog, edit, lists }: { mode: "public" | "panel"; catalog: StoneOption[]; edit?: StoneOrderToEdit; lists: StoneLists }) {
  const router = useRouter();
  const today = todayIST();
  // Editing: a stone that is no longer offered (switched off) still shows on its saved line.
  const options = useMemo(() => {
    const all = [...catalog];
    for (const it of edit?.items ?? []) {
      const id = savedId(it);
      if (id && it.productName && !all.some((s) => s.id === id))
        all.push({ id, name: it.productName, type: it.stoneType ?? "", ...stoneParts(it.productName), ...(it.pairProductId ? { variant: stoneParts(it.productName).variant, pair: [it.productId!, it.pairProductId] as [string, string] } : {}) });
    }
    return all;
  }, [catalog, edit]);
  const types = useMemo(() => [...new Set(options.map((s) => s.type))], [options]);

  const [address, setAddress] = useState(edit?.address ?? "");
  const [email, setEmail] = useState(edit?.email ?? "");
  const [website, setWebsite] = useState(""); // hidden spam trap
  const [items, setItems] = useState<Draft[]>(() =>
    edit
      ? edit.items.map((it, i) => {
          const s = options.find((x) => x.id === savedId(it));
          return {
            key: i === 0 ? 0 : -i,
            type: s?.type ?? it.stoneType ?? "",
            size: s?.size ?? "",
            productId: s ? s.id : "",
            quantity: String(it.quantity),
            brand: it.brand,
            color: it.color,
            packing: it.packing ?? "",
            expectedDelivery: it.expectedDelivery,
            note: it.note ?? "",
            spares: it.spares ?? [],
            replacements: it.replacements ?? [],
            itemId: it.id,
            savedDate: it.expectedDelivery,
            delivered: it.delivered,
            savedProductId: s ? s.id : undefined,
            savedWeight: it.weightEach ?? null,
          };
        })
      : [emptyLine(0)],
  );
  // One delivery date for every product ("Same date for all products"); editing: on when the open products share a date
  const savedShared = edit ? sharedDate(edit.items) : "";
  const [same, setSame] = useState(savedShared !== null);
  const [common, setCommon] = useState(savedShared ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  const opened = useRef<string | null>(null);
  opened.current ??= contentOf(address, email, items);
  const dirty = !done && contentOf(address, email, items) !== opened.current;
  const leaving = useRef(false);

  // Closing the tab or reloading with unsaved changes: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const confirmDiscard = () =>
    confirmDialog({
      title: edit ? "Discard your changes?" : "Discard this order?",
      message: edit ? `Your changes to order ${edit.orderNo} haven't been saved. They will be lost.` : "This order hasn't been saved. What you entered will be lost.",
      tone: "danger",
      confirmLabel: edit ? "Discard changes" : "Discard order",
      cancelLabel: "Keep editing",
    });
  const cancel = async () => {
    if (dirty && !(await confirmDiscard())) return;
    leaving.current = true;
    if (cameFromApp()) router.back();
    else router.push(edit ? `/orders/${edit.orderNo}` : "/orders");
  };
  // Any link inside the app with unsaved changes: ask first.
  useEffect(() => {
    if (!dirty) return;
    const onClick = async (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!(await confirmDiscard())) return;
      leaving.current = true;
      router.push(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  const clearErr = (i: number, keys: string[]) =>
    setErrors((e) => {
      const n = { ...e };
      for (const k of keys) delete n[`items.${i}.${k}`];
      return n;
    });
  const update = (i: number, patch: Partial<Draft>, keys: string[]) => {
    setFormError(null);
    setItems((all) => all.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    clearErr(i, keys);
  };
  /** Type: the size and variant start again. */
  const setType = (i: number, type: string) => update(i, { type, size: "", productId: "" }, ["type", "size", "productId"]);
  /** Size: the same variant is kept when that size has it (e.g. Jaam, Red in 30 BT → 24 BT). */
  const setSize = (i: number, size: string) => {
    const p = items[i]!;
    const was = options.find((s) => s.id === p.productId);
    const same = was && options.find((s) => s.type === p.type && s.size === size && s.variant === was.variant);
    update(i, { size, productId: same?.id ?? "" }, ["size", "productId"]);
  };

  /** The shared date: every product that isn't delivered gets it. */
  const dropDateErrors = () => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== "commonDate" && !/^items\.\d+\.expectedDelivery$/.test(k))));
  const setSharedDate = (d: string) => {
    setFormError(null);
    setCommon(d);
    setItems((all) => withDate(all, d));
    dropDateErrors();
  };
  /** Ticked: every product takes one date (the one already picked, else the first product's). Unticked: each keeps that date and can change it. */
  const toggleSame = (on: boolean) => {
    setSame(on);
    if (on) setSharedDate(common || items.find((p) => !p.delivered)?.expectedDelivery || "");
    else dropDateErrors();
  };
  const add = (copyOf?: number) => {
    if (items.length >= MAX_PRODUCTS) return toast(`At most ${MAX_PRODUCTS} products in one order`, "error");
    setItems((all) => {
      const p = copyOf === undefined ? emptyLine() : { ...all[copyOf]!, key: nextKey++, itemId: undefined, savedDate: undefined, delivered: false };
      return [...all, same ? { ...p, expectedDelivery: common } : p];
    });
    setTimeout(() => listEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
  };
  const remove = async (i: number) => {
    const p = items[i]!;
    const filled = p.type || p.quantity || p.brand || p.color || p.packing || p.expectedDelivery || p.note || p.spares.length || p.replacements.length;
    if (filled && !(await confirmDialog({ title: `Remove product ${i + 1}?`, message: "What you entered for this product will be cleared.", tone: "danger", confirmLabel: "Remove" }))) return;
    setItems((all) => all.filter((_, j) => j !== i));
    setErrors({});
  };

  const submit = async () => {
    setFormError(null);
    const e: Errors = {};
    if (address.trim().length < 2) e.address = "Enter the name and address";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = "Enter a valid email address";
    items.forEach((p, i) => Object.assign(e, checkLine(p, i, today)));
    if (same) {
      // one date for all: check it once, at the top
      for (const k of Object.keys(e)) if (/^items\.\d+\.expectedDelivery$/.test(k)) delete e[k];
      const d = items.some((p) => !p.delivered) ? checkSharedDate(common, today, savedShared ?? "") : undefined;
      if (d) e.commonDate = d;
    }
    setErrors(e);
    if (Object.keys(e).length) {
      setFormError("Please fix the highlighted fields.");
      setTimeout(() => document.querySelector("[aria-invalid='true']")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
      return;
    }
    setBusy(true);
    try {
      const body = {
        address: address.trim(),
        email: email.trim(),
        website,
        items: items.map((p) => ({
          ...(edit ? { id: p.itemId ?? null } : {}),
          productId: p.productId,
          quantity: Number(p.quantity),
          brand: p.brand.trim(),
          color: p.color,
          packing: p.packing,
          expectedDelivery: p.expectedDelivery,
          note: p.note.trim(),
          spares: p.spares.map((r) => ({ productId: r.productId, brand: r.brand, color: r.color, packing: r.packing, qty: r.qty })),
          replacements: p.replacements.map((r) => ({ productId: r.productId, brand: r.brand, color: r.color, packing: r.packing, qty: r.qty, reason: r.reason ?? "", photoId: r.photoId ?? null })),
        })),
      };
      const res = await fetch(edit ? `/api/v1/orders/${edit.id}` : mode === "public" ? "/api/public/orders" : "/api/v1/orders", { method: edit ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; details?: { field: string; message: string }[]; orderNo?: string };
      if (!res.ok) {
        if (Array.isArray(data.details)) setErrors(Object.fromEntries(data.details.map((d) => [d.field, d.message])));
        setFormError(data.error ?? "Could not send the order. Please try again.");
        return;
      }
      if (edit) {
        toast(`Order ${edit.orderNo} updated`);
        router.push(`/orders/${edit.orderNo}`);
        router.refresh();
      } else if (mode === "panel") {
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
          Your order number is <b className="text-ink">{done}</b>. Thank you.{email.trim() ? ` We will contact you at ${email.trim()}.` : ""}
        </p>
        <button
          type="button"
          onClick={() => {
            const fresh = [emptyLine()];
            opened.current = contentOf(address, email, fresh);
            setDone(null);
            setItems(fresh);
            setSame(true);
            setCommon("");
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
  /** Weight of one piece: the saved one while the same stone stays chosen, else the product's weight */
  const eachOf = (p: Draft) => (p.productId && p.productId === p.savedProductId && p.savedWeight != null ? p.savedWeight : (options.find((s) => s.id === p.productId)?.weight ?? null));
  const totalWeight = kg(items.reduce((s, p) => s + (lineWeight(eachOf(p), Number(p.quantity) > 0 ? Number(p.quantity) : 0) ?? 0), 0));
  const err = (k: string) => errors[k];

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate className="space-y-5">
      {/* Order details (once per order) */}
      <section className="rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-5 py-3.5"><h2 className="text-sm font-bold text-ink">Order details</h2></div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <label className="block">
            <span className={field.label}>Name &amp; Address {req}</span>
            <textarea value={address} onChange={(e) => { setAddress(e.target.value); setFormError(null); setErrors((x) => ({ ...x, address: "" })); }} rows={2} maxLength={300} placeholder="e.g. Sharma Traders, Bagru, Jaipur" className={`${field.input} ${err("address") ? "border-red-400" : ""}`} aria-invalid={!!err("address")} />
            <Err msg={err("address")} />
          </label>
          <label className="block">
            <span className={field.label}>Email address <span className="font-normal text-ink-faint">(optional)</span></span>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setFormError(null); setErrors((x) => ({ ...x, email: "" })); }} maxLength={120} placeholder="name@example.com" autoComplete="email" className={`${field.input} ${err("email") ? "border-red-400" : ""}`} aria-invalid={!!err("email")} />
            <Err msg={err("email")} />
          </label>
          <CommonDelivery same={same} date={common} min={savedShared && savedShared < today ? savedShared : today} error={same ? err("commonDate") ?? itemDateError(errors) : undefined} onSame={toggleSame} onDate={setSharedDate} />
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
        </div>
      </section>

      {!catalog.length && (
        <p className="rounded-2xl border border-amber-400/50 bg-amber-50 px-5 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          No stones are set up yet. Add them under Products &amp; Inventory → Products first.
        </p>
      )}

      {items.map((p, i) => {
        const sizes = [...new Set(options.filter((s) => s.type === p.type).map((s) => s.size))];
        const variants = options.filter((s) => s.type === p.type && s.size === p.size);
        const chosen = options.find((s) => s.id === p.productId);
        const each = eachOf(p);
        const qtyNum = Number(p.quantity) > 0 && Number.isInteger(Number(p.quantity)) ? Number(p.quantity) : 0;
        const k = (f: string) => `items.${i}.${f}`;
        return (
          <section key={p.key} className="rounded-2xl border border-line bg-surface shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-ink">Product {i + 1}</h2>
                {chosen && (
                  <span className="inline-flex items-center gap-1.5 truncate rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
                    <Gem className="size-3" /> {chosen.name}
                  </span>
                )}
                {p.delivered && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">Delivered</span>}
              </div>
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

            <div className="space-y-4 p-5">
              {/* which stone */}
              <div className="grid gap-4 sm:grid-cols-3">
                <Pick label="Type" options={list(types)} value={p.type} onChange={(v) => setType(i, v)} error={err(k("type"))} />
                <Pick label="Size" options={sizes.map((s) => ({ value: s, label: sizeText(s) }))} value={p.size} onChange={(v) => setSize(i, v)} error={err(k("size"))} disabled={!p.type} placeholder={p.type ? "Choose…" : "Choose the type first"} />
                <Pick
                  label="Variant"
                  options={variants.map((s) => ({ value: s.id, label: s.variant }))}
                  value={p.productId}
                  onChange={(v) => update(i, { productId: v }, ["productId"])}
                  error={err(k("productId"))}
                  disabled={!p.type || !sizes.includes(p.size)}
                  placeholder={p.type && sizes.includes(p.size) ? "Choose…" : "Choose the size first"}
                />
              </div>
              {/* what the customer wants with it */}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Pick key={`brand-${p.key}`} label="Brand" options={list(lists.brands)} allowOther value={p.brand} onChange={(v) => update(i, { brand: v }, ["brand"])} error={err(k("brand"))} />
                <Pick label="Color" options={list(withSaved(lists.colors, p.color))} value={p.color} onChange={(v) => update(i, { color: v }, ["color"])} error={err(k("color"))} />
                <Pick label="Packing" options={list(withSaved(lists.packing, p.packing))} value={p.packing} onChange={(v) => update(i, { packing: v }, ["packing"])} error={err(k("packing"))} />
                <label className="block">
                  <span className={field.label}>Quantity{chosen?.pair ? " (pairs)" : ""} {req}</span>
                  <input type="number" inputMode="numeric" min={1} max={QTY_MAX} step={1} value={p.quantity} onChange={(e) => update(i, { quantity: e.target.value }, ["quantity"])} placeholder={chosen?.pair ? "e.g. 20 pairs" : "e.g. 25"} className={`${field.input} ${err(k("quantity")) ? "border-red-400" : ""}`} aria-invalid={!!err(k("quantity"))} />
                  {chosen?.pair && !err(k("quantity")) && (
                    <span className={field.hint}>{Number(p.quantity) > 0 ? `${p.quantity} Jaam + ${p.quantity} Runner stones` : "Each pair = 1 Jaam + 1 Runner stone"}</span>
                  )}
                  <Err msg={err(k("quantity"))} />
                </label>
              </div>
              {/* weight, from the products' weights (a pair = Jaam + Runner) */}
              {chosen && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-line bg-surface-2/60 px-4 py-2.5 text-sm" aria-label="Weight">
                  <span className="flex items-center gap-1.5 font-semibold text-ink"><Scale className="size-4 text-ink-faint" /> Weight</span>
                  {each ? (
                    <>
                      <span className="text-ink-soft">
                        {fmtKg(each)} per {chosen.pair ? "pair" : "piece"}
                        {chosen.pair && <span className="text-ink-faint"> (Jaam + Runner)</span>}
                      </span>
                      <span className="text-ink-soft">
                        Total: <b className="tabular-nums text-ink">{qtyNum ? `${qtyNum} × ${fmtKg(each)} = ${fmtKg(lineWeight(each, qtyNum)!)}` : "enter the quantity"}</b>
                      </span>
                    </>
                  ) : (
                    <span className="text-ink-faint">No weight saved for {chosen.pair ? "one of these stones" : "this stone"}. Add it on the product in Products &amp; Inventory.</span>
                  )}
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className={field.label}>Special note <span className="font-normal text-ink-faint">(optional)</span></span>
                  <textarea value={p.note} onChange={(e) => update(i, { note: e.target.value }, ["note"])} rows={2} maxLength={500} placeholder="Anything special about this product" className={field.input} />
                  <Err msg={err(k("note"))} />
                </label>
                {same && !p.delivered ? <SharedDateNote date={common} /> : <label className="block">
                  <span className={field.label}>Expected delivery date {req}</span>
                  <input type="date" min={p.savedDate && p.savedDate < today ? p.savedDate : today} value={p.expectedDelivery} onChange={(e) => update(i, { expectedDelivery: e.target.value }, ["expectedDelivery"])} className={`${field.input} ${err(k("expectedDelivery")) ? "border-red-400" : ""}`} aria-invalid={!!err(k("expectedDelivery"))} />
                  {p.expectedDelivery && !err(k("expectedDelivery")) && <span className={field.hint}>{ddmmyyyy(p.expectedDelivery)}</span>}
                  <Err msg={err(k("expectedDelivery"))} />
                </label>}
              </div>
              {/* Spares: loose stones with this line. Replacements (with photos) are for staff; the public order link doesn't show them. */}
              <div className="space-y-4 border-t border-line pt-4">
                <StonePartsPicker kind="spares" value={p.spares} onChange={(v) => update(i, { spares: v }, [])} title={`Spares for product ${i + 1}${chosen ? ` · ${chosen.name}` : ""}`} catalog={options} lists={lists} line={{ productId: p.productId, brand: p.brand, color: p.color, packing: p.packing }} />
                {mode === "panel" && (
                  <StonePartsPicker kind="replacements" value={p.replacements} onChange={(v) => update(i, { replacements: v }, [])} title={`Replacements for product ${i + 1}${chosen ? ` · ${chosen.name}` : ""}`} catalog={options} lists={lists} line={{ productId: p.productId, brand: p.brand, color: p.color, packing: p.packing }} />
                )}
              </div>
            </div>
          </section>
        );
      })}
      <div ref={listEnd} />

      <button type="button" onClick={() => add()} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-sm font-semibold text-ink-soft transition hover:border-brand/50 hover:text-brand">
        <PackagePlus className="size-5" /> Add another product
      </button>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-5 py-3 shadow-soft backdrop-blur">
        <div className="text-sm text-ink-soft">
          <b className="text-ink">{items.length}</b> product{items.length === 1 ? "" : "s"} · <b className="text-ink">{totalQty}</b> pcs
          {totalWeight > 0 && <> · <b className="text-ink">{fmtKg(totalWeight)}</b></>}
          {formError && <span className="ml-2 font-medium text-red-600">{formError}</span>}
        </div>
        <div className="flex items-center gap-2">
          {mode === "panel" && (
            <button type="button" disabled={busy} onClick={() => void cancel()} className={btn.secondary} title={dirty ? "Leave without saving (you'll be asked first)" : "Go back"}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy} className={btn.primary}>
            {edit ? <Save className="size-4" /> : mode === "public" ? <Send className="size-4" /> : <Plus className="size-4" />} {busy ? (edit ? "Saving…" : "Sending…") : edit ? "Save changes" : mode === "public" ? "Submit order" : "Save order"}
          </button>
        </div>
      </div>
    </form>
  );
}
