"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCheck, Loader2, PackageCheck, Truck } from "lucide-react";
import { Badge, Card, btn, field } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { promptDialog, toast } from "@/components/ui/dialogs";
import { DispatchFields } from "@/components/inventory/DispatchFields";
import { api } from "@/lib/client/api";
import { todayIST } from "@/lib/dates";
import { EMPTY_DISPATCH, readDispatch, type DispatchForm } from "@/lib/inventory/dispatch";
import { fmtQty, qtyProblem, roundQty } from "@/lib/inventory/catalog";
import { dateLabel } from "@/lib/purchase/rfq";
import { receivedByItem } from "@/lib/purchase/receipts";
import type { PoView, ProductOption } from "@/lib/services/purchase";
import { LinkToInventory, type CategoryOption } from "./LinkToInventory";
import { useRejectReasons } from "@/lib/client/use-reject-reasons";

/** For "Add to Inventory" on lines typed by hand */
export interface LinkLists {
  categories: CategoryOption[];
  products: ProductOption[];
}

type Row = { good: string; rejected: string; reason: string; other: string };
const blank: Row = { good: "", rejected: "", reason: "", other: "" };
const val = (s: string) => (s.trim() === "" ? 0 : Number(s));

/** Problem with a typed qty ("" is fine = 0). */
const badQty = (s: string) => (s.trim() === "" ? null : Number(s) === 0 ? null : qtyProblem(Number(s)));

/**
 * "Receive goods" on a PO: one delivery. Per item, the good qty (into stock) and the rejected qty with its reason
 * (recorded, not added to stock), up to what is pending. "Receive all pending" fills every line.
 */
export function ReceiveGoods({ po, stockIds, lists, onClose }: { po: PoView; stockIds: string[]; lists?: LinkLists; onClose: () => void }) {
  const reasons = useRejectReasons();
  const router = useRouter();
  const [pending, start] = useTransition();
  const got = useMemo(() => receivedByItem(po), [po]);
  const open = po.items.filter((i) => got.get(i.id)!.pending > 0);
  const [date, setDate] = useState(todayIST());
  const [challanNo, setChallan] = useState("");
  const [remarks, setRemarks] = useState("");
  const [dispatch, setDispatch] = useState<DispatchForm>({ ...EMPTY_DISPATCH, sentTo: po.vendor?.name ?? "" });
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(open.map((i) => [i.id, blank])));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (id: string, k: keyof Row, v: string) => setRows((r) => ({ ...r, [id]: { ...r[id]!, [k]: v } }));
  const stock = new Set(stockIds);

  const problems = open.map((i) => {
    const r = rows[i.id]!;
    const left = got.get(i.id)!.pending;
    if (badQty(r.good) || badQty(r.rejected)) return badQty(r.good) || badQty(r.rejected);
    if (roundQty(val(r.good) + val(r.rejected)) > left) return `Only ${fmtQty(left)} ${i.uom} is pending`;
    if (val(r.rejected) > 0 && !(r.reason === "Other" ? r.other.trim().length >= 3 : r.reason)) return "Choose why it was rejected";
    return null;
  });
  const any = open.some((i) => val(rows[i.id]!.good) > 0 || val(rows[i.id]!.rejected) > 0);
  const trip = readDispatch(dispatch);
  const tripBad = Object.keys(trip.errors).length > 0;

  /** Every line: good = pending (less any rejected qty already typed). */
  const fillAll = () =>
    setRows(
      Object.fromEntries(
        open.map((i) => {
          const r = rows[i.id]!;
          const left = got.get(i.id)!.pending;
          const rej = val(r.rejected);
          const keep = rej > 0 && rej <= left;
          return [i.id, { ...r, good: String(keep ? roundQty(left - rej) : left), rejected: keep ? r.rejected : "" }];
        }),
      ),
    );

  const save = () => {
    setTried(true);
    setError(null);
    if (!any) return setError("Enter the good or rejected qty of at least one item");
    if (problems.some(Boolean) || tripBad) return setError("Check the boxes marked in red");
    start(async () => {
      try {
        const lines = open
          .map((i) => {
            const r = rows[i.id]!;
            return { itemId: i.id, good: val(r.good), rejected: val(r.rejected), reason: val(r.rejected) > 0 ? (r.reason === "Other" ? r.other.trim() : r.reason) : null };
          })
          .filter((l) => l.good > 0 || l.rejected > 0);
        const res = await api<{ no: number; state: string }>(`/api/v1/purchase-orders/${po.id}/receipts`, { body: { date, challanNo, remarks, dispatch: trip.value, lines } });
        toast(`Receipt ${res.no} saved · ${res.state === "received" ? "PO fully received" : "PO partly received"}`);
        onClose();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <div className="space-y-4 px-6 py-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={field.label}>Date received <span className="text-red-600">*</span></span>
          <input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>Challan / Bill no. <span className="font-normal text-ink-faint">(optional)</span></span>
          <input value={challanNo} onChange={(e) => setChallan(e.target.value)} maxLength={60} className={field.input} placeholder="e.g. CH-1123" />
        </label>
        <label className="block">
          <span className={field.label}>Remarks <span className="font-normal text-ink-faint">(optional)</span></span>
          <input value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={300} className={field.input} />
        </label>
      </div>

      <DispatchFields value={dispatch} onChange={setDispatch} showErrors={tried} inward />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">What came</h3>
        <button type="button" onClick={fillAll} className={btn.secondary}>
          <CheckCheck className="size-4" /> Receive all pending
        </button>
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {open.map((i, n) => {
          const g = got.get(i.id)!;
          const r = rows[i.id]!;
          const p = tried ? problems[n] : badQty(r.good) || badQty(r.rejected);
          return (
            <li key={i.id} className="space-y-2.5 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="min-w-0">
                  <span className="font-semibold text-ink">{i.name}</span>
                  {!stock.has(i.id) &&
                    (i.productId ? (
                      <span className="block text-xs text-accent">Its category keeps no stock: recorded on the PO only</span>
                    ) : (
                      <>
                        <span className="block text-xs text-accent">Not in Inventory: recorded on the PO only</span>
                        {lists && <LinkToInventory poId={po.id} item={i} categories={lists.categories} products={lists.products} />}
                      </>
                    ))}
                </div>
                <div className="text-xs text-ink-soft">
                  Ordered {fmtQty(i.quantity)} {i.uom} · Already got {fmtQty(roundQty(g.good + g.rejected))} · <span className="font-bold text-ink">Pending {fmtQty(g.pending)}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[8rem_8rem_minmax(0,1fr)]">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-ink-soft">Good qty ({i.uom})</span>
                  <input inputMode="decimal" value={r.good} onChange={(e) => set(i.id, "good", e.target.value)} aria-label={`Good qty of ${i.name}`} placeholder="0" className={`${field.input} ${p ? "border-red-500!" : ""}`} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-ink-soft">Rejected qty</span>
                  <input inputMode="decimal" value={r.rejected} onChange={(e) => set(i.id, "rejected", e.target.value)} aria-label={`Rejected qty of ${i.name}`} placeholder="0" className={field.input} />
                </label>
                {val(r.rejected) > 0 && (
                  <div className="col-span-2 grid gap-2 sm:col-span-1 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-ink-soft">Reason <span className="text-red-600">*</span></span>
                      <select value={r.reason} onChange={(e) => set(i.id, "reason", e.target.value)} aria-label={`Rejection reason of ${i.name}`} className={field.input}>
                        <option value="">Choose reason…</option>
                        {reasons.map((x) => (
                          <option key={x} value={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    {r.reason === "Other" && (
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-ink-soft">Write the reason</span>
                        <input value={r.other} onChange={(e) => set(i.id, "other", e.target.value)} maxLength={120} className={field.input} />
                      </label>
                    )}
                  </div>
                )}
              </div>
              {p && <div className="text-xs font-semibold text-red-600">{p}</div>}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-faint">Good qty is added to stock (IN). Rejected qty is recorded as “Defect from the Supplier” and doesn’t change stock.</p>
      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-600">{error}</div>}
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" onClick={onClose} className={btn.secondary}>Cancel</button>
        <button type="button" onClick={save} disabled={pending} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck className="size-4" />} Save receipt
        </button>
      </div>
    </div>
  );
}

/** The Receive button (opens the form), for a PO that still has something pending. */
export function ReceiveButton({ po, stockIds, lists }: { po: PoView; stockIds: string[]; lists?: LinkLists }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
        <PackageCheck className="size-4" /> Receive goods
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Receive goods · ${po.poNo}`} subtitle={po.vendor?.name ?? "No vendor yet"} size="xl">
        {open && <ReceiveGoods po={po} stockIds={stockIds} lists={lists} onClose={() => setOpen(false)} />}
      </Modal>
    </>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });

/** Every delivery on the PO, newest first, each with Cancel (undoes its stock entries). */
export function ReceiptsList({ po, canCancel }: { po: PoView; canCancel: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  if (!po.receipts.length) return null;
  const cancel = async (r: PoView["receipts"][number]) => {
    const reason = await promptDialog({ title: `Cancel receipt ${r.no}?`, message: "Its good qty is taken back out of stock and becomes pending again. It stays in the list, marked cancelled.", label: "Reason", placeholder: "e.g. Entered twice, wrong qty", confirmLabel: "Cancel receipt", cancelLabel: "Keep it", tone: "danger" });
    if (reason === null) return;
    start(async () => {
      try {
        await api(`/api/v1/purchase-orders/${po.id}/receipts/${r.id}/cancel`, { body: { reason } });
        toast(`Receipt ${r.no} cancelled`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <Card>
      <div className="flex items-center gap-2 border-b border-line px-5 py-3.5 font-bold text-ink">
        <Truck className="size-4 -scale-x-100 text-brand" /> Receipts ({po.receipts.filter((r) => !r.cancelled).length})
      </div>
      <ul className="divide-y divide-line">
        {[...po.receipts].reverse().map((r) => (
          <li key={r.id} className={`px-5 py-3.5 text-sm ${r.cancelled ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-ink">Receipt {r.no}</span>
              <span className="text-ink-soft">{dateLabel(r.date)}</span>
              {r.challanNo && <Badge>Challan {r.challanNo}</Badge>}
              <Badge tone="blue">{r.dispatch.vehicleNo}</Badge>
              {r.cancelled && <Badge tone="red">Cancelled</Badge>}
              {canCancel && !r.cancelled && (
                <button type="button" disabled={busy} onClick={() => void cancel(r)} className={`${btn.ghost} ml-auto hover:text-red-600!`}>
                  <Ban className="size-3.5" /> Cancel
                </button>
              )}
            </div>
            <ul className="mt-1.5 space-y-0.5 text-xs text-ink-soft">
              {r.lines.map((l) => (
                <li key={l.itemId}>
                  <span className="font-semibold text-ink">{l.name}</span>: {l.good > 0 && `${fmtQty(l.good)} ${l.uom} good`}
                  {l.good > 0 && l.rejected > 0 && ", "}
                  {l.rejected > 0 && <span className="text-red-600">{fmtQty(l.rejected)} rejected ({l.reason})</span>}
                  {!l.stock && <span className="text-accent"> · not in stock list</span>}
                </li>
              ))}
            </ul>
            <div className="mt-1 text-xs text-ink-faint">
              By {r.by.name} on {when(r.at)}
              {r.dispatch.driverName ? ` · Driver ${r.dispatch.driverName}` : ""}
              {r.remarks ? ` · ${r.remarks}` : ""}
              {r.cancelled ? ` · Cancelled by ${r.cancelled.by}${r.cancelled.reason ? `: ${r.cancelled.reason}` : ""}` : ""}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
