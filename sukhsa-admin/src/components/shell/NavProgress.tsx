"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A slim bar along the top while a page loads, for every in-app link (menu, tabs, cards, back links).
 * The old page stays on screen until the new one is ready, then swaps in at once. No skeleton screen:
 * React keeps a skeleton up for at least 300 ms, which made fast pages feel slow.
 * `pending` comes from the menu (its navigation runs in a transition).
 */
export function NavProgress({ pending = false }: { pending?: boolean }) {
  const path = usePathname();
  const search = useSearchParams();
  const [linkPending, setLinkPending] = useState(false);

  // A click on an in-app link starts the bar…
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // same page (or a #link)
      setLinkPending(true);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // …and the new page arriving (address change committed) stops it. A safety stop covers failed loads.
  useEffect(() => setLinkPending(false), [path, search]);
  useEffect(() => {
    if (!linkPending) return;
    const t = setTimeout(() => setLinkPending(false), 15000);
    return () => clearTimeout(t);
  }, [linkPending]);

  if (!pending && !linkPending) return null;
  return (
    <div role="progressbar" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5">
      <div className="nav-progress h-full bg-brand" />
    </div>
  );
}
