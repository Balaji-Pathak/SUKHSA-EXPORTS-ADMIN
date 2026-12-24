"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, Gauge } from "lucide-react";
import { Badge, Card, EmptyState, MonthPicker, field, table } from "@/components/ui/ui";
import { dayLabel, monthLabel } from "@/lib/dates";
import { DEPT_LABEL, applyWorkOptions, hoursLabel, type WorkOption } from "@/lib/work-log";
import { EFF_BAR, EFF_STROKE, EFF_TEXT, effBand, fmtSeconds, sumShares, type WorkShare } from "@/lib/cycle-times";
import { DEPT_TONE } from "./WorkLogPanel";

const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand shadow-sm" : "border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-ink"}`;

/** One employee's efficiency: the whole month (with a bar per day) or one day, and every work it is made of. */
export function EmployeeEfficiency({
  employee,
  month,
  date,
  today,
  shares,
  workOptions,
}: {
  employee: { id: string; name: string; empCode: string; active: boolean };
  month: string;
  date: string | null;
  today: string;
  shares: WorkShare[];
  workOptions?: WorkOption[];
}) {
  applyWorkOptions(workOptions);
  const router = useRouter();
  const base = `/admin/employees/${employee.id}/efficiency`;
  const sum = sumShares(shares);
  const band = sum.pct === null ? null : effBand(sum.pct);
  const days = [...new Set(shares.map((s) => s.date))].sort();
  const perDay = days.map((d) => ({ date: d, ...sumShares(shares.filter((s) => s.date === d)) }));
  const unmeasured = Math.round((sum.hours - sum.measuredHours) * 100) / 100;
  const R = 52;
  const C = 2 * Math.PI * R;
  const work = (s: WorkShare) => `${s.role === "Assistant" ? `Assisted ${s.of}: ` : ""}${s.operation}${s.spareItem ? ` ${s.spareItem}` : ""}${s.chakkiPart ? ` · ${s.chakkiPart}` : ""}${s.size ? ` · ${s.size} ${s.category ?? "ton"}` : ""}`;

  return (
    <div className="animate-rise space-y-6">
      <Link href={`/admin/employees/${employee.id}?month=${month}`} className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft hover:text-brand">
        <ArrowLeft className="size-4" /> {employee.name}
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            <Gauge className="size-7 text-brand" /> Work efficiency
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {employee.name} ({employee.empCode}) · {date ? dayLabel(date) : `${monthLabel(month)}, whole month`} · standard time ÷ hours worked
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthPicker month={month} basePath={base} />
          <Link href={`${base}?month=${month}`} className={chip(!date)}>
            Whole month
          </Link>
          <Link href={`${base}?date=${today}`} className={chip(date === today)}>
            Today
          </Link>
          <label className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4 text-ink-faint" />
            <input
              type="date"
              value={date ?? ""}
              max={today}
              onChange={(e) => e.target.value && router.push(`${base}?date=${e.target.value}`)}
              className={`${field.input} mt-0! w-40 py-1.5! text-sm!`}
              aria-label="Pick a date"
            />
          </label>
        </div>
      </div>

      {!shares.length ? (
        <Card>
          <EmptyState icon={Gauge} title={`No work for ${employee.name} ${date ? `on ${dayLabel(date)}` : `in ${monthLabel(month)}`}`}>
            Pick another date or month. Work comes from Daily Production.
          </EmptyState>
        </Card>
      ) : (
        <>
          {/* Overall */}
          <Card>
            <div className="grid gap-6 p-5 md:grid-cols-[220px_1fr]">
              <div className="flex flex-col items-center gap-2 text-center">
                {band && sum.pct !== null ? (
                  <>
                    <svg viewBox="0 0 120 120" className="size-40" role="img" aria-label={`Efficiency ${sum.pct}%`}>
                      <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" className="stroke-surface-2" />
                      <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(Math.min(sum.pct, 100) / 100) * C} ${C}`} transform="rotate(-90 60 60)" className={EFF_STROKE[band.tone]} />
                      <text x="60" y="64" textAnchor="middle" className="fill-ink text-[24px] font-extrabold">
                        {sum.pct}%
                      </text>
                    </svg>
                    <b className={`text-sm ${EFF_TEXT[band.tone]}`}>{band.label}</b>
                    <p className="text-xs text-ink-soft">{band.advice}</p>
                  </>
                ) : (
                  <p className="py-10 text-sm text-ink-faint">None of this work has a cycle time yet, so there is no efficiency.</p>
                )}
              </div>
              <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["Hours worked", hoursLabel(sum.hours), date ? "this day" : `${days.length} day${days.length === 1 ? "" : "s"} worked`],
                  ["Standard time", sum.std ? fmtSeconds(sum.std) : "—", "cycle time × quantity"],
                  ["Hours measured", hoursLabel(sum.measuredHours), unmeasured > 0 ? `${hoursLabel(unmeasured)} on work without a cycle time` : "all work has a cycle time"],
                  ["Quantity", num(sum.quantity), "as the worker"],
                  ["Works", String(shares.length), `${shares.filter((s) => s.role === "Assistant").length} as an assistant`],
                ].map(([label, value, hint]) => (
                  <div key={label} className="rounded-2xl border border-line bg-surface p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-ink-faint">{label}</div>
                    <div className="mt-1 text-xl font-extrabold tabular-nums text-ink">{value}</div>
                    <div className="mt-0.5 text-xs text-ink-soft">{hint}</div>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          {/* Day by day (whole month) */}
          {!date && perDay.some((d) => d.pct !== null) && (
            <Card>
              <div className="border-b border-line px-5 py-3 text-sm font-bold text-ink">Day by day · {monthLabel(month)}</div>
              <div className="overflow-x-auto p-5">
                <div className="flex h-48 min-w-max items-end gap-2">
                  {perDay.map((d) => {
                    const b = d.pct === null ? null : effBand(d.pct);
                    return (
                      <Link key={d.date} href={`${base}?date=${d.date}`} className="group flex w-10 flex-col items-center gap-1" title={`${dayLabel(d.date)}: ${d.pct === null ? "no cycle time" : `${d.pct}% · ${b!.label}`} · ${hoursLabel(d.hours)}`}>
                        <span className={`text-[11px] font-bold tabular-nums ${b ? EFF_TEXT[b.tone] : "text-ink-faint"}`}>{d.pct === null ? "—" : `${d.pct}%`}</span>
                        <span className="relative flex h-32 w-6 items-end overflow-hidden rounded-md bg-surface-2">
                          {/* 100% line */}
                          <span className="absolute inset-x-0 bottom-[66.6%] h-px bg-ink-faint/40" />
                          {b && <span className={`w-full rounded-md ${EFF_BAR[b.tone]} transition group-hover:opacity-80`} style={{ height: `${Math.min(d.pct!, 150) / 1.5}%` }} />}
                        </span>
                        <span className="text-[11px] tabular-nums text-ink-faint">{Number(d.date.slice(8))}</span>
                      </Link>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-ink-faint">The line is 100% (the standard time). Click a day to see its work.</p>
              </div>
            </Card>
          )}

          {/* The work */}
          <Card>
            <div className="border-b border-line px-5 py-3 text-sm font-bold text-ink">Work done</div>
            <div className={table.wrap}>
              <table className={`${table.table} min-w-[820px]`}>
                <thead>
                  <tr>
                    <th className={table.th}>Date</th>
                    <th className={table.th}>Department</th>
                    <th className={table.th}>Work</th>
                    <th className={table.thNum}>Quantity</th>
                    <th className={table.thNum}>Hours</th>
                    <th className={table.thNum}>Standard time</th>
                    <th className={table.thNum}>Efficiency</th>
                  </tr>
                </thead>
                <tbody>
                  {[...shares]
                    .sort((a, b) => a.date.localeCompare(b.date))
                    .map((s, i) => (
                      <tr key={i} className="border-b border-line">
                        <td className="whitespace-nowrap px-4 py-2.5 text-ink">{dayLabel(s.date)}</td>
                        <td className="px-4 py-2.5">
                          <Badge tone={DEPT_TONE[s.department]}>{DEPT_LABEL[s.department]}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-ink-soft">
                          {work(s)}
                          {s.workType === "theka" && <span className="ml-1 rounded bg-accent-soft px-1 py-px text-[10px] font-bold uppercase text-accent">Theka</span>}
                        </td>
                        <td className={table.num}>{s.quantity ? num(s.quantity) : "—"}</td>
                        <td className={table.num}>{hoursLabel(s.hours)}</td>
                        <td className={table.num}>{s.std ? fmtSeconds(s.std) : "—"}</td>
                        <td className={table.num}>{s.pct === null ? <span className="text-xs text-ink-faint" title={s.why?.hint}>{s.why?.label ?? "Not measured"}</span> : <b className={EFF_TEXT[effBand(s.pct).tone]}>{s.pct}%</b>}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
