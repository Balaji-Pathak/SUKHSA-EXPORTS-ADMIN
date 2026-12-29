import { Badge } from "@/components/ui/ui";
import { STOCK_STATUS_LABEL, fmtQty, movementLabel, stockStatus, type StockDirection, type MovementKind, type StockLevels, type StockStatus } from "@/lib/inventory/catalog";
import { idProofText, type Dispatch } from "@/lib/inventory/dispatch";

/** Small stock pieces used on every inventory screen, so they always look and read the same. */

const STATUS_TONE: Record<StockStatus, "red" | "amber" | "green" | "gray" | "blue"> = { critical: "red", out: "gray", low: "amber", over: "blue", ok: "green", unset: "gray" };

export function StockStatusBadge({ p }: { p: { stockQty: number } & Pick<StockLevels, "minStock" | "maxStock" | "criticalStock"> }) {
  const s = stockStatus(p);
  return <Badge tone={STATUS_TONE[s]}>{STOCK_STATUS_LABEL[s]}</Badge>;
}

export function EntryBadge({ m }: { m: { kind: MovementKind; direction?: StockDirection | null; cancelled?: unknown } }) {
  if (m.cancelled) return <Badge>{movementLabel(m)} · cancelled</Badge>;
  return <Badge tone={m.kind === "in" ? "green" : m.kind === "out" ? "red" : "amber"}>{movementLabel(m)}</Badge>;
}

/** Vehicle and driver of an OUT (or IN) entry, with the optional details under them. */
export function DispatchNote({ d, orderNo, poRef, inward = false }: { d: Dispatch | null; orderNo?: string | null; poRef?: string | null; inward?: boolean }) {
  if (!d) return poRef ? <div className="mt-1 text-xs font-semibold text-ink-soft">{poRef}</div> : null;
  const lines = [orderNo && `Order ${orderNo}`, poRef, [d.driverName, d.driverMobile].filter(Boolean).join(" · "), d.sentTo && `${inward ? "From" : "To"} ${d.sentTo}`, idProofText(d)].filter((x): x is string => !!x);
  return (
    <div className="mt-1 max-w-60 text-xs text-ink-faint">
      <span className="font-semibold text-ink-soft">{d.vehicleNo}</span>
      {lines.map((l) => (
        <div key={l} className="truncate" title={l}>
          {l}
        </div>
      ))}
    </div>
  );
}

/** The change to the available stock: +10, −5, or "No change" (goods rejected on arrival, cancelled entries). */
export function StockChange({ m }: { m: { effect: number; cancelled?: unknown } }) {
  if (m.cancelled || m.effect === 0) return <span className="font-normal text-ink-faint">No change</span>;
  return (
    <span className={`font-semibold ${m.effect < 0 ? "text-red-600" : "text-brand"}`}>
      {m.effect > 0 ? "+" : "−"}
      {fmtQty(Math.abs(m.effect))}
    </span>
  );
}
