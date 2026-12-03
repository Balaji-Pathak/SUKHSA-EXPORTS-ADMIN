"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, use, useEffect, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Building2,
  DoorOpen,
  FileSpreadsheet,
  Hammer,
  History,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ShieldCheck,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { signOutAction } from "@/app/actions";
import { NotificationBell } from "./NotificationBell";
import { FocusOnHash } from "./FocusOnHash";
import type { AppRole } from "@/lib/access";
import { COMPANY, OTHER_COMPANIES } from "@/lib/company";

type Item = { href: string; label: string; short?: string; icon: LucideIcon; exact?: boolean; badge?: string };
type Section = { title?: string; items: Item[] };

/** Each role gets its own menu. */
function navFor(role: AppRole): Section[] {
  const ops: Item[] = [
    { href: "/gate", label: "Gate Desk", short: "Gate", icon: DoorOpen },
    { href: "/admin/employees", label: "Employees", icon: Users },
    { href: "/admin/attendance", label: "Attendance", short: "Attend.", icon: CalendarCheck },
    { href: "/admin/payroll", label: "Payroll", icon: IndianRupee, badge: "payroll" },
    { href: "/admin/sheets", label: "Sheets & Export", short: "Sheets", icon: FileSpreadsheet },
    { href: "/admin/work", label: "Work allotment", short: "Work", icon: ClipboardCheck },
    { href: "/admin/theka", label: "Theka work", short: "Theka", icon: Hammer },
    { href: "/orders", label: "Orders", icon: Package, badge: "orders" },
    { href: "/admin/guards", label: "Guards", icon: ShieldCheck },
  ];
  if (role === "super_admin")
    return [
      {
        items: [
          { href: "/ceo", label: "CEO Overview", short: "Overview", icon: LayoutDashboard, exact: true },
          { href: "/ceo/approvals", label: "Approvals", icon: BadgeCheck, badge: "approvals" },
        ],
      },
      { title: "Operations", items: ops },
      {
        title: "System",
        items: [
          { href: "/ceo/users", label: "Users & roles", short: "Users", icon: UserCog },
          { href: "/admin/activity", label: "Activity log", short: "Activity", icon: History },
        ],
      },
    ];
  if (role === "admin")
    return [
      { items: [{ href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true }] },
      { title: "Operations", items: ops },
      { title: "System", items: [{ href: "/admin/activity", label: "Activity log", short: "Activity", icon: History }] },
    ];
  return [
    {
      items: [
        { href: "/supervisor", label: "Work allotment", short: "Work", icon: ClipboardCheck, exact: true },
        { href: "/supervisor/theka", label: "Theka work", short: "Theka", icon: Hammer },
        { href: "/orders", label: "Orders", icon: Package, badge: "orders" },
        { href: "/supervisor/attendance", label: "Attendance", short: "Attend.", icon: ClipboardList },
      ],
    },
  ];
}

const ROLE_NAME: Record<AppRole, string> = { super_admin: "Super Admin · CEO", admin: "Admin · Accounts", supervisor: "Supervisor", guard: "Guard" };

export interface FrameUser {
  name?: string | null;
  email?: string | null;
  role: AppRole;
}

/**
 * The signed-in layout for every role and page:
 *   phone   (<768px)   top bar + ☰ slide-out menu
 *   tablet  (768–1279) slim icon rail with short labels, no scrollbars
 *   desktop (≥1280)    full sidebar
 */
/** A menu badge. The counts arrive a moment after the page (they never hold it up), so this waits on its own. */
function BadgeCount({ badges, k, className = "" }: { badges: Promise<Record<string, number>>; k: string; className?: string }) {
  const n = use(badges)[k];
  return n ? <span className={`grid min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white ${className}`}>{n}</span> : null;
}

const NO_BADGES: Promise<Record<string, number>> = Promise.resolve({});

export function AppFrame({ user, badges = NO_BADGES, children }: { user: FrameUser; badges?: Promise<Record<string, number>>; children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  /**
   * Menu click: change the address bar (and the highlighted menu item) at once — Next.js keeps native
   * history.pushState in sync with its router — then load the page; its skeleton (loading.tsx) shows meanwhile.
   * replace() keeps one history entry, so Back works normally.
   * Ctrl / Cmd / middle clicks still open a new tab as usual.
   */
  const go = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (href === window.location.pathname) return;
    e.preventDefault();
    window.history.pushState(null, "", href);
    router.replace(href);
  };
  const [open, setOpen] = useState(false);
  const sections = navFor(user.role);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));
  const initials = (user.name || user.email || "?")
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");

  const count = (key: string | undefined, className = "") =>
    key ? (
      <Suspense fallback={null}>
        <BadgeCount badges={badges} k={key} className={className} />
      </Suspense>
    ) : null;

  const avatar = (size: string) => (
    <span className={`grid shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand ${size}`} aria-hidden="true">
      {initials}
    </span>
  );

  /** Sign out. "rail": icon over a short label on the tablet rail, a full row on desktop. "row": always a full row (phone menu). */
  const signOut = (look: "rail" | "row") => (
    <form action={signOutAction}>
      <button
        type="submit"
        className={`flex w-full items-center rounded-xl font-semibold text-ink-soft transition hover:bg-red-500/10 hover:text-red-600 ${
          look === "row" ? "gap-3 px-3 py-2.5 text-sm" : "flex-col gap-1 px-1 py-2 text-[11px] xl:flex-row xl:gap-3 xl:px-3 xl:py-2.5 xl:text-sm"
        }`}
      >
        <LogOut className={look === "row" ? "size-[18px] shrink-0" : "size-5 shrink-0 xl:size-[18px]"} />
        <span>Sign out</span>
      </button>
    </form>
  );

  /**
   * CEO only: jump to the other company's panel (a separate site with its own data and sign-in;
   * the same Google account signs in there with one click).
   */
  const switchCompany = (look: "rail" | "row") =>
    user.role === "super_admin" &&
    OTHER_COMPANIES.map((c) => (
      <a
        key={c.id}
        href={`https://${c.domain}/ceo`}
        title={`Open the ${c.name} panel`}
        className={`mb-1 flex w-full items-center rounded-xl font-semibold text-ink-soft transition hover:bg-surface-2 hover:text-ink ${
          look === "row" ? "gap-3 px-3 py-2.5 text-sm" : "flex-col gap-1 px-1 py-2 text-center text-[11px] xl:flex-row xl:gap-3 xl:px-3 xl:py-2.5 xl:text-left xl:text-sm"
        }`}
      >
        <Building2 className={look === "row" ? "size-[18px] shrink-0" : "size-5 shrink-0 xl:size-[18px]"} />
        <span className="leading-tight">
          <span className={look === "row" ? "" : "hidden xl:inline"}>Switch to </span>
          {c.shortName}
        </span>
      </a>
    ));

  /** Full-width rows (desktop sidebar and phone drawer). */
  const fullNav = () => (
    <nav aria-label="Main" className="space-y-5">
      {sections.map((s, si) => (
        <div key={si}>
          {s.title && <div className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-ink-faint">{s.title}</div>}
          <ul className="space-y-0.5">
            {s.items.map((i) => {
              const on = isActive(i);
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={(e) => go(e, i.href)}
                    aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <i.icon className="size-[18px] shrink-0" />
                    <span className="flex-1">{i.label}</span>
                    {count(i.badge, on ? "bg-on-brand! text-brand!" : "")}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="bg-mesh min-h-dvh">
      {/* Top bar */}
      <header className="sticky top-0 z-30 h-16 border-b border-line bg-bg/85 backdrop-blur-lg">
        <div className="flex h-full items-center justify-between gap-3 px-3 sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="grid size-10 place-items-center rounded-xl text-ink-soft hover:bg-surface-2 hover:text-ink md:hidden"
              aria-label="Open menu"
            >
              <Menu className="size-5" />
            </button>
            <Logo priority />
            {/* The CEO works in both companies' panels: always show which one this is. */}
            {user.role === "super_admin" && (
              <span className="hidden rounded-full border border-brand/30 bg-brand-soft px-2.5 py-0.5 text-xs font-bold text-brand sm:inline">{COMPANY.name}</span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <NotificationBell />
            {/* Desktop: name + role in the top bar (tablet shows the avatar in the rail, phone in the ☰ menu) */}
            <div className="hidden text-right leading-tight xl:block">
              <div className="max-w-48 truncate text-sm font-semibold text-ink">{user.name ?? user.email}</div>
              <div className="text-xs text-ink-faint">{ROLE_NAME[user.role]}</div>
            </div>
            <span className="hidden xl:block">{avatar("size-9")}</span>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Tablet rail + desktop sidebar */}
        {/* "hidden md:block" as before; the column layout lives on the inner wrapper */}
        <aside className="no-scrollbar sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 overflow-y-auto border-r border-line bg-bg/60 md:block md:w-[88px] xl:w-60">
          <div className="flex min-h-full flex-col">
          <div>
          {/* desktop */}
          <div className="hidden p-4 xl:block">
            {fullNav()}
          </div>
          {/* tablet rail */}
          <nav aria-label="Main" className="flex flex-col items-stretch gap-1 px-2 py-3 xl:hidden">
            {sections.map((s, si) => (
              <div key={si} className={si > 0 ? "mt-1 border-t border-line pt-2" : ""}>
                {s.items.map((i) => {
                  const on = isActive(i);
                  return (
                    <Link
                      key={i.href}
                      href={i.href}
                      onClick={(e) => go(e, i.href)}
                      title={i.label}
                      aria-current={on ? "page" : undefined}
                      className={`relative mb-1 flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-center transition ${
                        on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
                      }`}
                    >
                      <i.icon className="size-5" />
                      <span className="text-[11px] font-semibold leading-tight">{i.short ?? i.label}</span>
                      {count(i.badge, "absolute right-1.5 top-1")}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          </div>
          {/* After the menu, pushed to the bottom when there's room (it never covers menu items).
              Desktop: just Sign out. Tablet rail: avatar + Sign out. */}
          <div className="mt-auto shrink-0 border-t border-line p-3">
            <div className="mb-2 flex justify-center xl:hidden" title={`${user.name ?? user.email ?? ""} · ${ROLE_NAME[user.role]}`}>
              {avatar("size-9")}
            </div>
            {switchCompany("rail")}
            {signOut("rail")}
          </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <FocusOnHash />
          {children}
        </main>
      </div>

      {/* Phone drawer */}
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpen(false)} aria-label="Close menu" />
          <div className="animate-slide-in absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col border-r border-line bg-bg shadow-soft">
            <div className="flex items-center justify-between gap-3 border-b border-line p-4">
              <div className="flex min-w-0 items-center gap-3">
                {avatar("size-10")}
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-sm font-bold text-ink">{user.name ?? user.email}</div>
                  <div className="truncate text-xs text-ink-faint">{ROLE_NAME[user.role]}</div>
                </div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-xl text-ink-soft hover:bg-surface-2" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto p-4">{fullNav()}</div>
            <div className="shrink-0 border-t border-line p-3">
              {switchCompany("row")}
              {signOut("row")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
