import { Badge } from "@/components/ui/ui";
import { STOCK_STATUS_LABEL, fmtQty, movementLabel, stockStatus, type StockDirection, type MovementKind, type StockLevels, type StockStatus } from "@/lib/inventory/catalog";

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
