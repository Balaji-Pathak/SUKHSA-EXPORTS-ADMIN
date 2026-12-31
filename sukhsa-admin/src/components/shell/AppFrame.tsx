"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, use, useEffect, useState, type ReactNode } from "react";
import {
  Timer,
  ArrowDownToLine,
  Drill,
  FileText,
  ShoppingBag,
  Truck,
  Store,
  ArrowLeftRight,
  BadgeCheck,
  Boxes,
  CalendarCheck,
  CalendarOff,
  ChevronDown,
  ClipboardCheck,
  FileCheck2,
  Building2,
  DoorOpen,
  ListChecks, ListTree,
  Factory,
  FileSpreadsheet,
  Hammer,
  Calculator,
  Wrench,
  History,
  Hourglass,
  IdCard,
  IndianRupee,
  LayoutDashboard,
  Layers,
  LogOut,
  Menu,
  Package,
  PackageX,
  PackageSearch,
  Settings,
  SlidersHorizontal,
  ShoppingCart,
  Warehouse,
  ShieldCheck,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { signOutAction } from "@/app/actions";
import { NotificationBell } from "./NotificationBell";
import { ThemeToggle } from "./ThemeToggle";
import { FocusOnHash } from "./FocusOnHash";
import { countPage } from "@/lib/client/nav-history";
import type { AppRole } from "@/lib/access";
import { NO_CHANGES, hasPage, isManaged, pageAt, type PageAccess } from "@/lib/page-access";
import { COMPANY, OTHER_COMPANIES, type Company } from "@/lib/company";
import { Modal } from "@/components/ui/Modal";
import { btn } from "@/components/ui/ui";

type Item = { href: string; label: string; short?: string; icon: LucideIcon; exact?: boolean; badge?: string; /** sub-pages that have their own menu item */ except?: string[]; /** pages without a menu item that belong to this one */ also?: string[] };
/** A menu group with sub-items (opens and closes with the chevron). */
type Group = { id: string; label: string; short?: string; icon: LucideIcon; items: Item[] };
type Entry = Item | Group;
type Section = { title?: string; items: Entry[] };
const isGroup = (e: Entry): e is Group => "items" in e;

/**
 * Each role gets its own menu. Admin and CEO: pages grouped by the kind of work (HR Management, Production,
 * Products & Inventory, System), whoever does it; each role sees only its pages. Every link is the same address as before.
 */
function navFor(role: AppRole, access: PageAccess = NO_CHANGES): Section[] {
  return withAccess(role, access, baseNav(role));
}

/** Settings › Page access (CEO): leave out pages turned off for this role, and groups left empty. */
function withAccess(role: AppRole, access: PageAccess, sections: Section[]): Section[] {
  if (!isManaged(role)) return sections;
  const keep = (i: Item) => {
    const p = pageAt(role, i.href);
    return !p || hasPage(access, role, p);
  };
  const entries = (list: Entry[]): Entry[] =>
    list.flatMap((e): Entry[] => {
      if (!isGroup(e)) return keep(e) ? [e] : [];
      const items = e.items.filter(keep);
      return items.length ? [{ ...e, items }] : [];
    });
  return sections.map((s) => ({ ...s, items: entries(s.items) })).filter((s) => s.items.length);
}

function baseNav(role: AppRole): Section[] {
  const hr: Group = {
    id: "hr",
    label: "HR Management",
    short: "HR",
    icon: IdCard,
    items: [
      { href: "/gate", label: "Gate Desk", short: "Gate", icon: DoorOpen },
      { href: "/admin/employees", label: "Employees", icon: Users },
      { href: "/admin/attendance", label: "Attendance", short: "Attend.", icon: CalendarCheck },
      { href: "/admin/leaves", label: "Leaves & Letters", short: "Leaves", icon: CalendarOff, badge: "leaves" },
      { href: "/admin/payroll", label: "Payroll", icon: IndianRupee, badge: "payroll" },
      { href: "/admin/sheets", label: "Sheets & Export", short: "Sheets", icon: FileSpreadsheet },
    ],
  };
  const production: Group = {
    id: "production",
    label: "Production",
    short: "Prod.",
    icon: Factory,
    items: [
      { href: "/admin/work", label: "Work allotment", short: "Work", icon: ClipboardCheck },
      { href: "/admin/theka", label: "Theka work", short: "Theka", icon: Hammer },
      ...(COMPANY.productionCost ? [{ href: "/admin/production-cost", label: "Daily Production", short: "Daily Prod.", icon: Calculator }] : []),
      ...(COMPANY.workManagement ? [{ href: "/admin/work-management", label: "Daily Production", short: "Daily Prod.", icon: Wrench }] : []),
      ...(COMPANY.workManagement ? [{ href: "/admin/production-setup", label: "Production Setup", short: "Setup", icon: Timer }] : []),
    ],
  };
  const orders: Item = { href: "/orders", label: "Orders", icon: Package, badge: "orders" };
  /** Products & Inventory: the product master first, then stock. Adding and importing are buttons on Products. */
  const inventory: Group = {
    id: "inventory",
    label: "Products & Inventory",
    short: "Products",
    icon: Boxes,
    items: [
      { href: "/inventory/products", label: "Products", icon: PackageSearch, also: ["/inventory/import"] },
      // Order-form choices (Sukhsa: Size, Plate, Shaft, …; Sarvottam: Brand, Color, Packing) and reject reasons
      { href: "/inventory/product-master", label: "Product Master", short: "Master", icon: ListChecks },
      // Bill of Materials of the chakki: main parts and the parts they are made of
      ...(COMPANY.stoneOrders ? [] : [{ href: "/inventory/bom", label: "BOM", icon: ListTree }]),
      { href: "/inventory/categories", label: "Categories", icon: Layers },
      { href: "/inventory/record", label: "Record Stock", short: "Record", icon: ArrowDownToLine },
      { href: "/inventory/stock", label: "Stock Levels", short: "Stock", icon: Warehouse, badge: "lowStock" },
      { href: "/inventory/movements", label: "Stock History", short: "History", icon: ArrowLeftRight },
      { href: "/inventory/rejected", label: "Rejected Stock", short: "Rejected", icon: PackageX },
      { href: "/inventory/reorder", label: "To Reorder", short: "Reorder", icon: ShoppingCart },
      { href: "/inventory/no-movement", label: "No Movement – 60 Days", short: "No move", icon: Hourglass },
    ],
  };
  // Store: stock in / out (the same page as in Products & Inventory) and the factory's tools.
  const store: Group = {
    id: "store",
    label: "Store",
    icon: Store,
    items: [
      { href: "/store/record", label: "Record Stock", short: "Record", icon: ArrowDownToLine },
      { href: "/store/tools", label: "Tools & Equipment", short: "Tools", icon: Drill },
    ],
  };
  // Purchase (CEO and Admin): Requests for Quotation to vendors, their quotes, and the vendor list.
  const purchase: Group = {
    id: "purchase",
    label: "Purchase",
    icon: ShoppingBag,
    items: [
      { href: "/purchase/rfq", label: "Requests for Quotation", short: "RFQs", icon: FileText },
      { href: "/purchase/orders", label: "Purchase Orders", short: "POs", icon: FileCheck2 },
      { href: "/purchase/vendors", label: "Vendors", icon: Truck },
    ],
  };
  const system = (items: Item[]): Group => ({ id: "system", label: "System", icon: Settings, items });
  const guards: Item = { href: "/admin/guards", label: "Guards", icon: ShieldCheck };
  const activity: Item = { href: "/admin/activity", label: "Activity log", short: "Activity", icon: History };
  const settings: Item = { href: "/admin/settings", label: "Settings", icon: SlidersHorizontal };

  if (role === "super_admin")
    return [
      {
        items: [
          { href: "/ceo", label: "CEO Overview", short: "Overview", icon: LayoutDashboard, exact: true },
          { href: "/ceo/approvals", label: "Approvals", icon: BadgeCheck, badge: "approvals" },
        ],
      },
      { title: "Operations", items: [hr, production, orders, inventory, store, purchase] },
      { items: [system([{ href: "/ceo/users", label: "Users & roles", short: "Users", icon: UserCog }, guards, activity, settings])] },
    ];
  if (role === "admin")
    return [
      { items: [{ href: "/admin", label: "Overview", icon: LayoutDashboard, exact: true }] },
      { title: "Operations", items: [hr, production, orders, inventory, store, purchase] },
      { items: [system([guards, activity, settings])] },
    ];
  // Supervisor: the same order and group names as Admin, with only their pages. Every page the CEO can turn on for them
  // (Settings › Page access) is listed here too, and left out by withAccess until it is.
  const adminOnly = (list: Item[], hrefs: string[]) => list.filter((i) => hrefs.includes(i.href));
  return [
    {
      items: [
        { href: "/supervisor", label: "Overview", icon: LayoutDashboard, exact: true },
        { href: "/gate", label: "Gate Desk", short: "Gate", icon: DoorOpen },
        { href: "/supervisor/attendance", label: "Build attendance", short: "Attend.", icon: CalendarCheck, also: ["/supervisor/employees"] },
        { href: "/supervisor/leaves", label: "Leaves", icon: CalendarOff },
        ...adminOnly(hr.items, ["/admin/employees", "/admin/payroll", "/admin/sheets"]),
        {
          ...production,
          items: [
            { href: "/supervisor/work", label: "Work allotment", short: "Work", icon: ClipboardCheck },
            { href: "/supervisor/theka", label: "Theka work", short: "Theka", icon: Hammer },
            ...(COMPANY.productionCost ? [{ href: "/supervisor/production-cost", label: "Daily Production", short: "Daily Prod.", icon: Calculator }] : []),
            ...adminOnly(production.items, ["/admin/work-management", "/admin/production-setup"]),
          ],
        },
        orders,
        inventory,
        store,
        purchase,
      ],
    },
    { items: [system([guards, activity, settings])] },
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

/** A closed group shows the total of its pages' badges, so nothing waiting is hidden. */
function GroupBadge({ badges, keys, className = "" }: { badges: Promise<Record<string, number>>; keys: string[]; className?: string }) {
  const all = use(badges);
  const n = keys.reduce((s, k) => s + (all[k] ?? 0), 0);
  return n ? <span className={`grid min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white ${className}`}>{n}</span> : null;
}

const NO_BADGES: Promise<Record<string, number>> = Promise.resolve({});

/**
 * A group's sub-items, sliding open and closed (styles: "Menu groups" in globals.css): the height eases open, then the
 * items fade in one after another; closing folds them away. Closed items can't be tabbed to.
 */
function Collapse({ open, id, children }: { open: boolean; id?: string; children: ReactNode }) {
  return (
    <div id={id} inert={!open} data-open={open} className="menu-collapse">
      <div className="menu-sub">{children}</div>
    </div>
  );
}

export function AppFrame({ user, badges = NO_BADGES, access, children }: { user: FrameUser; badges?: Promise<Record<string, number>>; access?: PageAccess; children: ReactNode }) {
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
  /** On this computer (localhost) the switch shows how to restart as the other company, not the live site */
  const [localSwitch, setLocalSwitch] = useState<Company | null>(null);
  const [copied, setCopied] = useState(false);
  const sections = navFor(user.role, access);

  useEffect(() => setOpen(false), [path]);
  useEffect(countPage, [path]); // for "Cancel" buttons: was the page before opened inside the app?
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const isActive = (i: Item) =>
    i.also?.some((x) => path === x || path.startsWith(x + "/")) ||
    !i.except?.some((x) => path === x || path.startsWith(x + "/")) && (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));
  const groupActive = (g: Group) => g.items.some(isActive);
  const groups = sections.flatMap((s) => s.items.filter(isGroup));

  /**
   * One group open at a time, so the current page never ends up far down the menu: opening a group closes the others,
   * and moving to another page opens only the group holding it (then scrolls its link into view).
   */
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(groups.filter(groupActive).map((g) => g.id)));
  useEffect(() => {
    const here = groups.find(groupActive);
    setOpenGroups(new Set(here ? [here.id] : []));
    const t = setTimeout(() => document.querySelectorAll<HTMLElement>("nav a[aria-current='page']").forEach((a) => a.scrollIntoView({ block: "nearest" })), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  const toggleGroup = (id: string) => setOpenGroups((cur) => (cur.has(id) ? new Set() : new Set([id])));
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
  const groupCount = (g: Group, className = "") => {
    const keys = g.items.map((i) => i.badge).filter((k): k is string => !!k);
    return keys.length ? (
      <Suspense fallback={null}>
        <GroupBadge badges={badges} keys={keys} className={className} />
      </Suspense>
    ) : null;
  };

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
        onClick={(e) => {
          // One local dev server runs one company (chosen when it starts), so on localhost explain the restart.
          if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return;
          e.preventDefault();
          setOpen(false);
          setCopied(false);
          setLocalSwitch(c);
        }}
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

  /** One page link as a full-width row. `sub`: inside an open group (indented). */
  const row = (i: Item, sub = false, n = 0) => {
    const on = isActive(i);
    return (
      <li key={i.href} className={sub ? "menu-sub-item" : undefined} style={sub ? ({ "--i": n } as React.CSSProperties) : undefined}>
        <Link
          href={i.href}
          onClick={(e) => go(e, i.href)}
          aria-current={on ? "page" : undefined}
          className={`flex items-center gap-3 rounded-xl text-sm font-semibold transition ${sub ? "px-3 py-2" : "px-3 py-2.5"} ${
            on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <i.icon className={`${sub ? "size-4" : "size-[18px]"} shrink-0`} />
          <span className="flex-1">{i.label}</span>
          {count(i.badge, on ? "bg-on-brand! text-brand!" : "")}
        </Link>
      </li>
    );
  };

  /** A group: its header (icon, name, chevron) opens and closes the indented list of its pages. */
  const groupRows = (g: Group) => {
    const isOpen = openGroups.has(g.id);
    const here = groupActive(g);
    return (
      <li key={g.id}>
        <button
          type="button"
          onClick={() => toggleGroup(g.id)}
          aria-expanded={isOpen}
          aria-controls={`menu-${g.id}`}
          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
            here && !isOpen ? "bg-brand-soft text-brand" : here ? "text-ink" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <g.icon className={`size-[18px] shrink-0 ${here ? "text-brand" : ""}`} />
          <span className="flex-1">{g.label}</span>
          {!isOpen && groupCount(g)}
          <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform duration-[420ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        <Collapse open={isOpen} id={`menu-${g.id}`}>
          <ul className="mt-0.5 ml-[21px] space-y-0.5 border-l border-line pl-2.5">{g.items.map((i, n) => row(i, true, n))}</ul>
        </Collapse>
      </li>
    );
  };

  /** Full-width rows (desktop sidebar and phone drawer). */
  const fullNav = () => (
    <nav aria-label="Main" className="space-y-5">
      {sections.map((s, si) => (
        <div key={si}>
          {s.title && <div className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-ink-faint">{s.title}</div>}
          <ul className="space-y-0.5">{s.items.map((e) => (isGroup(e) ? groupRows(e) : row(e)))}</ul>
        </div>
      ))}
    </nav>
  );

  /** Tablet rail: an icon over a short label. A group's icon opens its pages' icons right below it. */
  const railLink = (i: Item, sub = false, n = 0) => {
    const on = isActive(i);
    return (
      <Link
        key={i.href}
        style={sub ? ({ "--i": n } as React.CSSProperties) : undefined}
        href={i.href}
        onClick={(e) => go(e, i.href)}
        title={i.label}
        aria-current={on ? "page" : undefined}
        className={`relative mb-1 flex flex-col items-center gap-1 rounded-xl px-1 text-center transition ${sub ? "menu-sub-item py-2" : "py-2.5"} ${
          on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
        }`}
      >
        <i.icon className={sub ? "size-[18px]" : "size-5"} />
        <span className="text-[11px] font-semibold leading-tight">{i.short ?? i.label}</span>
        {count(i.badge, "absolute right-1.5 top-1")}
      </Link>
    );
  };
  const railGroup = (g: Group) => {
    const isOpen = openGroups.has(g.id);
    const here = groupActive(g);
    return (
      <div key={g.id} className="mb-1">
        <button
          type="button"
          onClick={() => toggleGroup(g.id)}
          aria-expanded={isOpen}
          title={g.label}
          className={`relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-center transition ${
            here && !isOpen ? "bg-brand-soft text-brand" : "text-ink-soft hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <g.icon className="size-5" />
          <span className="flex items-center gap-0.5 text-[11px] font-semibold leading-tight">
            {g.short ?? g.label}
            <ChevronDown className={`size-3 transition-transform duration-[420ms] ease-[cubic-bezier(0.4,0,0.2,1)] ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
          </span>
          {!isOpen && groupCount(g, "absolute right-1.5 top-1")}
        </button>
        <Collapse open={isOpen}>
          <div className="mt-1 rounded-xl bg-surface-2/60 p-1">{g.items.map((i, n) => railLink(i, true, n))}</div>
        </Collapse>
      </div>
    );
  };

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
              <span className="hidden rounded-full border border-brand/30 bg-brand-soft px-2.5 py-0.5 text-xs font-bold text-brand sm:inline">{COMPANY.badge ?? COMPANY.name}</span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-0.5">
              <ThemeToggle />
              <NotificationBell />
            </div>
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
                {s.items.map((e) => (isGroup(e) ? railGroup(e) : railLink(e)))}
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
      {localSwitch && (
        <Modal open onClose={() => setLocalSwitch(null)} title={`Switch to ${localSwitch.shortName}`} subtitle="On this computer">
          <div className="space-y-3 text-sm text-ink-soft">
            <p>This computer runs one company at a time. Stop the dev server (Ctrl+C in its terminal) and run:</p>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 p-2 pl-3">
              <code className="flex-1 font-mono text-sm text-ink">npm run dev:{localSwitch.id}</code>
              <button
                type="button"
                className={btn.secondary}
                onClick={() => {
                  void navigator.clipboard?.writeText(`npm run dev:${localSwitch.id}`).then(() => setCopied(true));
                }}
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <p>Then reload {window.location.host}. It opens as {localSwitch.name}, with its live data.</p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btn.secondary} onClick={() => setLocalSwitch(null)}>
                Close
              </button>
              <a href={`https://${localSwitch.domain}/ceo`} className={btn.primary}>
                Open live site
              </a>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
