"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, btn } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { api } from "@/lib/client/api";
import { toast } from "@/components/ui/dialogs";
import { SETTING_INFO, SETTING_KEYS, type AppSettings } from "@/lib/settings";

const GROUPS: { title: string; keys: (keyof AppSettings)[] }[] = [
  { title: "Payroll deductions", keys: ["pf", "esi"] },
  { title: "Attendance", keys: ["pl", "overtime"] },
];

/** On / off switches; saved together with one Save button. */
export function SettingsForm({ initial }: { initial: AppSettings }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = SETTING_KEYS.filter((k) => values[k] !== saved[k]);

  const save = () =>
    start(async () => {
      setError(null);
      try {
        const res = await api<AppSettings>("/api/v1/settings", { method: "PUT", body: Object.fromEntries(changed.map((k) => [k, values[k]])) });
        setSaved(res);
        setValues(res);
        toast("Settings saved");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {GROUPS.map((g) => (
        <Card key={g.title}>
          <h2 className="border-b border-line px-5 py-3 text-sm font-semibold text-ink">{g.title}</h2>
          <ul className="divide-y divide-line">
            {g.keys.map((k) => (
              <li key={k} className="flex items-start justify-between gap-4 px-5 py-4">
                <div>
                  <p className="text-sm font-semibold text-ink">{SETTING_INFO[k].label}</p>
                  <p className="mt-0.5 text-xs text-ink-soft">{SETTING_INFO[k].help}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={values[k]}
                  aria-label={SETTING_INFO[k].label}
                  onClick={() => setValues((v) => ({ ...v, [k]: !v[k] }))}
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${values[k] ? "bg-brand" : "bg-surface-2 ring-1 ring-line"}`}
                >
                  <span className={`inline-block size-5 rounded-full bg-white shadow transition ${values[k] ? "translate-x-5" : "translate-x-0.5"}`} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {error && <FormError message={error} />}
      <div className="flex items-center justify-end gap-3">
        {changed.length > 0 && <span className="text-xs font-medium text-accent">{changed.length} change{changed.length === 1 ? "" : "s"} not saved</span>}
        <button type="button" onClick={() => setValues(saved)} disabled={!changed.length || pending} className={btn.secondary}>
          Undo
        </button>
        <button type="button" onClick={save} disabled={!changed.length || pending} className={btn.primary}>
          {pending ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
