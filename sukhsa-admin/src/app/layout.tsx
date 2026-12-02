import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { DialogHost } from "@/components/ui/dialogs";
import { COMPANY } from "@/lib/company";

export const metadata: Metadata = {
  title: `${COMPANY.name} · Admin Panel`,
  description: `Central Admin & ERP for ${COMPANY.name}`,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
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
