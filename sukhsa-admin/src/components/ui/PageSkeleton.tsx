/**
 * Placeholders shown instantly while a page loads (via each route's loading.tsx). The sidebar and top bar stay;
 * only the page area shows the placeholder, shaped like the page that is coming so nothing jumps when it arrives.
 *   dashboard  heading, stat cards, a chart and a list (overviews)
 *   table      heading, filter bar and a table (employees, attendance, payroll, activity …)
 *   cards      heading, tabs and a grid of cards (orders, product models)
 *   form       heading and a form (new order)
 *   detail     back link, heading, stat cards and sections (one employee / one order)
 * header={false}: only the part below a header that stays on screen (the Orders tabs keep theirs in a layout).
 */
export type SkeletonVariant = "dashboard" | "table" | "cards" | "form" | "detail";

const bar = "animate-pulse rounded-lg bg-surface-2";
const card = "rounded-2xl border border-line bg-surface shadow-soft";

function Header({ actions = 1 }: { actions?: number }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-2.5">
        <div className={`${bar} h-8 w-56 max-w-full`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      {actions > 0 && (
        <div className="flex gap-2">
          {Array.from({ length: actions }, (_, i) => (
            <div key={i} className={`${bar} h-10 w-32 rounded-xl`} />
          ))}
        </div>
      )}
    </div>
  );
}

function Stats({ n = 4 }: { n?: number }) {
  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${n === 3 ? "lg:grid-cols-3" : "xl:grid-cols-4"}`}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={`${card} p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-3">
              <div className={`${bar} h-3 w-24`} />
              <div className={`${bar} h-7 w-20`} />
              <div className={`${bar} h-3 w-32`} />
            </div>
            <div className={`${bar} size-10 rounded-xl`} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Chips({ n = 4 }: { n?: number }) {
  return (
    <div className="flex flex-wrap gap-2">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={`${bar} h-8 rounded-full`} style={{ width: `${72 + ((i * 23) % 40)}px` }} />
      ))}
    </div>
  );
}

function Table({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className={`${card} overflow-hidden`}>
      <div className="flex gap-6 border-b border-line bg-surface-2/40 px-5 py-3.5">
        {Array.from({ length: cols }, (_, i) => (
          <div key={i} className={`${bar} h-3 flex-1`} style={{ maxWidth: i === 0 ? 160 : 110 }} />
        ))}
      </div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-6 px-5 py-4">
            {Array.from({ length: cols }, (_, c) => (
              <div key={c} className={`${bar} h-4 flex-1`} style={{ maxWidth: c === 0 ? 180 : 90 + (((r + c) * 17) % 50) }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Panel({ lines = 4, tall = false }: { lines?: number; tall?: boolean }) {
  return (
    <div className={card}>
      <div className="border-b border-line px-5 py-3.5">
        <div className={`${bar} h-4 w-40`} />
      </div>
      {tall ? (
        <div className="flex h-56 items-end gap-4 px-5 pb-5 pt-6">
          {[45, 70, 55, 85, 60, 95].map((h, i) => (
            <div key={i} className={`${bar} flex-1 rounded-t-lg rounded-b-none`} style={{ height: `${h}%` }} />
          ))}
        </div>
      ) : (
        <div className="space-y-4 px-5 py-5">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-4">
              <div className={`${bar} h-4`} style={{ width: `${40 + ((i * 13) % 30)}%` }} />
              <div className={`${bar} h-4 w-16`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CardGrid({ n = 6 }: { n?: number }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={card}>
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="space-y-2">
              <div className={`${bar} h-5 w-32`} />
              <div className={`${bar} h-3 w-44`} />
            </div>
            <div className={`${bar} h-6 w-20 rounded-full`} />
          </div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-3 px-5 py-4">
            {Array.from({ length: 6 }, (_, j) => (
              <div key={j} className="space-y-1.5">
                <div className={`${bar} h-3 w-14`} />
                <div className={`${bar} h-4 w-24`} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Form() {
  return (
    <div className={`${card} space-y-5 p-5 sm:p-6`}>
      <div className="grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="space-y-2">
            <div className={`${bar} h-3.5 w-28`} />
            <div className={`${bar} h-11 w-full rounded-xl`} />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <div className={`${bar} h-3.5 w-36`} />
        <div className={`${bar} h-24 w-full rounded-xl`} />
      </div>
      <div className="flex justify-end gap-2">
        <div className={`${bar} h-10 w-24 rounded-xl`} />
        <div className={`${bar} h-10 w-36 rounded-xl`} />
      </div>
    </div>
  );
}

export function PageSkeleton({ variant = "table", header = true }: { variant?: SkeletonVariant; header?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Loading" role="status" className="space-y-6">
      <span className="sr-only">Loading…</span>
      {variant === "dashboard" && (
        <>
          <Header actions={0} />
          <div className={`${bar} h-14 w-full rounded-2xl`} />
          <Stats />
          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <Panel tall />
            <Panel lines={5} />
          </div>
        </>
      )}
      {variant === "table" && (
        <>
          {header && <Header />}
          <Chips />
          <Table />
        </>
      )}
      {variant === "cards" && (
        <>
          {header && <Header actions={2} />}
          <Chips n={3} />
          <CardGrid />
        </>
      )}
      {variant === "form" && (
        <>
          <Header actions={0} />
          <Form />
        </>
      )}
      {variant === "detail" && (
        <>
          <div className={`${bar} h-4 w-28`} />
          <Header actions={2} />
          <Stats />
          <Panel lines={4} />
          <Table rows={6} cols={6} />
        </>
      )}
    </div>
  );
}
