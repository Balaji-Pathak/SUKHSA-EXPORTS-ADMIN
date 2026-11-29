"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * When a page is opened with #something (e.g. from a notification: …/payroll?month=2026-10#note-ab12cd34),
 * scroll that element into the middle of the screen and flash it, so the eye lands on it.
 * Also reacts to the "sukhsa:focus" event, for links that open on the page you're already on.
 */
export function FocusOnHash() {
  const path = usePathname();

  useEffect(() => {
    const focus = (hash: string) => {
      if (!hash) return;
      let tries = 0;
      // The element may render a moment after navigation: look for it for up to ~3 s.
      const t = setInterval(() => {
        const el = document.getElementById(hash);
        if (el || ++tries > 30) {
          clearInterval(t);
          if (!el) return;
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.remove("animate-focus-flash");
          void el.offsetWidth; // restart the animation
          el.classList.add("animate-focus-flash");
          setTimeout(() => el.classList.remove("animate-focus-flash"), 2700);
        }
      }, 100);
    };
    focus(window.location.hash.slice(1));
    const onEvent = (e: Event) => focus(String((e as CustomEvent).detail ?? ""));
    const onHash = () => focus(window.location.hash.slice(1));
    window.addEventListener("sukhsa:focus", onEvent);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("sukhsa:focus", onEvent);
      window.removeEventListener("hashchange", onHash);
    };
  }, [path]);

  return null;
}
