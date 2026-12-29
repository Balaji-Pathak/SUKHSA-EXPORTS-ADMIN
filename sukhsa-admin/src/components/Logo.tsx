import { BRAND } from "@/lib/brand";

const LOGO_URL = "/api/public/logo";

/**
 * The company's full logo: the one uploaded on the Settings page, else the built-in one (src/lib/brand.ts).
 * It sits on a white card so dark text in the logo stays readable in dark mode.
 * (The small browser-tab icon is set in src/app/layout.tsx.)
 */
export function BrandLogo({
  width = 200,
  priority = false,
  compact = false,
  className = "",
}: {
  width?: number;
  priority?: boolean;
  /** Tighter padding for top bars. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <span className={`inline-block border border-line bg-white shadow-sm ${compact ? "rounded-xl px-1.5 py-1" : "rounded-2xl px-3 py-2"} ${className}`}>
      {/* The Settings page's logo, else the built-in one (served by /api/public/logo) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOGO_URL} alt={BRAND.alt} width={width} fetchPriority={priority ? "high" : undefined} style={{ width, height: "auto", display: "block" }} />
    </span>
  );
}

/** Top-bar logo: the full logo sized to fit the 64px bar (about 54px tall). */
export function Logo({ priority = false }: { priority?: boolean }) {
  return <BrandLogo width={BRAND.barWidth} compact priority={priority} className="block" />;
}
