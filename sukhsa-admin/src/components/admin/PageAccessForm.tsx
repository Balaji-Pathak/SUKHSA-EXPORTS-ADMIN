"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Lock, Search } from "lucide-react";
import { Card, btn, field } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { MANAGED_ROLES, PAGES, canHave, cleanAccess, hasPage, type ManagedRole, type PageAccess, type PageDef } from "@/lib/page-access";

const ROLE_NAME: Record<ManagedRole, string> = { admin: "Admin", supervisor: "Supervisor" };

/**
 * Settings › Page access (CEO only): a switch per page for Admin and Supervisor. Starts as today's access;
 * a page turned off leaves that role's menu and can't be opened (its address sends them home).
 */
export function PageAccessForm({ initial }: { initial: PageAccess }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  /** Groups opened by hand (a search opens every group with a match) */
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const m = new Map<string, PageDef[]>();
    for (const p of PAGES) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m.entries()];
  }, []);

  const changed = PAGES.flatMap((p) => MANAGED_ROLES.filter((r) => canHave(p, r) && hasPage(value, r, p) !== hasPage(saved, r, p)).map((r) => `${r}:${p.key}`));

  function toggle(role: ManagedRole, p: PageDef) {
    setValue((v) => {
      const next: PageAccess = { off: { ...v.off }, on: { ...v.on } };
      const has = hasPage(v, role, p);
      if (p.on.includes(role)) next.off[role] = has ? [...v.off[role], p.key] : v.off[role].filter((k) => k !== p.key);
      else next.on[role] = has ? v.on[role].filter((k) => k !== p.key) : [...v.on[role], p.key];
      return cleanAccess(next);
    });
  }

  function save() {
    setError(null);
    start(async () => {
      try {
        const r = await api<PageAccess>("/api/v1/settings/page-access", { method: "PUT", body: value });
        setSaved(r);
        setValue(r);
        toast("Page access saved. Admin and Supervisor see it within a few seconds.");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't save page access");
      }
    });
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Card>
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold text-ink">Page access</h2>
          <p className="mt-0.5 text-xs text-ink-soft">
            Which pages Admin and Supervisor can open. A page switched off leaves their menu and can&apos;t be opened, even by its address. Pages a role doesn&apos;t have today
            start off, so you can turn them on later. Only you (CEO) can change this, and you always see every page.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2.5">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page, e.g. payroll" aria-label="Find a page" className={`${field.input} !py-2 pl-9`} />
          </label>
          <button type="button" className={btn.ghost} onClick={() => setOpened(new Set(groups.map(([g]) => g)))}>
            Open all
          </button>
          <button type="button" className={btn.ghost} onClick={() => setOpened(new Set())}>
            Close all
          </button>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2 border-b border-line bg-surface-2/40 px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          <span>Page</span>
          {MANAGED_ROLES.map((r) => (
            <span key={r} className="text-center">
              {ROLE_NAME[r]}
            </span>
          ))}
        </div>
        {groups.map(([group, all]) => {
          const term = q.trim().toLowerCase();
          const pages = term ? all.filter((p) => p.label.toLowerCase().includes(term) || group.toLowerCase().includes(term)) : all;
          if (!pages.length) return null;
          const isOpen = term ? true : opened.has(group);
          const count = (r: ManagedRole) => all.filter((p) => hasPage(value, r, p)).length;
          const dirty = all.some((p) => MANAGED_ROLES.some((r) => hasPage(value, r, p) !== hasPage(saved, r, p)));
          return (
          <div key={group} className="border-b border-line last:border-b-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpened((s) => { const n = new Set(s); if (n.has(group)) n.delete(group); else n.add(group); return n; })}
              className="grid w-full grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2 px-5 py-3 text-left transition-colors hover:bg-surface-2/40"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform duration-300 ${isOpen ? "" : "-rotate-90"}`} />
                <span className="truncate">{group}</span>
                {dirty && <span className="size-1.5 shrink-0 rounded-full bg-accent" title="Changed, not saved" />}
              </span>
              {MANAGED_ROLES.map((r) => (
                <span key={r} className="text-center text-xs tabular-nums text-ink-faint">
                  {count(r)} / {all.length}
                </span>
              ))}
            </button>
            {/* Opens and closes smoothly: the row grows from 0 to its full height */}
            <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
            <ul className="overflow-hidden" inert={!isOpen}>
              {pages.map((p) => (
                <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2 py-2 pl-11 pr-5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm text-ink">{p.label}</span>
                    {p.private && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-semibold text-accent" title="Shows pay, personal details or system settings">
                        <Lock className="size-2.5" /> Private
                      </span>
                    )}
                  </span>
                  {MANAGED_ROLES.map((r) =>
                    canHave(p, r) ? (
                      <span key={r} className="flex justify-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hasPage(value, r, p)}
                          aria-label={`${p.label} for ${ROLE_NAME[r]}`}
                          title={p.on.includes(r) ? undefined : `Not given to ${ROLE_NAME[r]} today: turn on to give it`}
                          onClick={() => toggle(r, p)}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${hasPage(value, r, p) ? "bg-brand" : "bg-surface-2 ring-1 ring-line"}`}
                        >
                          <span className={`inline-block size-5 rounded-full bg-white shadow transition ${hasPage(value, r, p) ? "translate-x-5" : "translate-x-0.5"}`} />
                        </button>
                      </span>
                    ) : (
                      <span key={r} className="flex justify-center text-ink-faint" title="Private employee details: not for this role">
                        <Lock className="size-3.5" />
                      </span>
                    ),
                  )}
                </li>
              ))}
            </ul>
            </div>
          </div>
          );
        })}
      </Card>
      {error && <FormError message={error} />}
      <div className="flex items-center justify-end gap-3">
        {changed.length > 0 && <span className="text-xs font-medium text-accent">{changed.length} change{changed.length === 1 ? "" : "s"} not saved</span>}
        <button type="button" onClick={() => setValue(saved)} disabled={!changed.length || pending} className={btn.secondary}>
          Undo
        </button>
        <button type="button" onClick={save} disabled={!changed.length || pending} className={btn.primary}>
          {pending ? "Saving…" : "Save page access"}
        </button>
      </div>
    </div>
  );
}
