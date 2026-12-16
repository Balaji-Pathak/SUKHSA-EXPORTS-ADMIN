"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { Badge, btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { ddmmyyyy } from "@/lib/orders/fields";
import { isDueOrder, itemClosed, itemLeft, itemSent, productName } from "@/lib/orders/order-stats";
import { fmtQty } from "@/lib/inventory/catalog";
import type { Dispatch } from "@/lib/inventory/dispatch";
import type { OrderView } from "@/lib/services/orders";
import type { StockPick } from "./StockEntry";

type Item = OrderView["items"][number];
const unit = (i: Item) => (i.pairProductId ? "pairs" : "pcs");

/**
 * OUT from an existing order: choose the order, then type how many of each product are going now. It takes the place of
 * the product list on the OUT form; the vehicle and driver above are shared. `getTrip` checks them (null = something is
 * missing, and it is pointed out).
 */
export function OrderOut({ products, getTrip, onClose, onSaved }: { products: StockPick[]; getTrip: () => Dispatch | null; onClose: () => void; onSaved: () => void }) {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderView[] | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  /** Which way the next screen slides in */
  const [back, setBack] = useState(false);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let on = true;
    api<{ orders: OrderView[] }>("/api/v1/orders?status=open", { method: "GET" })
      .then((r) => on && setOrders(r.orders))
      .catch((e) => on && setError((e as Error).message));
    return () => {
      on = false;
    };
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (orders ?? []).filter((o) => !s || `${o.orderNo} ${o.address} ${o.items.map(productName).join(" ")}`.toLowerCase().includes(s));
  }, [orders, q]);

  const stock = useMemo(() => new Map(products.map((p) => [p._id, p.stockQty])), [products]);
  /** Stock that can go out for this line (a pair needs both stones). null = not linked to a stock product. */
  const available = (i: Item) => (i.productId ? Math.min(...[i.productId, i.pairProductId].filter((x): x is string => !!x).map((id) => stock.get(id) ?? 0)) : null);

  /** What the typed quantity means: an error, or what will be due after it. */
  const check = (i: Item): { bad: boolean; text: string } | null => {
    const v = (qty[i.id] ?? "").trim();
    if (!v) return null;
    const n = Number(v);
    const left = itemLeft(i);
    const have = available(i);
    if (!Number.isInteger(n) || n < 0) return { bad: true, text: "Enter a whole number" };
    if (n === 0) return null;
    if (n > left) return { bad: true, text: `Can't send ${n}. Only ${left} remaining` };
    if (have !== null && n > have) return { bad: true, text: `Not enough stock. Only ${fmtQty(have)} available` };
    return { bad: false, text: left - n ? `${left - n} will be due` : "Fully delivered" };
  };

  const choose = (o: OrderView) => {
    setQty({});
    setError(null);
    setBack(false);
    setOrder(o);
  };

  if (!order)
    return (
      <div key="list" className={`space-y-3 ${back ? "animate-slide-from-left" : "animate-slide-from-right"}`}>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onClose} className={btn.secondary}>
            <ArrowLeft className="size-4" /> Back
          </button>
          <h2 className="text-base font-bold text-ink">Choose an order</h2>
          <span className="relative block w-full sm:ml-auto sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order ID, name or product" aria-label="Search orders" className={`${field.input} pl-9`} />
          </span>
        </div>
        <FormError message={error} />
        {!orders && !error && (
          <p className="flex items-center justify-center gap-2 rounded-2xl border border-line py-12 text-sm text-ink-faint">
            <Loader2 className="size-4 animate-spin" /> Loading orders…
          </p>
        )}
        {orders && !shown.length && <p className="rounded-2xl border border-line px-4 py-12 text-center text-sm text-ink-faint">{q ? `No open order matches “${q}”.` : "No open orders. Every order is delivered."}</p>}
        {!!shown.length && (
          <ul className="max-h-[60dvh] divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {shown.map((o) => {
              const left = o.items.reduce((s, i) => s + itemLeft(i), 0);
              return (
                <li key={o.id}>
                  <button type="button" onClick={() => choose(o)} className="group flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold tracking-wide text-ink-faint">{o.orderNo}</span>
                        {isDueOrder(o) ? <Badge tone="amber">{left} due</Badge> : <Badge>{left} to send</Badge>}
                      </span>
                      <span className="mt-0.5 block truncate font-semibold text-ink">{o.address}</span>
                      <span className="block text-xs text-ink-faint">
                        {o.items.length} product{o.items.length === 1 ? "" : "s"}
                        {o.nextDelivery ? ` · delivery ${ddmmyyyy(o.nextDelivery)}` : ""}
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );

  const going = order.items.filter((i) => itemLeft(i) > 0 && Number(qty[i.id]) > 0);
  const wrong = order.items.filter((i) => check(i)?.bad).length;
  const total = going.reduce((s, i) => s + Number(qty[i.id]), 0);

  const save = async () => {
    if (!going.length || wrong) return;
    const trip = getTrip();
    if (!trip) return;
    const ok = await confirmDialog({
      title: `Send goods of ${order.orderNo}?`,
      message: `${going.map((i) => `${productName(i)}: ${qty[i.id]} of ${itemLeft(i)} ${unit(i)}`).join("\n")}\n\nVehicle ${trip.vehicleNo} · Driver ${trip.driverMobile}`,
      confirmLabel: "Save OUT",
      tone: "danger",
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      try {
        const r = await api<{ orderNo: string; sent: number; due: number }>(`/api/v1/orders/${order.id}/dispatch`, { body: { dispatch: trip, items: going.map((i) => ({ itemId: i.id, qty: Number(qty[i.id]) })) } });
        toast(`OUT saved for ${r.orderNo} · ${r.due ? `${fmtQty(r.due)} due` : "fully delivered"}`);
        router.refresh();
        onSaved();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <div key={order.id} className="animate-slide-from-right space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setBack(true);
            setError(null);
            setOrder(null);
          }}
          className={btn.secondary}
        >
          <ArrowLeft className="size-4" /> Back
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold tracking-wide text-ink-faint">{order.orderNo}</div>
          <h2 className="truncate text-base font-bold text-ink">{order.address}</h2>
        </div>
        <button type="button" onClick={() => setQty(Object.fromEntries(order.items.filter((i) => itemLeft(i) > 0).map((i) => [i.id, String(itemLeft(i))])))} className={btn.ghost}>
          Fill all remaining
        </button>
      </div>

      <ul className="divide-y divide-line rounded-2xl border border-line">
        {order.items.map((i) => {
          const left = itemLeft(i);
          const c = check(i);
          const have = available(i);
          const closed = itemClosed(i);
          return (
            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-48 flex-1">
                <div className="font-semibold text-ink">{productName(i)}</div>
                <div className="text-xs text-ink-faint">{[i.brand, i.color, i.packing].filter(Boolean).join(" · ")}</div>
                <div className="mt-1 text-xs text-ink-soft">
                  Ordered <b className="text-ink">{i.quantity}</b> {unit(i)} · Sent <b className="text-ink">{itemSent(i)}</b> · Remaining <b className="text-ink">{left}</b>
                  {left > 0 && have !== null && (
                    <>
                      {" "}· Stock <b className={have < left ? "text-red-600" : "text-ink"}>{fmtQty(have)}</b>
                    </>
                  )}
                  {closed > 0 && ` · ${closed} closed`}
                </div>
              </div>
              {left > 0 ? (
                <label className="w-full sm:w-52">
                  <span className="sr-only">Send now: {productName(i)}</span>
                  <input
                    value={qty[i.id] ?? ""}
                    onChange={(e) => {
                      setError(null);
                      setQty((m) => ({ ...m, [i.id]: e.target.value }));
                    }}
                    type="number"
                    min={0}
                    max={left}
                    step={1}
                    inputMode="numeric"
                    placeholder="Send now"
                    aria-invalid={!!c?.bad}
                    className={`${field.input} text-right font-semibold tabular-nums ${c?.bad ? "border-red-500! text-red-600!" : ""}`}
                  />
                  <span aria-live="polite" className={`mt-1 block min-h-4 text-right text-xs font-semibold ${c?.bad ? "text-red-600" : c?.text === "Fully delivered" ? "text-brand" : "text-amber-600"}`}>{c?.text}</span>
                </label>
              ) : (
                <Badge tone="green">Delivered</Badge>
              )}
            </li>
          );
        })}
      </ul>

      <FormError message={error} />
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-soft backdrop-blur">
        <div className="text-sm text-ink-soft">
          {wrong ? (
            <span className="font-semibold text-red-600">Fix {wrong} quantit{wrong === 1 ? "y" : "ies"} first</span>
          ) : going.length ? (
            <>
              <b className="text-ink">{going.length}</b> product{going.length === 1 ? "" : "s"} · sending <b className="text-ink">{fmtQty(total)}</b>
            </>
          ) : (
            "Type how many of each product are going now."
          )}
        </div>
        <button type="button" disabled={pending || !going.length || wrong > 0} onClick={() => void save()} className={`${btn.primary} bg-red-500!`}>
          {pending ? "Saving…" : "Save OUT"}
        </button>
      </div>
    </div>
  );
}
