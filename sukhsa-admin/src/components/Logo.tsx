import Image from "next/image";
import { BRAND } from "@/lib/brand";

/**
 * The company's full logo (see src/lib/brand.ts).
 *
 * Imported statically, so Next.js:
 *  - gives it a content-hashed URL, cached by browsers and Vercel's CDN for a year,
 *  - serves a resized AVIF/WebP copy at the size shown instead of the full PNG,
 *  - knows its width/height, so the page never jumps while it loads.
 * It sits on a white card so the black "Exports" text stays readable in dark mode.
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
      <Image
        src={BRAND.logo}
        alt={BRAND.alt}
        sizes={`${width}px`}
        priority={priority}
        style={{ width, height: "auto" }}
      />
    </span>
  );
}

/** Top-bar logo: the full logo sized to fit the 64px bar (about 54px tall). */
export function Logo({ priority = false }: { priority?: boolean }) {
  return <BrandLogo width={BRAND.barWidth} compact priority={priority} className="block" />;
}
