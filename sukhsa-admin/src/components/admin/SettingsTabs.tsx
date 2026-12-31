"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export interface SettingsTab {
  id: string;
  label: string;
  /** e.g. <CalendarClock className="size-4" /> (made on the server) */
  icon: ReactNode;
  hint: string;
  content: ReactNode;
}

/**
 * Settings in tabs, so the page stays short. Every tab stays loaded (only hidden), so an unsaved change
 * in one tab is still there after looking at another. The open tab is kept in the address (?tab=…).
 */
export function SettingsTabs({ tabs }: { tabs: SettingsTab[] }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const fromUrl = params.get("tab");
  const [active, setActive] = useState(tabs.some((t) => t.id === fromUrl) ? fromUrl! : tabs[0].id);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-tab="${active}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  function open(id: string) {
    setActive(id);
    const q = new URLSearchParams(params);
    q.set("tab", id);
    router.replace(`${path}?${q}`, { scroll: false });
  }

  const current = tabs.find((t) => t.id === active)!;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div ref={bar} role="tablist" aria-label="Settings sections" className="-mx-1 flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1 [scrollbar-width:none]">
        {tabs.map((t) => (
          <button
            key={t.id}
            data-tab={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls={`panel-${t.id}`}
            onClick={() => open(t.id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors duration-200 ${
              t.id === active ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>
      <p className="-mt-1 px-1 text-xs text-ink-soft">{current.hint}</p>
      {tabs.map((t) => (
        <div key={t.id} id={`panel-${t.id}`} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={t.id !== active} className={t.id === active ? "animate-rise" : undefined}>
          {t.content}
        </div>
      ))}
    </div>
  );
}
