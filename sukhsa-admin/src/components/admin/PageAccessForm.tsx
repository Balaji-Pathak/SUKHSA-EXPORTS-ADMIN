"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { Card, btn } from "@/components/ui/ui";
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
            Which pages Admin and Supervisor can open. A page switched off leaves their menu and can&apos;t be opened, even by its address. Only you (CEO) can change this, and
            you always see every page. <Lock className="inline size-3 align-[-1px]" /> = private employee details, never for the Supervisor.
          </p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2 border-b border-line bg-surface-2/40 px-5 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          <span>Page</span>
          {MANAGED_ROLES.map((r) => (
            <span key={r} className="text-center">
              {ROLE_NAME[r]}
            </span>
          ))}
        </div>
        {groups.map(([group, pages]) => (
          <div key={group} className="border-b border-line last:border-b-0">
            <div className="px-5 pb-1 pt-3 text-xs font-semibold text-ink-soft">{group}</div>
            <ul>
              {pages.map((p) => (
                <li key={p.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-2 px-5 py-2">
                  <span className="min-w-0 truncate text-sm text-ink">{p.label}</span>
                  {MANAGED_ROLES.map((r) =>
                    canHave(p, r) ? (
                      <span key={r} className="flex justify-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hasPage(value, r, p)}
                          aria-label={`${p.label} for ${ROLE_NAME[r]}`}
                          title={p.on.includes(r) ? undefined : `Not given to ${ROLE_NAME[r]} by default`}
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
        ))}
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
