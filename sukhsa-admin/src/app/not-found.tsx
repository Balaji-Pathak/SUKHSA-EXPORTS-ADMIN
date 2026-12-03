import type { Metadata } from "next";
import { Check, MapPinOff, PackageSearch } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { MissingPath, NotFoundActions } from "@/components/errors/NotFoundActions";

export const metadata: Metadata = { title: `Page not found · ${COMPANY.name}` };

/** The shipment-tracking steps: every check passed except the last one. */
const STEPS: { label: string; note: string; ok: boolean }[] = [
  { label: "Request received", note: "Your browser asked for this page", ok: true },
  { label: "Route checked", note: "Every menu and link was searched", ok: true },
  { label: "Warehouse searched", note: "Not on any shelf", ok: true },
  { label: "Delivery", note: "Address not found", ok: false },
];

/**
 * 404, in the app's own theme (light and dark follow the design tokens): "4 [spinning cube] 4" and a shipment-tracking
 * card for the page that went missing. Shown for unknown addresses, and wherever a page calls notFound().
 */
export default function NotFound() {
  return (
    <main className="bg-mesh relative isolate flex min-h-[85dvh] items-center justify-center overflow-hidden px-4 py-12">
      <div className="bg-grid pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />

      <div className="w-full max-w-xl text-center">
        {/* 4 [cube] 4 */}
        <div className="animate-rise flex select-none items-center justify-center gap-3 sm:gap-5" aria-hidden="true">
          <span className="nf-digit">4</span>
          <span className="scene relative grid size-24 place-items-center sm:size-32">
            <span className="nf-orbit" />
            <span className="stage animate-float relative grid size-full place-items-center">
              <span className="cube teal nf-cube">
                <span /><span /><span /><span /><span /><span />
              </span>
            </span>
          </span>
          <span className="nf-digit">4</span>
        </div>

        <p className="animate-rise mt-6 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-soft shadow-sm" style={{ animationDelay: "80ms" }}>
          <PackageSearch className="size-3.5 text-accent" /> Error 404 · Page not found
        </p>
        <h1 className="animate-rise mt-3 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl" style={{ animationDelay: "120ms" }}>
          This page missed its shipment
        </h1>
        <p className="animate-rise mx-auto mt-2 max-w-md text-sm text-ink-soft sm:text-base" style={{ animationDelay: "160ms" }}>
          The link may be old or mistyped, or the page has moved. Everything else is right where you left it.
        </p>

        {/* Tracking card */}
        <section className="animate-rise mx-auto mt-7 max-w-md rounded-2xl border border-line bg-surface/90 p-5 text-left shadow-soft backdrop-blur" style={{ animationDelay: "220ms" }} aria-label="Where the page went missing">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Tracking · #404</div>
              <div className="mt-1"><MissingPath /></div>
            </div>
            <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">Lost in transit</span>
          </div>
          <ol className="relative space-y-3.5">
            <span className="nf-route absolute bottom-3 left-[11px] top-3 w-0.5" aria-hidden="true" />
            {STEPS.map((s, i) => (
              <li key={s.label} className="nf-step relative flex items-start gap-3" style={{ animationDelay: `${320 + i * 140}ms` }}>
                <span className={`relative z-10 grid size-6 shrink-0 place-items-center rounded-full ${s.ok ? "bg-brand text-on-brand ring-4 ring-surface" : "nf-ping bg-accent text-white"}`}>
                  {s.ok ? <Check className="size-3.5" strokeWidth={3} /> : <MapPinOff className="size-3.5" />}
                </span>
                <span className="min-w-0 leading-tight">
                  <span className={`block text-sm font-semibold ${s.ok ? "text-ink" : "text-accent"}`}>{s.label}</span>
                  <span className="text-xs text-ink-faint">{s.note}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <div className="animate-rise mt-7" style={{ animationDelay: "360ms" }}>
          <NotFoundActions />
        </div>
        <p className="mt-8 text-xs text-ink-faint">{COMPANY.name} · Admin Panel</p>
      </div>
    </main>
  );
}
