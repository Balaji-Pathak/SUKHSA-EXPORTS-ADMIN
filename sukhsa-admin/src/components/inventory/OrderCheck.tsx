"use client";

import { useState } from "react";
import { field } from "@/components/ui/ui";
import { fmtQty, qtyProblem } from "@/lib/inventory/catalog";
import { planSupply } from "@/lib/inventory/planning";

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "Can we supply 30?": the shortage, when the missing stock could arrive, and the earliest date we can promise. */
export function OrderCheck({ stockQty, leadTimeDays, uom, today }: { stockQty: number; leadTimeDays: number | null; uom: string | null; today: string }) {
  const unit = uom ? ` ${uom}` : "";
  const [qty, setQty] = useState("");
  const n = Number(qty);
  const bad = qty !== "" ? qtyProblem(n) : null;
  const plan = qty !== "" && !bad ? planSupply({ required: n, stock: stockQty, leadTimeDays, today }) : null;
  const unknown = plan?.status === "unknown";
  const rows: [string, string][] = plan
    ? [
        ["Available now", `${fmtQty(plan.available)}${unit}`],
        ["Shortage", plan.shortage ? `${fmtQty(plan.shortage)}${unit}` : "None"],
        ["Missing stock arrives", plan.arrival ? day(plan.arrival) : unknown ? "Set a lead time first" : "Not needed"],
        ["Earliest dispatch", plan.earliestDispatch ? (plan.status === "ready" ? "Today" : day(plan.earliestDispatch)) : "Can't be promised yet"],
      ]
    : [];
  return (
    <div className="space-y-4 p-5">
      <label className="block max-w-xs">
        <span className={field.label}>Customer wants{uom ? ` (${uom})` : ""}</span>
        <input type="number" min={0} step="any" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 30" className={field.input} />
        {bad && <span className="mt-1.5 block text-sm font-semibold text-red-600">{bad}</span>}
      </label>
      {plan && (
        <dl className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4" aria-live="polite">
          {rows.map(([k, v], i) => (
            <div key={k} className="bg-surface px-4 py-3">
              <dt className="text-xs text-ink-faint">{k}</dt>
              <dd className={`mt-0.5 text-sm font-bold ${i === 1 && plan.shortage ? "text-red-600" : i === 3 && plan.earliestDispatch ? "text-brand" : "text-ink"}`}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-ink-faint">
        {leadTimeDays === null ? "No lead time is set for this product." : `Counts ${leadTimeDays} day${leadTimeDays === 1 ? "" : "s"} of lead time if the missing stock is ordered today.`} Stock needed for other open orders isn&apos;t taken off.
      </p>
    </div>
  );
}
