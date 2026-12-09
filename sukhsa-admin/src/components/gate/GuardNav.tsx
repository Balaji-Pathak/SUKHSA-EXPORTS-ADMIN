"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, DoorOpen } from "lucide-react";

/** The guard's two screens: Gate Desk (attendance) and Stock IN / OUT. */
export function GuardNav() {
  const path = usePathname();
  const item = (href: string, label: string, Icon: typeof DoorOpen) => {
    const on = href === "/gate" ? path === "/gate" : path.startsWith(href);
    return (
      <Link
        href={href}
        aria-current={on ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition ${on ? "bg-brand-soft text-brand" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}
      >
        <Icon className="size-4" />
        <span>{label}</span>
      </Link>
    );
  };
  return (
    <nav aria-label="Guard" className="flex items-center gap-1">
      {item("/gate", "Gate Desk", DoorOpen)}
      {item("/gate/stock", "Stock IN / OUT", ArrowLeftRight)}
    </nav>
  );
}
