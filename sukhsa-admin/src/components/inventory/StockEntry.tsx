"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine, Pencil, Search, Trash2, X } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { INSUFFICIENT, fmtQty, qtyProblem, roundQty, type MovementKind } from "@/lib/inventory/catalog";

/** A product you can record stock for (what the picker and the form need). */
export interface StockPick {
  _id: string;
  code: string;
  name: string;
  uom: string;
  stockQty: number;
  categoryName?: string;
}

const signed = (kind: MovementKind, qty: number) => (kind === "in" ? qty : -qty);
/** "32x14" also finds "32*14". */
const loose = (s: string) => s.toUpperCase().replace(/[×*]/g, "X").replace(/\s+/g, " ").trim();

// ---------- IN / OUT switch ----------

function KindSwitch({ kind, onChange, big = false }: { kind: MovementKind; onChange: (k: MovementKind) => void; big?: boolean }) {
  const item = (k: MovementKind) => {
    const on = kind === k;
    const Icon = k === "in" ? ArrowDownToLine : ArrowUpFromLine;
    const tone = k === "in" ? "border-brand bg-brand text-on-brand" : "border-red-500 bg-red-500 text-white";
    return (
      <button
        key={k}
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => onChange(k)}
        className={`flex flex-1 items-center justify-center gap-2 rounded-xl border font-bold transition ${big ? "py-4 text-lg" : "py-2.5 text-sm"} ${
          on ? tone : "border-line bg-surface text-ink-soft hover:text-ink"
        }`}
      >
        <Icon className={big ? "size-5" : "size-4"} /> {k === "in" ? "IN" : "OUT"}
      </button>
    );
  };
  return (
    <div role="radiogroup" aria-label="IN or OUT" className="flex gap-2">
      {item("in")}
      {item("out")}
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
            {value.code} · In stock: <b className="text-ink">{fmtQty(value.stockQty)}</b> {value.uom}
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
                  {fmtQty(p.stockQty)} {p.uom}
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
function QtyField({ qty, setQty, uom, available, big }: { qty: string; setQty: (v: string) => void; uom: string; available: number | null; big?: boolean }) {
  const n = Number(qty);
  const short = qty !== "" && available !== null && Number.isFinite(n) && n > available;
  const bad = qty !== "" ? qtyProblem(n) : null;
  return (
    <label className="block">
      <span className={field.label}>Quantity{uom ? ` (${uom})` : ""}</span>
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
          {INSUFFICIENT} Available stock: {fmtQty(available!)} {uom}.
        </span>
      ) : bad ? (
        <span className="mt-1.5 block text-sm font-semibold text-red-600">{bad}</span>
      ) : null}
    </label>
  );
}

// ---------- record IN / OUT ----------

/**
 * Product + IN / OUT + quantity. Give `product` to fix the product (product page, Stock Levels row),
 * or `products` to pick one (guards, Stock Movements). OUT can't be more than the stock (the server checks it too).
 */
export function StockEntryForm({ product, products = [], onDone, big = false }: { product?: StockPick; products?: StockPick[]; onDone?: () => void; big?: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<StockPick | null>(product ?? null);
  const [kind, setKind] = useState<MovementKind>("in");
  const [qty, setQty] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const p = product ?? picked;
  const n = Number(qty);
  const available = kind === "out" && p ? p.stockQty : null;
  const blocked = !p || qty === "" || !!qtyProblem(n) || (available !== null && n > available);
  const after = p && qty !== "" && !qtyProblem(n) ? roundQty(p.stockQty + signed(kind, n)) : null;

  const submit = () => {
    if (!p || blocked) return;
    setError(null);
    start(async () => {
      try {
        await api("/api/v1/inventory/movements", { body: { productId: p._id, kind, qty: n } });
        toast(`${kind === "in" ? "IN" : "OUT"} ${fmtQty(n)} ${p.uom} · ${p.name}`);
        setQty("");
        if (!product) setPicked({ ...p, stockQty: roundQty(p.stockQty + signed(kind, n)) });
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
      <KindSwitch kind={kind} onChange={setKind} big={big} />
      {!product && (
        <div>
          <span className={field.label}>Product</span>
          <ProductPicker products={products} value={picked} onChange={setPicked} big={big} />
        </div>
      )}
      <QtyField qty={qty} setQty={setQty} uom={p?.uom ?? ""} available={available} big={big} />
      {p && after !== null && after >= 0 && (
        <p className="text-sm text-ink-soft">
          Stock now {fmtQty(p.stockQty)} → after this <b className="text-ink">{fmtQty(after)}</b> {p.uom}
        </p>
      )}
      <FormError message={error} />
      <button type="submit" disabled={pending || blocked} className={`${btn.primary} w-full ${big ? "py-3.5 text-base" : ""} ${kind === "out" ? "bg-red-500!" : ""}`}>
        {pending ? "Saving…" : `Save ${kind === "in" ? "IN" : "OUT"}`}
      </button>
    </form>
  );
}

/** Button + dialog around StockEntryForm. */
export function StockEntryButton({ product, products, compact = false }: { product?: StockPick; products?: StockPick[]; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0);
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
        <ArrowDownToLine className={compact ? "size-3.5" : "size-4"} /> {compact ? "IN / OUT" : "Record IN / OUT"}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={product ? `IN / OUT · ${product.name}` : "Record IN / OUT"} subtitle={product ? `In stock: ${fmtQty(product.stockQty)} ${product.uom}` : "IN adds to the product's stock, OUT takes it away."}>
        <StockEntryForm key={key} product={product} products={products} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

// ---------- edit / delete an entry ----------

export interface MovementRow {
  _id: string;
  productName: string;
  uom: string;
  kind: MovementKind;
  qty: number;
}

/**
 * Edit (IN / OUT and quantity) or delete one entry. `stockNow` = the product's current stock: the form shows
 * what the stock becomes and stops a change that would take it below 0 (the server checks it too).
 */
export function MovementActions({ movement: m, stockNow }: { movement: MovementRow; stockNow: number | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MovementKind>(m.kind);
  const [qty, setQty] = useState(String(m.qty));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const n = Number(qty);
  // Stock without this entry, then with the edited one.
  const base = stockNow === null ? null : roundQty(stockNow - signed(m.kind, m.qty));
  const after = base !== null && qty !== "" && !qtyProblem(n) ? roundQty(base + signed(kind, n)) : null;
  const available = kind === "out" && base !== null ? base : null;
  const changed = kind !== m.kind || n !== m.qty;
  const blocked = qty === "" || !!qtyProblem(n) || (after !== null && after < 0) || !changed;
  const deleteLeaves = stockNow === null ? null : roundQty(stockNow - signed(m.kind, m.qty));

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
      <button
        type="button"
        className={btn.ghost}
        onClick={() => {
          setKind(m.kind);
          setQty(String(m.qty));
          setError(null);
          setOpen(true);
        }}
        aria-label={`Edit ${m.kind === "in" ? "IN" : "OUT"} ${m.qty} ${m.productName}`}
      >
        <Pencil className="size-3.5" /> Edit
      </button>
      <button
        type="button"
        disabled={pending}
        className={`${btn.ghost} hover:text-red-600!`}
        aria-label={`Delete ${m.kind === "in" ? "IN" : "OUT"} ${m.qty} ${m.productName}`}
        onClick={async () => {
          if (deleteLeaves !== null && deleteLeaves < 0) {
            toast(`Can't delete: ${m.productName} would go below 0 (only ${fmtQty(stockNow!)} ${m.uom} left).`, "error");
            return;
          }
          const ok = await confirmDialog({
            title: `Delete this ${m.kind === "in" ? "IN" : "OUT"}?`,
            message: `${m.kind === "in" ? "IN" : "OUT"} ${fmtQty(m.qty)} ${m.uom} · ${m.productName}.${deleteLeaves !== null ? ` Stock becomes ${fmtQty(deleteLeaves)} ${m.uom}.` : ""}`,
            confirmLabel: "Delete",
            tone: "danger",
          });
          if (!ok) return;
          start(async () => {
            try {
              await api(`/api/v1/inventory/movements/${m._id}`, { method: "DELETE" });
              toast("Entry deleted");
              router.refresh();
            } catch (e) {
              toast((e as Error).message, "error");
            }
          });
        }}
      >
        <Trash2 className="size-3.5" /> Delete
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
          <QtyField qty={qty} setQty={setQty} uom={m.uom} available={available} />
          {after !== null && after < 0 && kind === "in" && <p className="text-sm font-semibold text-red-600">This would take the stock below 0.</p>}
          {after !== null && after >= 0 && stockNow !== null && (
            <p className="text-sm text-ink-soft">
              Stock now {fmtQty(stockNow)} → after this <b className="text-ink">{fmtQty(after)}</b> {m.uom}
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
