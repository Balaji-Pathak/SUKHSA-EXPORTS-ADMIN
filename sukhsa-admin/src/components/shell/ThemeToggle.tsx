"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";

/**
 * Light / Dark / System, beside the bell. System (the default) follows the device's setting.
 * The choice is saved in this browser ("theme" in localStorage) and put on <html data-theme> before the page paints
 * (see THEME_SCRIPT in app/layout.tsx), so a chosen theme never flashes the other one first.
 */
export type ThemeChoice = "light" | "dark" | "system";
export const THEME_KEY = "theme";

const CHOICES: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/** Put a choice on the page: Light / Dark set data-theme; System removes it (the device decides). */
function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  // Colours fade for a moment instead of jumping (see .theme-switching in globals.css)
  root.classList.add("theme-switching");
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  window.setTimeout(() => root.classList.remove("theme-switching"), 260);
}

export function ThemeToggle() {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<ThemeChoice>("system");
  const box = useRef<HTMLDivElement>(null);

  // The saved choice (read after the first render, so server and browser HTML match)
  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") setChoice(saved);
  }, []);

  // Close on a click outside or Esc
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (c: ThemeChoice) => {
    setChoice(c);
    try {
      if (c === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, c);
    } catch {}
    applyTheme(c);
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Theme"
        title="Theme: light, dark or system"
        className="relative grid size-10 place-items-center rounded-xl text-ink-soft transition hover:bg-surface-2 hover:text-ink"
      >
        {/* The theme on screen right now (CSS picks the icon, so it is right from the first paint) */}
        <Sun className="size-5 dark:hidden" />
        <Moon className="hidden size-5 dark:block" />
      </button>
      {open && (
        <div role="menu" aria-label="Theme" className="animate-rise absolute right-0 top-12 z-50 w-44 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 shadow-soft">
          {CHOICES.map(({ value, label, icon: Icon }) => {
            const on = choice === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                onClick={() => pick(value)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${on ? "bg-brand-soft text-brand" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1">{label}</span>
                {on && <Check className="size-4 shrink-0" />}
              </button>
            );
          })}
          <p className="px-3 pb-1 pt-1.5 text-[11px] leading-snug text-ink-faint">System follows your device&apos;s setting.</p>
        </div>
      )}
    </div>
  );
}
