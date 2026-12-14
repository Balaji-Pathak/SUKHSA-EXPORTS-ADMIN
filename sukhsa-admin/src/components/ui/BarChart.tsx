import Link from "next/link";
import type { ReactNode } from "react";

/** One kind of bar (e.g. IN), its color class and how its value is written above the bar. */
export interface BarSeries {
  key: string;
  label: string;
  /** Tailwind background class, e.g. "bg-brand" */
  color: string;
}
export interface BarGroup {
  /** Under the bars, e.g. "Nov" */
  label: string;
  /** A second line under the label (optional) */
  sub?: ReactNode;
  values: Record<string, number>;
  /** Colors for this group only (by series key), e.g. a paler bar for a month still in progress */
  colors?: Record<string, string>;
  /** Hover text for the whole group */
  title?: string;
  href?: string;
}

/**
 * A simple bar chart in plain HTML (no chart library): one group per month, one bar per series, the value written
 * above each bar. Bars share one scale, so groups can be compared at a glance.
 */
export function BarChart({ series, groups, format, height = 150, label }: { series: BarSeries[]; groups: BarGroup[]; format: (v: number) => string; height?: number; label: string }) {
  const max = Math.max(1, ...groups.flatMap((g) => series.map((s) => g.values[s.key] ?? 0)));
  return (
    <div>
      {series.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className={`size-2.5 rounded-sm ${s.color}`} /> {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2 sm:gap-3" style={{ height }} role="img" aria-label={label}>
        {groups.map((g) => {
          const bars = (
            <div className="flex h-full w-full items-end justify-center gap-0.5 sm:gap-1">
              {series.map((s) => {
                const v = g.values[s.key] ?? 0;
                return (
                  <div key={s.key} className="flex h-full min-w-0 max-w-12 flex-1 flex-col items-center justify-end" title={`${s.label}: ${format(v)}`}>
                    <span className={`mb-0.5 truncate text-[10px] font-semibold tabular-nums ${v ? "text-ink-soft" : "text-ink-faint"}`}>{v ? format(v) : "0"}</span>
                    <span className={`w-full rounded-t-[4px] ${g.colors?.[s.key] ?? s.color} ${v ? "" : "opacity-30"}`} style={{ height: `${Math.max(v ? 3 : 1.5, (v / max) * 82)}%` }} />
                  </div>
                );
              })}
            </div>
          );
          return g.href ? (
            <Link key={g.label} href={g.href} title={g.title} className="flex h-full min-w-0 flex-1 rounded-md transition hover:bg-surface-2/60">
              {bars}
            </Link>
          ) : (
            <div key={g.label} title={g.title} className="flex h-full min-w-0 flex-1">
              {bars}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-2 border-t border-line pt-1.5 sm:gap-3">
        {groups.map((g) => (
          <div key={g.label} className="min-w-0 flex-1 text-center">
            <div className="truncate text-[11px] font-semibold text-ink-soft">{g.label}</div>
            {g.sub !== undefined && <div className="truncate text-[10px] text-ink-faint">{g.sub}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 1234 → "1.2K", 250000 → "2.5L" (Indian lakhs), small numbers as they are. */
export const compactNumber = (v: number) => {
  const a = Math.abs(v);
  if (a >= 100000) return `${+(v / 100000).toFixed(a >= 1000000 ? 1 : 2)}L`;
  if (a >= 1000) return `${+(v / 1000).toFixed(1)}K`;
  return String(+v.toFixed(2));
};

/** A smooth curve through the points (Catmull-Rom turned into cubic Béziers), as an SVG path. */
function smoothPath(pts: { x: number; y: number }[]) {
  if (pts.length < 2) return pts.length ? `M${pts[0]!.x},${pts[0]!.y}` : "";
  let d = `M${pts[0]!.x},${pts[0]!.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const t = 0.18; // how round the curve is
    d += ` C${p1.x + (p2.x - p0.x) * t},${p1.y + (p2.y - p0.y) * t} ${p2.x - (p3.x - p1.x) * t},${p2.y - (p3.y - p1.y) * t} ${p2.x},${p2.y}`;
  }
  return d;
}

/**
 * A smooth month-by-month trend chart (HTML + SVG, no chart library): a curved line that fades in, a soft
 * gradient under it, faint guide lines with their values. Hover a point for its value and a guide line; click it to
 * open its link. The last point can be marked "still running" (hollow, dashed).
 */
export function LineChart({ points, format, height = 140, label, lastOpen = false }: { points: { label: string; value: number; href?: string; title?: string }[]; format: (v: number) => string; height?: number; label: string; lastOpen?: boolean }) {
  const max = Math.max(1, ...points.map((p) => p.value)) * 1.1;
  const n = points.length;
  // x in % of the width (centre of each month's column), y in % of the height (top = high)
  const xy = points.map((p, i) => ({ ...p, x: ((i + 0.5) / n) * 100, y: 96 - (p.value / max) * 88 }));
  const solid = lastOpen && n > 1 ? xy.slice(0, -1) : xy;
  const id = `lc-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <div className="relative" style={{ height }} role="img" aria-label={label}>
        {/* guide lines with their values */}
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <div key={f} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${96 - (f * max * 88) / max / 1.1}%` }}>
            <span className="absolute -top-2 right-0 bg-surface pl-1 text-[10px] tabular-nums text-ink-faint">{format(Math.round((f * max) / 1.1))}</span>
          </div>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible text-brand" aria-hidden>
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.35" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
            <style>{`@keyframes ${id}-fade{from{opacity:0}to{opacity:1}}`}</style>
          </defs>
          <path d={`${smoothPath(xy)} L${xy[n - 1]?.x ?? 100},100 L${xy[0]?.x ?? 0},100 Z`} fill={`url(#${id}-fill)`} style={{ animation: `${id}-fade 1s ease-out` }} />
          <path d={smoothPath(solid)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ animation: `${id}-fade 0.9s ease-out both`, filter: "drop-shadow(0 4px 6px rgb(0 0 0 / 0.18))" }} />
          {lastOpen && n > 1 && <path d={smoothPath(xy.slice(-2))} fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="4 5" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="opacity-60" />}
        </svg>
        {xy.map((p, i) => {
          const open = lastOpen && i === n - 1;
          const text = p.title ?? `${p.label}: ${format(p.value)}`;
          const inner = (
            <>
              {/* guide line down to the axis, shown on hover */}
              <span className="pointer-events-none absolute left-1/2 top-1/2 w-px -translate-x-1/2 bg-brand/40 opacity-0 transition group-hover:opacity-100" style={{ height: `${((100 - p.y) / 100) * height}px` }} />
              <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-bg opacity-0 shadow-lg transition group-hover:-translate-y-0.5 group-hover:opacity-100 group-focus-visible:opacity-100">
                {text}
              </span>
              <span className={`relative block size-3.5 rounded-full border-[3px] border-brand shadow-[0_0_0_4px_rgb(0_0_0/0.06)] transition group-hover:scale-125 ${open ? "bg-surface" : "bg-surface"}`} />
            </>
          );
          const cls = "group absolute -translate-x-1/2 -translate-y-1/2 rounded-full p-1.5 outline-none";
          const style = { left: `${p.x}%`, top: `${p.y}%` };
          return p.href ? (
            <Link key={p.label} href={p.href} className={cls} style={style} aria-label={text}>
              {inner}
            </Link>
          ) : (
            <span key={p.label} className={cls} style={style}>{inner}</span>
          );
        })}
      </div>
      <div className="mt-2 flex border-t border-line pt-1.5">
        {points.map((p) => (
          <div key={p.label} className="min-w-0 flex-1 truncate text-center text-[11px] font-semibold text-ink-soft">{p.label}</div>
        ))}
      </div>
    </div>
  );
}
