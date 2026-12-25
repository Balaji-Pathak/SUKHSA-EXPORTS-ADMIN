import { Badge } from "@/components/ui/ui";
import { BALANCE_TYPES, LEAVE_STATUS, LEAVE_TYPES, daysText, rangeText, type LeaveBalance, type LeaveStatus, type LeaveType } from "@/lib/leave";

type Row = { id: string; type: LeaveType; from: string; to: string; totalDays: number; unpaidDays: number; status: LeaveStatus };

/** An employee's leave this year: PL / SL left (with bars) and their latest leaves. */
export function LeaveBox({ balance, leaves }: { balance: LeaveBalance; leaves: Row[] }) {
  return (
    <div className="space-y-4 p-5">
      <div className="space-y-3">
        {BALANCE_TYPES.map((t) => {
          const b = balance[t];
          const usedPct = b.allowed ? Math.min(100, (b.used / b.allowed) * 100) : 0;
          const pendPct = b.allowed ? Math.min(100 - usedPct, (b.pending / b.allowed) * 100) : 0;
          return (
            <div key={t}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span className="font-semibold text-ink">{LEAVE_TYPES[t].label}</span>
                <span className={`tabular-nums ${b.left <= 0 ? "font-bold text-red-600" : "text-ink-soft"}`}>
                  <b className={b.left <= 0 ? "" : "text-ink"}>{b.left}</b> of {b.allowed} left
                </span>
              </div>
              <div className="flex h-2 overflow-hidden rounded-full bg-surface-2" title={`${b.used} used${b.pending ? `, ${b.pending} pending` : ""}`}>
                <span className="h-full bg-brand" style={{ width: `${usedPct}%` }} />
                <span className="h-full bg-accent/60" style={{ width: `${pendPct}%` }} />
              </div>
              <div className="mt-0.5 text-[11px] text-ink-faint">{b.used} used{b.pending ? ` · ${b.pending} pending` : ""}</div>
            </div>
          );
        })}
        <div className="text-xs text-ink-soft">Unpaid leave this year: <b className="text-ink">{daysText(balance.unpaid)}</b></div>
      </div>
      {leaves.length > 0 ? (
        <ul className="divide-y divide-line border-t border-line pt-1">
          {leaves.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <Badge tone={LEAVE_TYPES[l.type].tone}>{LEAVE_TYPES[l.type].short}</Badge> <span className="text-ink">{rangeText(l.from, l.to)}</span>
                <span className="text-xs text-ink-faint"> · {daysText(l.totalDays)}{l.type !== "UL" && l.unpaidDays ? `, ${daysText(l.unpaidDays)} unpaid` : ""}</span>
              </span>
              <Badge tone={LEAVE_STATUS[l.status].tone}>{LEAVE_STATUS[l.status].label}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-line pt-3 text-xs text-ink-faint">No leave this year.</p>
      )}
    </div>
  );
}
