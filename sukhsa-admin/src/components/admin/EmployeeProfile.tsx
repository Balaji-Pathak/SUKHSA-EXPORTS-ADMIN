import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Briefcase, ChevronDown, Landmark, ShieldCheck } from "lucide-react";
import { Badge, Card } from "@/components/ui/ui";
import { CopyButton } from "@/components/ui/CopyButton";
import { COMPANY } from "@/lib/company";
import { fmtRate, fmtRupees, todayIST } from "@/lib/dates";
import type { Employee } from "@/lib/schema";

/** The top of the card, for anyone allowed to open an employee (supervisors included): no PF / ESI or bank details. */
export type ProfileBasics = Pick<Employee, "empCode" | "name" | "department" | "category" | "active" | "breakMinutes">;

/** One number in the strip under the name. */
export interface ProfileFact {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  strong?: boolean;
}

/** Top of the employee card: initials, name, badges and buttons, then a strip of key numbers. */
export function ProfileCard({ e, actions, facts, children }: { e: ProfileBasics; actions?: ReactNode; facts: ProfileFact[]; children?: ReactNode }) {
  const initials = e.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <Card className="overflow-hidden">
      <div className="relative">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-r from-brand/12 via-brand/4 to-transparent" />
        <div className="relative flex flex-col gap-5 p-5 sm:p-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <div aria-hidden className="relative grid size-16 shrink-0 place-items-center rounded-2xl bg-brand text-xl font-extrabold text-on-brand shadow-soft sm:size-20 sm:text-2xl">
              {initials || "?"}
              <span className={`absolute -bottom-1 -right-1 size-4 rounded-full border-[3px] border-surface ${e.active ? "bg-emerald-500" : "bg-ink-faint"}`} />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-extrabold tracking-tight text-ink capitalize sm:text-3xl">{e.name}</h1>
              <p className="mt-1 text-sm text-ink-soft">
                <span className="font-semibold text-ink">{e.empCode}</span> · {e.department || "No department"}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <Badge tone={e.category === "permanent" ? "green" : "amber"}>{COMPANY.category[e.category]}</Badge>
                {e.active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}
              </div>
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>

      {facts.length > 0 && <FactStrip facts={facts} />}
      {children}
    </Card>
  );
}

/** A row of numbers divided by thin lines (the 1px gaps show the line colour behind). */
export function FactStrip({ facts }: { facts: ProfileFact[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px border-t border-line bg-line sm:flex sm:flex-wrap">
      {facts.map((f) => (
        <div key={f.label} className={`min-w-0 px-5 py-4 sm:first:pl-6 last:odd:col-span-2 sm:flex-[1_1_150px] ${f.strong ? "bg-brand-soft" : "bg-surface"}`}>
          <dt className={`text-xs font-medium ${f.strong ? "text-brand" : "text-ink-faint"}`}>{f.label}</dt>
          <dd className={`mt-1 truncate text-lg font-bold tabular-nums ${f.strong ? "text-brand" : "text-ink"}`}>{f.value}</dd>
          {f.hint && <dd className="mt-0.5 text-xs text-ink-faint">{f.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

const fmtDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2021-04-01" -> "5 yr 8 mo" ("" for a future or very recent date). */
export function tenure(doj: string, today = todayIST()): string {
  const [y1, m1, d1] = doj.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (!(months > 0)) return "";
  return [Math.floor(months / 12) && `${Math.floor(months / 12)} yr`, months % 12 && `${months % 12} mo`].filter(Boolean).join(" ");
}

interface Row {
  label: string;
  value: string;
  /** Show the copy icon (ID and account numbers) */
  copy?: boolean;
  hint?: string;
}

/** Admin and Super Admin only: every saved detail. Never render this on a supervisor page. */
export function PrivateDetails({ e }: { e: Employee }) {
  const p = e.payslip;
  const permanent = e.category === "permanent";
  const job: Row[] = [
    { label: "Father's name", value: e.fatherName ?? "" },
    { label: "Date of joining", value: p?.doj ? fmtDay(p.doj) : "", hint: p?.doj ? tenure(p.doj) : "" },
    { label: "Hourly rate", value: `₹${fmtRate(e.hourlyRate)} / hr` },
    { label: "Break", value: `${e.breakMinutes} min a day` },
  ];
  const statutory: Row[] = [
    { label: "UAN", value: p?.uan ?? "", copy: true },
    { label: "PF A/C No.", value: p?.pfNo ?? "", copy: true },
    { label: "ESI No.", value: p?.esiNo ?? "", copy: true },
    { label: "Basic pay", value: e.basicPay ? `${fmtRupees(e.basicPay)} / month` : "" },
  ];
  const bank: Row[] = [
    { label: "Bank", value: p?.bankName ?? "" },
    { label: "Account No.", value: p?.bankAccount ?? "", copy: true },
    { label: "IFSC", value: p?.ifsc ?? "", copy: true },
    { label: "PAN", value: p?.pan ?? "", copy: true },
  ];
  // Personal, PF / ESI and bank details are for permanent staff only, as in the Add / Edit form.
  const groups = permanent ? [{ icon: Briefcase, title: "Employment", rows: job }, { icon: ShieldCheck, title: "PF & ESI", rows: statutory }, { icon: Landmark, title: "Bank & tax", rows: bank }] : [];
  const rows = groups.flatMap((g) => g.rows);
  const missing = rows.filter((r) => !r.value).map((r) => r.label);

  return (
    <>
      {groups.length > 0 && (
        <div className="grid gap-px border-t border-line bg-line lg:grid-cols-3">
          {groups.map((g) => (
            <DetailGroup key={g.title} {...g} />
          ))}
        </div>
      )}
      <div className="flex flex-col gap-x-6 gap-y-2 border-t border-line bg-surface-2/40 px-5 py-3 text-xs text-ink-faint sm:px-6 lg:flex-row lg:items-start lg:justify-between">
        <p>
          {permanent && missing.length > 0 ? (
            <>
              <b className="text-accent">{missing.length} missing:</b> {missing.join(", ")}. Add with Edit.
            </>
          ) : permanent ? (
            <b className="text-brand">All details filled in</b>
          ) : (
            "PF, ESI and bank details are kept for permanent staff."
          )}
        </p>
        <details className="group lg:max-w-xl">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
            How pay is calculated <ChevronDown className="size-3.5 transition group-open:rotate-180" />
          </summary>
          <p className="mt-2 leading-relaxed">
            8h+ Mon–Sat = 1 Present (P) · Total Working Hours (H) = overtime beyond 8h + hours on short days and Sundays · Attendance pay = (Hours worked − Theka, taken from H only) × Attendance hourly rate · Net Payable = Attendance pay + Contract pay
          </p>
        </details>
      </div>
    </>
  );
}

function DetailGroup({ icon: Icon, title, rows }: { icon: LucideIcon; title: string; rows: Row[] }) {
  return (
    <section className="bg-surface px-5 py-5 sm:px-6">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-ink">
        <Icon className="size-4 text-brand" /> {title}
      </h2>
      <dl className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-11 items-center justify-between gap-4 py-1.5">
            <dt className="shrink-0 text-sm text-ink-soft">{r.label}</dt>
            <dd className="flex min-w-0 items-center gap-1 text-right text-sm">
              {r.value ? (
                <span className="min-w-0 break-words font-semibold text-ink tabular-nums">
                  {r.value}
                  {r.hint && <span className="ml-1.5 font-normal text-ink-faint">{r.hint}</span>}
                </span>
              ) : (
                <span className="text-ink-faint">Not added</span>
              )}
              {r.copy && r.value && <CopyButton value={r.value} label={r.label} />}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
