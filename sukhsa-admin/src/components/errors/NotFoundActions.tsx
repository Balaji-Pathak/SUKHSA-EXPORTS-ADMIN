"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, LayoutDashboard } from "lucide-react";
import { btn } from "@/components/ui/ui";

/** The address that wasn't found (shown on the tracking card). */
export function MissingPath() {
  const path = usePathname() || "/";
  return (
    <code className="block truncate rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-xs text-ink-soft" title={path}>
      {path}
    </code>
  );
}

/** Home (each role's dashboard opens from there) and Back. */
export function NotFoundActions() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2.5">
      <Link href="/" className={btn.primary}>
        <LayoutDashboard className="size-4" /> Back to dashboard
      </Link>
      <button type="button" onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.href = "/"))} className={btn.secondary}>
        <ArrowLeft className="size-4" /> Go back
      </button>
    </div>
  );
}
