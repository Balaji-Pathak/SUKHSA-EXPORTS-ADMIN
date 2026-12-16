import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { DialogHost } from "@/components/ui/dialogs";
import { COMPANY } from "@/lib/company";
import { BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: `${COMPANY.name} · Admin Panel`,
  description: `Central Admin & ERP for ${COMPANY.name}`,
  icons: {
    icon: { url: BRAND.icon.src, type: "image/png", sizes: "64x64" },
    apple: { url: BRAND.appleIcon.src, sizes: "180x180" },
  },
};

/**
 * Runs before the page paints: puts the saved theme (the toggle beside the bell: light / dark) on <html>, so the page
 * never flashes the other theme first. Nothing saved = System: the device's setting decides (pure CSS).
 */
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: data-theme is set by the script above before React loads (on <html> only)
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* The main font file, fetched at once so text shows in Plus Jakarta Sans from the first paint */}
        <link rel="preload" href="/fonts/plus-jakarta-sans-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body className="min-h-dvh font-sans antialiased">
        {children}
        <DialogHost />
      </body>
    </html>
  );
}
