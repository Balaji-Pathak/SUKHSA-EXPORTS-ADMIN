"use client";

import { field } from "@/components/ui/ui";
import { ddmmyyyy } from "@/lib/orders/fields";

type Dated = { expectedDelivery: string; delivered?: boolean };

/**
 * The date every product shares, or null when the products have different dates.
 * Delivered products are left out (they keep their own saved date). No open products: null.
 */
export function sharedDate(items: Dated[]): string | null {
  const open = items.filter((p) => !p.delivered);
  if (!open.length) return null;
  const d = open[0]!.expectedDelivery;
  return open.every((p) => p.expectedDelivery === d) ? d : null;
}

/** Every product that isn't delivered gets this date. */
export const withDate = <T extends Dated>(items: T[], date: string): T[] => items.map((p) => (p.delivered ? p : { ...p, expectedDelivery: date }));

/** Check the shared date the same way each product's date is checked (a saved past date may stay). */
export function checkSharedDate(date: string, today: string, saved: string): string | undefined {
  if (!date) return "Choose the expected delivery date";
  if (date < today && date !== saved) return "Can't be in the past";
  return undefined;
}

/** A product's own date error from the server, shown on the shared date while "Same date for all" is on. */
export const itemDateError = (errors: Record<string, string>) => Object.entries(errors).find(([k, v]) => v && /^items\.\d+\.expectedDelivery$/.test(k))?.[1];

/**
 * One expected delivery date for the whole order, with "Same date for all products".
 * Ticked: the date is picked once here. Unticked: each product has its own date field.
 */
export function CommonDelivery({ same, date, min, error, onSame, onDate }: { same: boolean; date: string; min: string; error?: string; onSame: (on: boolean) => void; onDate: (d: string) => void }) {
  return (
    <div className="grid gap-4 border-t border-line pt-4 sm:col-span-2 sm:grid-cols-2">
      <div>
        <span className={field.label}>
          Expected delivery date {same && <span className="text-red-600">*</span>}
        </span>
        {same ? (
          <>
            <input type="date" min={min} value={date} onChange={(e) => onDate(e.target.value)} className={`${field.input} ${error ? "border-red-400" : ""}`} aria-invalid={!!error} aria-label="Expected delivery date for all products" />
            {date && !error && <span className={field.hint}>{ddmmyyyy(date)}, for all products</span>}
            {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
          </>
        ) : (
          <p className="mt-1 rounded-xl border border-dashed border-line px-3 py-2 text-sm text-ink-soft">Each product has its own date below</p>
        )}
      </div>
      {/* a div, not a label: forms make every label "display: block", which would undo the flex row */}
      <div className="flex items-start gap-3 self-center sm:pt-5">
        <input id="same-date-all" type="checkbox" checked={same} onChange={(e) => onSame(e.target.checked)} className="m-0 mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--brand)]" />
        <label htmlFor="same-date-all" className="cursor-pointer">
          <span className="block text-sm font-semibold leading-5 text-ink">Same date for all products</span>
          <span className="block text-xs text-ink-faint">Untick to give a product its own date</span>
        </label>
      </div>
    </div>
  );
}

/** Shown on a product card in place of its date field while "Same date for all" is on. */
export function SharedDateNote({ date }: { date: string }) {
  return (
    <div>
      <span className={field.label}>Expected delivery date</span>
      <p className="mt-1 rounded-xl border border-dashed border-line px-3 py-2 text-sm text-ink-soft">{date ? `${ddmmyyyy(date)} · same for all` : "Set above, for all products"}</p>
    </div>
  );
}
