"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Eraser, ListChecks, Search, X } from "lucide-react";
import { FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { fmtQty, movementLabel, qtyProblem, roundQty } from "@/lib/inventory/catalog";
import { EMPTY_DISPATCH, readDispatch, type DispatchForm } from "@/lib/inventory/dispatch";
import { DispatchFields } from "./DispatchFields";
import { OrderOut } from "./OrderOut";
import { KindSwitch, type StockPick } from "./StockEntry";

/** "32x14" also finds "32*14"; "14 JT" also finds "14JT". */
const loose = (s: string) => s.toUpperCase().replace(/[×*]/g, "X").replace(/\s+/g, " ").trim();
const squash = (s: string) => loose(s).replace(/ /g, "");

const KIND_HELP = {
  in: "Good pieces received or made. Adds to the available stock.",
  out: "Pieces sent out in a vehicle. Takes them off the available stock.",
} as const;

/**
 * Record IN or OUT for many products at once: pick IN / OUT, narrow the list by category or search
 * (e.g. "14 JT"), type the quantity next to each product, save once. Quantities stay while the search changes,
 * so products from different categories can go in one save. OUT also asks for the vehicle and driver. All or nothing on the server.
 */
export function BulkStockEntry({ products, initialQuery = "", big = false, canOrders = false }: { products: StockPick[]; initialQuery?: string; big?: boolean; /** OUT can also be made from an existing order (not for guards: they don't see orders) */ canOrders?: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<"in" | "out">("in");
  const [category, setCategory] = useState("");
  const [q, setQ] = useState(initialQuery);
  const [onlyEntered, setOnlyEntered] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [dispatch, setDispatch] = useState<DispatchForm>(EMPTY_DISPATCH);
  const [showMissing, setShowMissing] = useState(false);
  const [fromOrder, setFromOrder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const inputs = useRef(new Map<string, HTMLInputElement>());

  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of products) m.set(p.categoryName ?? "", (m.get(p.categoryName ?? "") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "en", { numeric: true }));
  }, [products]);

  const entered = products.filter((p) => (qty[p._id] ?? "").trim() !== "");
  const shown = useMemo(() => {
    const words = loose(q).split(" ").filter(Boolean);
    return products.filter((p) => {
      if (onlyEntered) return (qty[p._id] ?? "").trim() !== "";
      if (category && p.categoryName !== category) return false;
      if (!words.length) return true;
      const hay = loose(`${p.code} ${p.name} ${p.categoryName ?? ""}`);
      return words.every((w) => hay.includes(w)) || squash(`${p.code} ${p.name}`).includes(squash(q));
    });
  }, [products, q, category, onlyEntered, qty]);

  /** What is wrong with one typed quantity (null = fine or empty). */
  const problem = (p: StockPick): string | null => {
    const v = (qty[p._id] ?? "").trim();
    if (!v) return null;
    const n = Number(v);
    const bad = qtyProblem(n);
    if (bad) return bad;
    if (kind === "out" && n > p.stockQty) return `Only ${fmtQty(p.stockQty)} available`;
    return null;
  };
  const wrong = entered.filter((p) => problem(p));
  const total = roundQty(entered.reduce((s, p) => s + (Number(qty[p._id]) || 0), 0));

  const setOne = (id: string, v: string) => {
    setError(null);
    setQty((m) => ({ ...m, [id]: v }));
  };
  const clearAll = async () => {
    if (entered.length > 1 && !(await confirmDialog({ title: "Clear all quantities?", message: `${entered.length} products have a quantity typed in. They will be cleared.`, confirmLabel: "Clear all", tone: "danger" }))) return;
    setQty({});
    setOnlyEntered(false);
  };
  /** Enter moves to the next product's quantity. */
  const next = (id: string) => {
    const i = shown.findIndex((p) => p._id === id);
    const nxt = shown[i + 1];
    if (nxt) inputs.current.get(nxt._id)?.focus();
  };

  /** The vehicle and driver, or null: then the first box that needs attention is shown (it can be above the product list). */
  const getTrip = () => {
    const { value, errors } = readDispatch(dispatch);
    const missing = Object.keys(errors)[0];
    if (!missing) return value;
    setShowMissing(true);
    const el = document.getElementById(`dispatch-${missing}`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
    return null;
  };

  const save = async () => {
    if (!entered.length || wrong.length) return;
    // IN and OUT both need the vehicle and the driver (Inward / Dispatch details).
    const trip = getTrip();
    if (!trip) return;
    const label = movementLabel({ kind });
    const ok = await confirmDialog({
      title: `Save ${label} for ${entered.length} product${entered.length === 1 ? "" : "s"}?`,
      message: `${entered
        .slice(0, 6)
        .map((p) => `${p.name}: ${fmtQty(Number(qty[p._id]))}`)
        .join("\n")}${entered.length > 6 ? `\n…and ${entered.length - 6} more` : ""}\n\nTotal ${fmtQty(total)}.${trip ? `\nVehicle ${trip.vehicleNo} · Driver ${trip.driverMobile}` : ""}`,
      confirmLabel: `Save ${label}`,
      tone: kind === "out" ? "danger" : undefined,
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      try {
        const r = await api<{ saved: number; totalQty: number }>("/api/v1/inventory/movements/bulk", { body: { kind, items: entered.map((p) => ({ productId: p._id, qty: Number(qty[p._id]) })), dispatch: trip } });
        toast(`${label} saved for ${r.saved} product${r.saved === 1 ? "" : "s"} · ${fmtQty(r.totalQty)}`);
        setQty({});
        setDispatch(EMPTY_DISPATCH);
        setShowMissing(false);
        setOnlyEntered(false);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  const out = kind === "out";
  return (
    <div className="space-y-4">
      <div>
        <KindSwitch kind={kind} onChange={(k) => { setKind(k === "out" ? "out" : "in"); setFromOrder(false); }} big={big} />
        <p className="mt-2 text-xs text-ink-faint">{KIND_HELP[kind]}</p>
      </div>

      <DispatchFields value={dispatch} onChange={setDispatch} showErrors={showMissing} inward={!out} />

      {out && fromOrder ? (
        <div className="overflow-x-clip">
          <OrderOut
            products={products}
            getTrip={getTrip}
            onClose={() => setFromOrder(false)}
            onSaved={() => {
              setFromOrder(false);
              setDispatch(EMPTY_DISPATCH);
              setShowMissing(false);
            }}
          />
        </div>
      ) : (
      <>
      <div className={`grid gap-3 ${out && canOrders ? "sm:grid-cols-[14rem_minmax(0,1fr)_auto]" : "sm:grid-cols-[14rem_minmax(0,1fr)]"}`}>
        <label className="block">
          <span className={field.label}>Category</span>
          <select value={category} onChange={(e) => { setCategory(e.target.value); setOnlyEntered(false); }} className={field.input}>
            <option value="">All categories ({products.length})</option>
            {categories.map(([c, n]) => (
              <option key={c} value={c}>
                {c || "No category"} ({n})
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={field.label}>Search</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setOnlyEntered(false); }} placeholder="Product name or code, e.g. 14 JT" className={`${field.input} pl-9 pr-9`} data-autofocus />
            {q && (
              <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-faint hover:text-ink" aria-label="Clear search">
                <X className="size-4" />
              </button>
            )}
          </span>
        </label>
        {out && canOrders && (
          <button type="button" onClick={() => setFromOrder(true)} className={`${btn.secondary} self-end justify-center whitespace-nowrap py-2.5`}>
            <ClipboardList className="size-4" /> From existing order
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-line">
        <div className="max-h-[60dvh] overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 bg-surface-2">
              <tr className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
                <th className="px-4 py-2.5">Product</th>
                <th className="hidden px-4 py-2.5 sm:table-cell">Category</th>
                <th className="px-4 py-2.5 text-right">Available</th>
                <th className="w-36 px-4 py-2.5 text-right">{out ? "OUT qty" : "IN qty"}</th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">After</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const v = qty[p._id] ?? "";
                const n = Number(v);
                const err = problem(p);
                const after = v.trim() && !err ? roundQty(p.stockQty + (out ? -n : n)) : null;
                return (
                  <tr key={p._id} className={`border-t border-line ${v.trim() ? (err ? "bg-red-500/5" : out ? "bg-red-500/[0.04]" : "bg-brand-soft/40") : ""}`}>
                    <td className="px-4 py-2">
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="text-xs text-ink-faint">
                        {p.code}
                        <span className="sm:hidden"> · {p.categoryName}</span>
                      </div>
                    </td>
                    <td className="hidden px-4 py-2 text-ink-soft sm:table-cell">{p.categoryName}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-ink">
                      {fmtQty(p.stockQty)} <span className="text-xs text-ink-faint">{p.uom}</span>
                    </td>
                    <td className="px-4 py-2">
                      <input
                        ref={(el) => {
                          if (el) inputs.current.set(p._id, el);
                          else inputs.current.delete(p._id);
                        }}
                        value={v}
                        onChange={(e) => setOne(p._id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            next(p._id);
                          }
                        }}
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        placeholder="—"
                        aria-label={`${movementLabel({ kind })} quantity for ${p.name}`}
                        aria-invalid={!!err}
                        className={`${field.input} py-2 text-right font-semibold tabular-nums ${err ? "border-red-500! text-red-600!" : ""}`}
                      />
                      {err && <span className="mt-1 block text-right text-xs font-semibold text-red-600">{err}</span>}
                    </td>
                    <td className="hidden px-4 py-2 text-right tabular-nums md:table-cell">{after !== null ? <b className="text-ink">{fmtQty(after)}</b> : <span className="text-ink-faint">—</span>}</td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-ink-faint">
                    {onlyEntered ? "No quantities typed in yet." : `No product matches${q ? ` “${q}”` : ""}${category ? ` in ${category}` : ""}.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <FormError message={error} />

      {/* Save bar: what will be saved, across every category and search */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-soft backdrop-blur">
        <div className="text-sm text-ink-soft">
          {entered.length ? (
            <>
              <b className="text-ink">{entered.length}</b> product{entered.length === 1 ? "" : "s"} · total <b className="text-ink">{fmtQty(total)}</b>
              {wrong.length > 0 && <span className="ml-2 font-semibold text-red-600">Fix {wrong.length} quantit{wrong.length === 1 ? "y" : "ies"} first</span>}
            </>
          ) : (
            "Type a quantity next to each product."
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {entered.length > 0 && (
            <>
              <button type="button" onClick={() => setOnlyEntered((x) => !x)} className={btn.ghost} aria-pressed={onlyEntered}>
                <ListChecks className="size-4" /> {onlyEntered ? "Show all" : "Show entered only"}
              </button>
              <button type="button" onClick={() => void clearAll()} className={btn.ghost}>
                <Eraser className="size-4" /> Clear
              </button>
            </>
          )}
          <button type="button" disabled={pending || !entered.length || wrong.length > 0} onClick={() => void save()} className={`${btn.primary} ${big ? "px-6 py-3 text-base" : ""} ${out ? "bg-red-500!" : ""}`}>
            {pending ? "Saving…" : `Save ${movementLabel({ kind })}${entered.length ? ` (${entered.length})` : ""}`}
          </button>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
