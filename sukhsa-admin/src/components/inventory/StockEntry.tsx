"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine, Ban, PackageX, Pencil, Search, X } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { todayIST } from "@/lib/dates";
import { INSUFFICIENT, fmtQty, movementLabel, qtyProblem, roundQty, stockEffect, type MovementKind, type StockDirection } from "@/lib/inventory/catalog";
import { useRejectReasons } from "@/lib/client/use-reject-reasons";

/** A product you can record stock for (what the picker and the form need). */
export interface StockPick {
  _id: string;
  code: string;
  name: string;
  uom: string | null;
  stockQty: number;
  categoryName?: string;
}

/** "32x14" also finds "32*14". */
const loose = (s: string) => s.toUpperCase().replace(/[×*]/g, "X").replace(/\s+/g, " ").trim();

// ---------- IN / OUT / Rejected switch ----------

export function KindSwitch({ kind, onChange, big = false, kinds = ["in", "out"] }: { kind: MovementKind; onChange: (k: MovementKind) => void; big?: boolean; kinds?: readonly MovementKind[] }) {
  const item = (k: MovementKind) => {
    const on = kind === k;
    const Icon = k === "in" ? ArrowDownToLine : k === "out" ? ArrowUpFromLine : PackageX;
    const tone = k === "in" ? "border-brand bg-brand text-on-brand" : k === "out" ? "border-red-500 bg-red-500 text-white" : "border-amber-600 bg-amber-600 text-white";
    return (
      <button
        key={k}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => onChange(k)}
        className={`flex flex-1 items-center justify-center gap-2 rounded-xl border font-bold transition ${big ? "py-4 text-base" : "py-2.5 text-sm"} ${
          on ? tone : "border-line bg-surface text-ink-soft hover:text-ink"
        }`}
      >
        <Icon className={big ? "size-5" : "size-4"} /> {movementLabel({ kind: k })}
      </button>
    );
  };
  return (
    <div role="radiogroup" aria-label="Type of entry" className="flex gap-2">
      {kinds.map(item)}
    </div>
  );
}

// ---------- product picker ----------

function ProductPicker({ products, value, onChange, big }: { products: StockPick[]; value: StockPick | null; onChange: (p: StockPick | null) => void; big?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => {
    const words = loose(q).split(" ").filter(Boolean);
    const hit = (p: StockPick) => {
      const hay = loose(`${p.code} ${p.name} ${p.categoryName ?? ""}`);
      return words.every((w) => hay.includes(w));
    };
    return products.filter(hit).slice(0, 60);
  }, [products, q]);

  if (value)
    return (
      <div className={`flex items-center justify-between gap-3 rounded-xl border border-brand bg-brand-soft/50 px-3 ${big ? "py-3" : "py-2.5"}`}>
        <div className="min-w-0">
          <div className="truncate font-semibold text-ink">{value.name}</div>
          <div className="text-xs text-ink-soft">
            {value.code} · Available: <b className="text-ink">{fmtQty(value.stockQty)}</b>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setQ("");
            setOpen(true);
            setTimeout(() => inputRef.current?.focus(), 0);
          }}
          className={btn.ghost}
          aria-label="Choose another product"
        >
          <X className="size-3.5" /> Change
        </button>
      </div>
    );

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches[0]) {
            e.preventDefault();
            onChange(matches[0]);
          }
        }}
        placeholder="Type product name or code"
        aria-label="Product"
        className={`${field.input} pl-9 ${big ? "py-3 text-base" : ""}`}
        data-autofocus
      />
      {open && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl">
          {matches.map((p) => (
            <li key={p._id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onChange(p)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{p.name}</span>
                  <span className="block text-xs text-ink-faint">
                    {p.code}
                    {p.categoryName ? ` · ${p.categoryName}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-ink-soft">
                  {fmtQty(p.stockQty)}
                </span>
              </button>
            </li>
          ))}
          {!matches.length && <li className="px-3 py-2 text-sm text-ink-faint">No product matches “{q}”</li>}
        </ul>
      )}
    </div>
  );
}

// ---------- quantity with the OUT check ----------

/** `available` = stock that can still go out (null = no limit, e.g. IN). */
function QtyField({ qty, setQty, available, big, label = "Quantity" }: { qty: string; setQty: (v: string) => void; available: number | null; big?: boolean; label?: string }) {
  const n = Number(qty);
  const short = qty !== "" && available !== null && Number.isFinite(n) && n > available;
  const bad = qty !== "" ? qtyProblem(n) : null;
  return (
    <label className="block">
      <span className={field.label}>{label}</span>
      <input
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        required
        aria-invalid={short || !!bad}
        placeholder="e.g. 14"
        className={`${field.input} ${big ? "py-3 text-lg font-semibold" : ""} ${short || bad ? "border-red-500! bg-red-500/10! text-red-600! focus:border-red-500! focus:ring-red-500/25!" : ""}`}
      />
      {short ? (
        <span className="mt-1.5 block text-sm font-semibold text-red-600">
          {INSUFFICIENT} Available stock: {fmtQty(available!)}.
        </span>
      ) : bad ? (
        <span className="mt-1.5 block text-sm font-semibold text-red-600">{bad}</span>
      ) : null}
    </label>
  );
}

// ---------- record IN / OUT / Rejected ----------

const KIND_HELP: Record<MovementKind, string> = {
  in: "Good pieces received or made. Adds to the available stock.",
  out: "Pieces sent out or used. Takes them off the available stock.",
  rejected: "Bad pieces. Recorded separately, never counted as available stock.",
};

/**
 * Type (IN / OUT / Rejected) + product + quantity; a rejection also needs a reason (required) and a date.
 * Give `product` to fix the product (product page, Stock Levels row), or `products` to pick one (guards, Stock History).
 * Nothing can take the stock below 0 (the server checks it too).
 */
export function StockEntryForm({ product, products = [], onDone, big = false, initialKind = "in" }: { product?: StockPick; products?: StockPick[]; onDone?: () => void; big?: boolean; initialKind?: MovementKind }) {
  const reasons = useRejectReasons();
  const router = useRouter();
  const [picked, setPicked] = useState<StockPick | null>(product ?? null);
  const [kind, setKind] = useState<MovementKind>(initialKind);
  const [direction, setDirection] = useState<StockDirection>("in");
  const [reason, setReason] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [date, setDate] = useState(todayIST());
  const [qty, setQty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const p = product ?? picked;
  const n = Number(qty);
  const rejected = kind === "rejected";
  const effect = stockEffect({ kind, direction, qty: n });
  const available = p && effect < 0 ? p.stockQty : null;
  const fullReason = (reason === "Other" ? otherReason : reason).trim();
  const blocked = !p || (rejected && (fullReason.length < 3 || !date)) || qty === "" || !!qtyProblem(n) || (available !== null && n > available);
  const after = p && qty !== "" && !qtyProblem(n) ? roundQty(p.stockQty + effect) : null;

  const submit = () => {
    if (!p || blocked) return;
    setError(null);
    start(async () => {
      try {
        await api("/api/v1/inventory/movements", { body: { productId: p._id, kind, qty: n, ...(rejected ? { direction, reason: fullReason, date } : {}) } });
        toast(`${movementLabel({ kind, direction })} ${fmtQty(n)} · ${p.name}`);
        setQty("");
        setReason("");
        setOtherReason("");
        if (!product) setPicked({ ...p, stockQty: roundQty(p.stockQty + effect) });
        router.refresh();
        onDone?.();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      {/* Opened for rejected stock: only rejected (IN / OUT are recorded on the Record Stock page) */}
      {initialKind === "rejected" ? (
        <p className="text-xs text-ink-faint">{KIND_HELP.rejected}</p>
      ) : (
        <div>
          <KindSwitch kind={kind} onChange={setKind} big={big} kinds={["in", "out", "rejected"]} />
          <p className="mt-2 text-xs text-ink-faint">{KIND_HELP[kind]}</p>
        </div>
      )}
      {rejected && (
        <fieldset>
          <legend className={field.label}>Where is the defect from?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["in", "Defect from the Supplier", "Bad when they reached us. Stock stays the same."],
                ["out", "In Factory", "Went bad in our factory. Stock goes down."],
              ] as const
            ).map(([v, title, help]) => (
              <label key={v} className={`flex! cursor-pointer gap-2.5 rounded-xl border p-3 transition ${direction === v ? "border-amber-600 bg-amber-500/10" : "border-line hover:border-ink-faint"}`}>
                <input type="radio" name="direction" value={v} checked={direction === v} onChange={() => setDirection(v)} className="mt-0.5 w-auto shrink-0 accent-amber-600" />
                <span>
                  <span className="block text-sm font-semibold text-ink">{title}</span>
                  <span className="block text-xs text-ink-soft">{help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!product && (
        <div>
          <span className={field.label}>Product</span>
          <ProductPicker products={products} value={picked} onChange={setPicked} big={big} />
        </div>
      )}
      <QtyField qty={qty} setQty={setQty} available={available} big={big} label={rejected ? "Rejected quantity" : "Quantity"} />
      {rejected && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={field.label}>Reason *</span>
              <select value={reason} onChange={(e) => setReason(e.target.value)} required className={field.input}>
                <option value="" disabled>
                  Choose a reason
                </option>
                {reasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={field.label}>Date *</span>
              <input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} required className={field.input} />
            </label>
          </div>
          {reason === "Other" && (
            <label className="block">
              <span className={field.label}>What was wrong? *</span>
              <input value={otherReason} onChange={(e) => setOtherReason(e.target.value)} required minLength={3} maxLength={120} placeholder="e.g. Cracked body" className={field.input} />
            </label>
          )}
        </>
      )}
      {p && after !== null && after >= 0 && (
        <p className="text-sm text-ink-soft">
          Available now {fmtQty(p.stockQty)} → after this <b className="text-ink">{fmtQty(after)}</b>
        </p>
      )}
      <FormError message={error} />
      <button type="submit" disabled={pending || blocked} className={`${btn.primary} w-full ${big ? "py-3.5 text-base" : ""} ${kind === "out" ? "bg-red-500!" : rejected ? "bg-amber-600! text-white!" : ""}`}>
        {pending ? "Saving…" : rejected ? "Save rejected" : `Save ${movementLabel({ kind })}`}
      </button>
    </form>
  );
}

/** Button + dialog around StockEntryForm. */
export function StockEntryButton({ product, products, compact = false, initialKind }: { product?: StockPick; products?: StockPick[]; compact?: boolean; initialKind?: MovementKind }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
  const label = initialKind === "rejected" ? "Record rejected stock" : "Record stock";
  const Icon = initialKind === "rejected" ? PackageX : ArrowDownToLine;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setKey((k) => k + 1);
          setOpen(true);
        }}
        className={compact ? btn.ghost : product ? btn.secondary : btn.primary}
      >
        <Icon className={compact ? "size-3.5" : "size-4"} /> {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={product ? `${label} · ${product.name}` : label} subtitle={product ? `Available: ${fmtQty(product.stockQty)}${product.uom ? ` ${product.uom}` : ""}` : undefined}>
        <StockEntryForm key={key} initialKind={initialKind} product={product} products={products} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

// ---------- edit / cancel an entry ----------

export interface MovementRow {
  _id: string;
  productName: string;
  uom: string;
  kind: MovementKind;
  direction?: StockDirection | null;
  cancelled?: unknown;
  qty: number;
  /** OUT made from an order: cancelled as a whole line, never edited */
  orderNo?: string | null;
  /** Made by receiving goods on a PO: changed only from the PO */
  poRef?: string | null;
}

/**
 * Edit (IN / OUT and quantity) or cancel one entry. A rejection can only be cancelled, by Admin (canManage). `stockNow` = the product's current stock: the form shows
 * what the stock becomes and stops a change that would take it below 0 (the server checks it too).
 */
export function MovementActions({ movement: m, stockNow, canManage = false }: { movement: MovementRow; stockNow: number | null; canManage?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MovementKind>(m.kind);
  const [qty, setQty] = useState(String(m.qty));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = Number(qty);
  // Stock without this entry, then with the edited one.
  const base = stockNow === null ? null : roundQty(stockNow - stockEffect(m));
  const after = base !== null && qty !== "" && !qtyProblem(n) ? roundQty(base + stockEffect({ kind, qty: n })) : null;
  const available = kind === "out" && base !== null ? base : null;
  const changed = kind !== m.kind || n !== m.qty;
  const blocked = qty === "" || !!qtyProblem(n) || (after !== null && after < 0) || !changed;
  const rejected = m.kind === "rejected";
  if (m.cancelled || (rejected && !canManage)) return null;
  if (m.poRef) return <span className="text-xs text-ink-faint" title="Cancel the receipt on the PO to undo it">From {m.poRef.split(" · ")[0]}</span>;

  const save = () =>
    start(async () => {
      setError(null);
      try {
        await api(`/api/v1/inventory/movements/${m._id}`, { method: "PATCH", body: { kind, qty: n } });
        setOpen(false);
        toast("Entry updated");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <span className="inline-flex items-center gap-1">
      {!rejected && !m.orderNo && (
        <button
          type="button"
          className={btn.ghost}
          onClick={() => {
            setKind(m.kind);
            setQty(String(m.qty));
            setError(null);
            setOpen(true);
          }}
          aria-label={`Edit ${movementLabel(m)} ${m.qty} ${m.productName}`}
        >
          <Pencil className="size-3.5" /> Edit
        </button>
      )}
      <button
        type="button"
        disabled={pending}
        className={`${btn.ghost} hover:text-red-600!`}
        aria-label={`Cancel ${movementLabel(m)} ${m.qty} ${m.productName}`}
        onClick={async () => {
          if (base !== null && base < 0) {
            toast(`Can't cancel: ${m.productName} would go below 0 (only ${fmtQty(stockNow!)} left).`, "error");
            return;
          }
          const yes = await confirmDialog({
            title: "Cancel this entry?",
            message: `${movementLabel(m)} ${fmtQty(m.qty)} · ${m.productName}.${base !== null ? ` Available stock becomes ${fmtQty(base)}.` : ""} It stays in the history, marked cancelled.${m.orderNo ? ` The quantity goes back to due on ${m.orderNo} (for a Jaam + Runner pair, both stones are cancelled).` : ""}`,
            confirmLabel: "Cancel entry",
            cancelLabel: "Keep it",
            tone: "danger",
          });
          if (!yes) return;
          start(async () => {
            try {
              await api(`/api/v1/inventory/movements/${m._id}`, { method: "DELETE", body: {} });
              toast("Entry cancelled");
              router.refresh();
            } catch (e) {
              toast((e as Error).message, "error");
            }
          });
        }}
      >
        <Ban className="size-3.5" /> Cancel
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Edit entry · ${m.productName}`} subtitle="The product's stock changes by the difference.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!blocked) save();
          }}
          className="space-y-4"
        >
          <KindSwitch kind={kind} onChange={setKind} />
          <QtyField qty={qty} setQty={setQty} available={available} />
          {after !== null && after < 0 && kind === "in" && <p className="text-sm font-semibold text-red-600">This would take the stock below 0.</p>}
          {after !== null && after >= 0 && stockNow !== null && (
            <p className="text-sm text-ink-soft">
              Available now {fmtQty(stockNow)} → after this <b className="text-ink">{fmtQty(after)}</b>
            </p>
          )}
          <FormError message={error} />
          <button type="submit" disabled={pending || blocked} className={`${btn.primary} w-full`}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </form>
      </Modal>
    </span>
  );
}
