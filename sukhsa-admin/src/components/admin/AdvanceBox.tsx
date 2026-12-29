"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtRupees, monthLabel } from "@/lib/dates";
import { Badge, btn } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";

export interface AdvanceView {
  month: string;
  givenThisMonth: number;
  monthlyCutThisMonth: number | null;
  dueAtStart: number;
  dueBefore: number;
  planCut: number;
  cut: number;
  auto: number;
  override: number | null;
  frozen: boolean;
  dueAfter: number;
  totalGiven: number;
  totalCut: number;
  dueNow: number;
  history: { month: string; label: string; given: number; cut: number; changed: boolean; dueAfter: number }[];
}
interface Res {
  advance: AdvanceView;
  canGive: boolean;
  canChangeCut: boolean;
  pl: { enabled: boolean; dates: string[]; dayRate: number };
  /** Fill attendance shows the Overtime (OT) hours field (Settings page) */
  overtime?: boolean;
  /** Permanent staff: Fill attendance shows the PF days */
  permanent?: boolean;
}

const num = "w-24 rounded-lg border border-line bg-surface px-2 py-1 text-sm tabular-nums text-ink outline-none focus:border-brand";
const whole = (s: string) => (s.trim() === "" ? 0 : Number(s));
const ok = (n: number) => Number.isInteger(n) && n >= 0 && n <= 1000000;

/**
 * An employee's advance for one month: what is due, this month's cut, and buttons to give an advance
 * (amount + cut per month) or, for Admin / Super Admin, to change this month's cut.
 * compact: one block for the Build attendance pop-up; otherwise a card with the month-by-month history.
 */
export function AdvanceBox({ employeeId, month, compact = false, locked = false, onCut, onLoad }: { employeeId: string; month: string; compact?: boolean; locked?: boolean; onCut?: (cut: number) => void; onLoad?: (r: Res) => void }) {
  const router = useRouter();
  const [data, setData] = useState<Res | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "give" | "cut">("view");
  const [amount, setAmount] = useState("");
  const [perMonth, setPerMonth] = useState("");
  const [cut, setCut] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<Res>(`/api/v1/employees/${encodeURIComponent(employeeId)}/advance?month=${month}`);
      setData(r);
      setError(null);
      onCut?.(r.advance.cut);
      onLoad?.(r);
    } catch (e) {
      setError((e as Error).message);
    }
    // onCut / onLoad are callbacks from the parent; reload only when the employee or month changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, month]);

  useEffect(() => {
    setMode("view");
    load();
  }, [load]);

  if (error) return <p className="text-xs font-medium text-red-600">Advance: {error}</p>;
  if (!data) return <p className="text-xs text-ink-faint">Loading advance…</p>;
  const a = data.advance;
  const canGive = data.canGive && !locked && !a.frozen;
  const canCut = data.canChangeCut && !locked && !a.frozen && a.dueBefore > 0;

  const openGive = () => {
    setAmount(a.givenThisMonth ? String(a.givenThisMonth) : "");
    setPerMonth(String(a.monthlyCutThisMonth ?? (a.planCut || "")));
    setMode("give");
  };
  const openCut = () => {
    setCut(String(a.cut));
    setMode("cut");
  };

  const save = async (body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try {
      await api(`/api/v1/employees/${encodeURIComponent(employeeId)}/advance`, { method: "PUT", body: { month, ...body } });
      toast(msg);
      setMode("view");
      await load();
      router.refresh();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  // Give advance: preview of what will be due and how long it takes
  const amt = whole(amount);
  const per = whole(perMonth);
  const giveOk = ok(amt) && amt > 0 && ok(per) && per >= 1;
  const dueWith = a.dueAtStart + (giveOk ? amt : 0);
  const months = giveOk ? Math.ceil(dueWith / per) : 0;
  const cutNum = whole(cut);
  const cutOk = ok(cutNum) && cutNum <= a.dueBefore;

  const summary = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-soft">
      <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
        <HandCoins className="size-4 text-accent" /> Advance
      </span>
      {a.dueBefore > 0 || a.cut > 0 ? (
        <>
          <span>
            Due: <b className="tabular-nums text-ink">{fmtRupees(a.dueBefore)}</b>
            {a.givenThisMonth > 0 && <span className="text-xs text-ink-faint"> (incl. {fmtRupees(a.givenThisMonth)} given in {monthLabel(month).split(" ")[0]})</span>}
          </span>
          <span>
            Cut this month: <b className="tabular-nums text-red-600">−{fmtRupees(a.cut)}</b>
            {a.override !== null && !a.frozen && <span className="ml-1"><Badge tone="amber">changed</Badge></span>}
            {a.frozen && <span className="ml-1"><Badge tone="gray">locked</Badge></span>}
            {a.planCut > 0 && a.override === null && <span className="text-xs text-ink-faint"> ({fmtRupees(a.planCut)} a month)</span>}
          </span>
          <span>
            Left after: <b className="tabular-nums text-brand">{fmtRupees(a.dueAfter)}</b>
          </span>
        </>
      ) : (
        <span className="text-ink-faint">Nothing due</span>
      )}
      {mode === "view" && (
        <span className="flex gap-1">
          {canGive && (
            <button type="button" onClick={openGive} className={btn.ghost}>
              {a.givenThisMonth ? <Pencil className="size-3.5" /> : <Plus className="size-3.5" />} {a.givenThisMonth ? "Edit advance given" : "Give advance"}
            </button>
          )}
          {canCut && (
            <button type="button" onClick={openCut} className={btn.ghost}>
              <Pencil className="size-3.5" /> Change this month&apos;s cut
            </button>
          )}
        </span>
      )}
    </div>
  );

  const giveForm = mode === "give" && (
    <div className="mt-2 rounded-xl border border-line bg-surface-2/50 p-3">
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>
          <span className="mb-1 block text-xs font-medium text-ink-soft">Advance given in {monthLabel(month)} (₹)</span>
          <input type="number" inputMode="numeric" min={0} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} className={num} placeholder="5000" autoFocus aria-label="Advance given" />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-ink-soft">Cut per month (₹)</span>
          <input type="number" inputMode="numeric" min={1} step={1} value={perMonth} onChange={(e) => setPerMonth(e.target.value)} className={num} placeholder="1000" aria-label="Cut per month" />
        </label>
        <div className="flex gap-2">
          <button type="button" disabled={!giveOk || busy} onClick={() => save({ amount: amt, monthlyCut: per }, `Advance saved: ${fmtRupees(amt)}, ${fmtRupees(per)} a month`)} className={`${btn.primary} !py-1.5`}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" onClick={() => setMode("view")} className={`${btn.secondary} !py-1.5`}>Cancel</button>
          {a.givenThisMonth > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await confirmDialog({ title: "Remove this advance?", message: `${fmtRupees(a.givenThisMonth)} given in ${monthLabel(month)} will be removed, and the cuts worked out again.`, tone: "danger", confirmLabel: "Remove" }))
                  save({ amount: 0 }, "Advance removed");
              }}
              className={`${btn.danger} !py-1.5`}
            >
              <Trash2 className="size-4" />
            </button>
          )}
        </div>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        {a.givenThisMonth > 0 ? "Type the total given this month. " : ""}
        {giveOk
          ? `Due will be ${fmtRupees(dueWith)}: about ${months} month${months === 1 ? "" : "s"} at ${fmtRupees(per)} a month, starting ${monthLabel(month)}.`
          : "Enter the amount and how much to cut from each salary."}
      </p>
    </div>
  );

  const cutForm = mode === "cut" && (
    <div className="mt-2 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface-2/50 p-3 text-sm">
      <label>
        <span className="mb-1 block text-xs font-medium text-ink-soft">Cut in {monthLabel(month)} (₹), 0 = skip</span>
        <input type="number" inputMode="numeric" min={0} step={1} value={cut} onChange={(e) => setCut(e.target.value)} className={num} autoFocus aria-label="This month's cut" />
      </label>
      <div className="flex gap-2">
        <button type="button" disabled={!cutOk || busy} onClick={() => save({ cut: cutNum }, `Cut for ${monthLabel(month)}: ${fmtRupees(cutNum)}`)} className={`${btn.primary} !py-1.5`}>
          {busy ? "Saving…" : "Save"}
        </button>
        {a.override !== null && (
          <button type="button" disabled={busy} onClick={() => save({ cut: null }, "Back to the usual cut")} className={`${btn.secondary} !py-1.5`}>
            Use usual {fmtRupees(a.auto)}
          </button>
        )}
        <button type="button" onClick={() => setMode("view")} className={`${btn.secondary} !py-1.5`}>Cancel</button>
      </div>
      <p className="w-full text-xs text-ink-faint">{cutOk ? `Left after: ${fmtRupees(a.dueBefore - cutNum)}. Later months go on with ${fmtRupees(a.planCut)} a month.` : `Whole rupees, at most ${fmtRupees(a.dueBefore)} (what is due).`}</p>
    </div>
  );

  if (compact)
    return (
      <div className="rounded-xl border border-line px-3 py-2">
        {summary}
        {giveForm}
        {cutForm}
      </div>
    );

  return (
    <div>
      {summary}
      {giveForm}
      {cutForm}
      {a.history.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              <th className="py-2 pr-2">Month</th>
              <th className="py-2 pr-2 text-right">Given</th>
              <th className="py-2 pr-2 text-right">Cut</th>
              <th className="py-2 text-right">Due after</th>
            </tr>
          </thead>
          <tbody>
            {a.history.map((h) => (
              <tr key={h.month} className="border-b border-line/70">
                <td className="py-2 pr-2 text-ink">
                  {h.label}
                  {h.changed && <span className="ml-1"><Badge tone="amber">changed</Badge></span>}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums">{h.given ? fmtRupees(h.given) : "—"}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{h.cut ? <span className="text-red-600">−{fmtRupees(h.cut)}</span> : "₹0"}</td>
                <td className="py-2 text-right font-semibold tabular-nums text-ink">{fmtRupees(h.dueAfter)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-2 pr-2 text-ink">Total</td>
              <td className="py-2 pr-2 text-right tabular-nums">{fmtRupees(a.totalGiven)}</td>
              <td className="py-2 pr-2 text-right tabular-nums text-red-600">−{fmtRupees(a.totalCut)}</td>
              <td className="py-2 text-right tabular-nums text-brand">{fmtRupees(a.dueAfter)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}
