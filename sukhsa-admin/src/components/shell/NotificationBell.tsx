"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { BadgeCheck, Banknote, Bell, CheckCheck, MessageSquareWarning, RotateCcw, Send, StickyNote, Users, X, type LucideIcon } from "lucide-react";

interface Item {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string;
  actor: string | null;
  createdAt: string;
  read: boolean;
}
interface Inbox {
  unread: number;
  items: Item[];
}

const POLL_MS = 15_000;

const ICON: Record<string, { Icon: LucideIcon; cls: string }> = {
  "payroll.submitted": { Icon: Send, cls: "bg-accent-soft text-accent" },
  "payroll.approved": { Icon: BadgeCheck, cls: "bg-brand-soft text-brand" },
  "payroll.changes": { Icon: MessageSquareWarning, cls: "bg-red-500/10 text-red-600" },
  "payroll.note": { Icon: StickyNote, cls: "bg-red-500/10 text-red-600" },
  "payroll.note_done": { Icon: CheckCheck, cls: "bg-brand-soft text-brand" },
  "payroll.paid": { Icon: Banknote, cls: "bg-sky-500/10 text-sky-600" },
  "payroll.reopened": { Icon: RotateCcw, cls: "bg-surface-2 text-ink-soft" },
  "team.updated": { Icon: Users, cls: "bg-brand-soft text-brand" },
};

function ago(iso: string, now: number) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/**
 * The bell: unread count, a list that opens on click, and a short pop-up when something new arrives.
 * Stays up to date by checking every 15 s while the page is visible, and right away when you return to it.
 */
export function NotificationBell() {
  const router = useRouter();
  const [inbox, setInbox] = useState<Inbox>({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<{ item: Item; more: number; key: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef<Set<string> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const baseTitle = useRef<string>("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/notifications?limit=20", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as Inbox;
      setInbox(data);
      setNow(Date.now());
      // Pop up the newest unread item that arrived since the last check (not on first load).
      if (seen.current) {
        const fresh = data.items.filter((i) => !i.read && !seen.current!.has(i.id));
        if (fresh.length) {
          setLeaving(false);
          setPaused(false);
          setToast({ item: fresh[0], more: fresh.length - 1, key: Date.now() });
          // Something changed (e.g. a new order): reload the page's data so lists already open show it.
          router.refresh();
        }
      }
      seen.current = new Set(data.items.map((i) => i.id));
    } catch {
      /* offline for a moment: try again on the next tick */
    }
  }, [router]);

  useEffect(() => {
    load();
    const tick = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  // Unread count in the browser tab title, e.g. "(2) Payroll · Sukhsa Exports".
  useEffect(() => {
    const strip = (t: string) => t.replace(/^\(\d+\)\s/, "");
    baseTitle.current = strip(document.title);
    document.title = inbox.unread ? `(${inbox.unread}) ${baseTitle.current}` : baseTitle.current;
  }, [inbox.unread]);

  /** Slide the pop-up out to the left, then remove it. */
  const dismiss = useCallback(() => {
    setLeaving(true);
    setTimeout(() => {
      setToast(null);
      setLeaving(false);
    }, 320);
  }, []);

  // Close the list on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markRead = async (ids?: string[]) => {
    setInbox((b) => ({
      unread: ids ? Math.max(0, b.unread - b.items.filter((i) => ids.includes(i.id) && !i.read).length) : 0,
      items: b.items.map((i) => (!ids || ids.includes(i.id) ? { ...i, read: true } : i)),
    }));
    await fetch("/api/v1/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ids ? { ids } : {}) }).catch(() => {});
  };

  /** Remove every notification from this person's bell (only their own). */
  const clearAll = async () => {
    setInbox({ unread: 0, items: [] });
    await fetch("/api/v1/notifications", { method: "DELETE" }).catch(() => {});
  };

  /** Open the exact place: the page, and (for notes) the specific note, which then highlights itself. */
  const go = (i: Item) => {
    setOpen(false);
    setToast(null);
    if (!i.read) markRead([i.id]);
    router.push(i.link);
    // Always fetch fresh data: if this page was already open, it would otherwise keep showing the old list.
    router.refresh();
    const hash = i.link.split("#")[1];
    // Same page: Next.js doesn't fire "hashchange", so tell the page which item to show.
    if (hash) setTimeout(() => window.dispatchEvent(new CustomEvent("sukhsa:focus", { detail: hash })), 350);
  };

  const iconFor = (kind: string) => ICON[kind] ?? { Icon: Bell, cls: "bg-surface-2 text-ink-soft" };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) load();
        }}
        className="relative grid size-10 place-items-center rounded-xl text-ink-soft transition hover:bg-surface-2 hover:text-ink"
        aria-label={inbox.unread ? `Notifications, ${inbox.unread} unread` : "Notifications"}
        aria-expanded={open}
      >
        <Bell className="size-5" />
        {inbox.unread > 0 && (
          <span className="absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-bg">
            {inbox.unread > 99 ? "99+" : inbox.unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-2 top-[68px] z-50 overflow-hidden rounded-2xl border border-line bg-surface shadow-soft sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[24rem]">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="text-sm font-bold text-ink">Notifications</span>
            <span className="flex items-center gap-3">
              {inbox.unread > 0 && (
                <button type="button" onClick={() => markRead()} className="text-xs font-semibold text-brand hover:underline">
                  Mark all as read
                </button>
              )}
              {inbox.items.length > 0 && (
                <button type="button" onClick={clearAll} className="text-xs font-semibold text-ink-soft hover:text-red-600 hover:underline">
                  Clear all
                </button>
              )}
            </span>
          </div>
          {inbox.items.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-ink-soft">
              <Bell className="mx-auto mb-2 size-6 text-ink-faint" />
              You&apos;re all caught up.
            </div>
          ) : (
            <ul className="no-scrollbar max-h-[min(70dvh,28rem)] divide-y divide-line overflow-y-auto">
              {inbox.items.map((i) => {
                const { Icon, cls } = iconFor(i.kind);
                return (
                  <li key={i.id}>
                    <button type="button" onClick={() => go(i)} className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-surface-2/60 ${i.read ? "" : "bg-brand-soft/30"}`}>
                      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${cls}`}>
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm leading-snug ${i.read ? "text-ink-soft" : "font-semibold text-ink"}`}>{i.title}</span>
                        {i.body && <span className="mt-0.5 line-clamp-2 block text-xs text-ink-soft">{i.body}</span>}
                        <span className="mt-1 block text-[11px] text-ink-faint">
                          {ago(i.createdAt, now)}
                          {i.actor ? ` · ${i.actor}` : ""}
                        </span>
                      </span>
                      {!i.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/*
        Live pop-up, at the TOP of the screen (full width on phones, top-right on larger screens) so it is never missed.
        Stays 5 s with a countdown bar, pauses while hovered, then slides away to the left.
        Drawn on <body>: the top bar's blur would otherwise trap a "fixed" element inside the 64px bar.
      */}
      {toast && !open && typeof document !== "undefined" && createPortal(
        <div
          key={toast.key}
          role="status"
          aria-live="polite"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className={`group fixed inset-x-3 top-[72px] z-[60] mx-auto max-w-md sm:inset-x-auto sm:right-5 sm:mx-0 sm:w-[24rem] ${leaving ? "animate-toast-out" : "animate-toast-in"}`}
        >
          <div className="relative overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_12px_40px_-8px_rgba(15,27,45,0.35)] ring-1 ring-black/5">
            <button type="button" onClick={() => go(toast.item)} className="flex w-full gap-3 p-4 pr-10 text-left">
              {(() => {
                const { Icon, cls } = iconFor(toast.item.kind);
                return (
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${cls}`}>
                    <Icon className="size-5" />
                  </span>
                );
              })()}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold leading-snug text-ink">{toast.item.title}</span>
                {toast.item.body && <span className="mt-0.5 line-clamp-2 block text-xs text-ink-soft">{toast.item.body}</span>}
                <span className="mt-1.5 flex items-center gap-3 text-[11px]">
                  <span className="font-bold text-brand">Open →</span>
                  {toast.item.actor && <span className="truncate text-ink-faint">from {toast.item.actor}</span>}
                </span>
              </span>
            </button>
            {toast.more > 0 && (
              <button
                type="button"
                onClick={() => {
                  setToast(null);
                  setOpen(true);
                }}
                className="block w-full border-t border-line bg-surface-2/60 px-4 py-1.5 text-left text-xs font-semibold text-ink-soft hover:text-ink"
              >
                +{toast.more} more notification{toast.more > 1 ? "s" : ""} · see all
              </button>
            )}
            <button
              type="button"
              onClick={dismiss}
              className="absolute right-2 top-2 grid size-7 place-items-center rounded-lg text-ink-faint hover:bg-surface-2 hover:text-ink"
              aria-label="Dismiss notification"
            >
              <X className="size-4" />
            </button>
            {/* Countdown: when it runs out the pop-up leaves; hovering pauses it. */}
            <span
              className="animate-toast-timer absolute bottom-0 left-0 h-[3px] w-full origin-left bg-brand"
              style={{ animationPlayState: paused ? "paused" : "running" }}
              onAnimationEnd={dismiss}
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
