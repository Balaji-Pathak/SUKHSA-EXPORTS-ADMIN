"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Wand2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { api } from "@/lib/client/api";
import { calculateDay, calculateMonth, countPayDays, isSundayDate, minutesToHours, pfEsiMinFor, TEA_RATE_PER_CUP, teaExpense } from "@/lib/payroll";
import { daysInMonth, fmtRupees, monthLabel, todayIST } from "@/lib/dates";
import { confirmDialog } from "@/components/ui/dialogs";
import { AdvanceBox } from "./AdvanceBox";
import { appConfig } from "@/lib/client/app-config";

interface Row {
  date: string;
  dayName: string;
  isSunday: boolean;
  present: boolean;
  inTime: string;
  outTime: string;
  away: number;
  /** Overtime typed apart from In / Out, in minutes (OT field) */
  ot: number;
  saved: boolean; // already has a record in the database
}

export interface FillEmployee {
  id: string;
  name: string;
  empCode: string;
  hourlyRate: number;
  breakMinutes: number;
}

interface Props {
  /** One employee (employee page) or a list to pick from (Attendance page). */
  employees: FillEmployee[];
  /** Pre-selected employee; with a single employee the picker is hidden. */
  employeeId?: string;
  defaultMonth: string;
  /** Whose pages to link to: "/admin" or "/supervisor". */
  basePath?: string;
  label?: string;
  /** Smaller button, for a list */
  compact?: boolean;
}

type EmployeeMonths = { theka?: { month: string; thekaMinutes: number }[]; thekaEntries?: { month: string; minutes: number; amount: number; entries: number }[]; tea?: { month: string; cups: number }[] };

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function blankRows(month: string, inTime: string, outTime: string): Row[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const d = i + 1;
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return { date, dayName: DAY[wd], isSunday: wd === 0, present: false, inTime, outTime, away: 0, ot: 0, saved: false };
  });
}

/**
 * Fill attendance: enter or correct a whole month (past or current) for one employee at once,
 * with the same live payroll numbers the month will produce. Already-saved days are loaded for editing.
 */
export function FillAttendance({ employees, employeeId, defaultMonth, basePath = "/admin", label = "Fill attendance", compact = false }: Props) {
  const router = useRouter();
  const single = employees.length === 1;
  const [open, setOpen] = useState(false);
  const [empId, setEmpId] = useState(employeeId ?? (single ? employees[0].id : ""));
  const [month, setMonth] = useState(defaultMonth);
  const [defIn, setDefIn] = useState("09:00");
  const [defOut, setDefOut] = useState("17:30");
  const [defAway, setDefAway] = useState(0);
  // Default In / Out from the Settings page
  useEffect(() => {
    let live = true;
    appConfig().then((c) => {
      if (!live) return;
      setDefIn(c.defaultIn);
      setDefOut(c.defaultOut);
    });
    return () => {
      live = false;
    };
  }, []);
  const [sundays, setSundays] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [thekaByMonth, setThekaByMonth] = useState<Record<string, number>>({});
  /** Theka hours typed in this popup (starts at the saved value for the month). */
  const [theka, setTheka] = useState("");
  /** Theka work entries (Theka work page) per month: when a month has any, its Theka comes from them. */
  const [entriesByMonth, setEntriesByMonth] = useState<Record<string, { minutes: number; amount: number; entries: number }>>({});
  /** Saved tea cups per month, and the cups typed in this popup (x ₹2.50, deducted in payroll). */
  const [teaByMonth, setTeaByMonth] = useState<Record<string, number>>({});
  const [teaCups, setTeaCups] = useState("");
  /** This month's advance cut (from the Advance box, which saves on its own) */
  const [advanceCut, setAdvanceCut] = useState(0);
  /** PL / holiday days (Sarvottam, permanent staff): ticked days, the saved ones, and the pay for one day */
  const [pl, setPl] = useState<{ enabled: boolean; dayRate: number; saved: string[] }>({ enabled: false, dayRate: 0, saved: [] });
  const [plSet, setPlSet] = useState<Set<string>>(new Set());
  /** Overtime (OT) hours field per day (Settings page) */
  const [otOn, setOtOn] = useState(false);
  /** Permanent staff: show the PF days */
  const [permanent, setPermanent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const today = todayIST();
  const employee = employees.find((e) => e.id === empId) ?? null;

  const load = useCallback(
    async (id: string, m: string) => {
      setLoading(true);
      setError(null);
      // PL days come with the Advance box's data for the new employee / month
      setPl({ enabled: false, dayRate: 0, saved: [] });
      setPlSet(new Set());
      try {
        const [{ attendance }, emp] = await Promise.all([
          api<{ attendance: { date: string; inTime: string; outTime: string | null; pausedSeconds: number; otMinutes?: number }[] }>(
            `/api/v1/attendance?month=${m}&employeeId=${encodeURIComponent(id)}`,
          ),
          api<EmployeeMonths>(
            `/api/v1/employees/${encodeURIComponent(id)}`,
          ),
        ]);
        const saved = Object.fromEntries((emp.theka ?? []).map((t) => [t.month, t.thekaMinutes]));
        const fromEntries = Object.fromEntries((emp.thekaEntries ?? []).map((t) => [t.month, t]));
        setThekaByMonth(saved);
        setEntriesByMonth(fromEntries);
        // Entries win over the older single number, same as payroll.
        const minutes = fromEntries[m] ? fromEntries[m].minutes : saved[m];
        setTheka(minutes ? String(Math.round((minutes / 60) * 100) / 100) : "");
        const tea = Object.fromEntries((emp.tea ?? []).map((t) => [t.month, t.cups]));
        setTeaByMonth(tea);
        setTeaCups(tea[m] ? String(tea[m]) : "");
        const byDate = new Map(attendance.map((a) => [a.date, a]));
        setRows(
          blankRows(m, defIn, defOut).map((r) => {
            const a = byDate.get(r.date);
            return a
              ? { ...r, present: true, saved: true, inTime: a.inTime.padStart(5, "0"), outTime: (a.outTime ?? defOut).padStart(5, "0"), away: Math.round((a.pausedSeconds ?? 0) / 60), ot: a.otMinutes ?? 0 }
              : r;
          }),
        );
      } catch (e) {
        setError((e as Error).message);
        setRows(blankRows(m, defIn, defOut));
      } finally {
        setLoading(false);
      }
    },
    // the default times only matter for days with no record; reloads follow employee / month
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (open && empId) load(empId, month);
    if (open && !empId) setRows([]);
  }, [open, empId, month, load]);

  const update = (date: string, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.date === date ? { ...r, ...patch } : r)));
  };
  const togglePl = (date: string, on: boolean) => {
    setPlSet((s) => {
      if (s.has(date) === on) return s;
      const n = new Set(s);
      if (on) n.add(date);
      else n.delete(date);
      return n;
    });
  };

  /** Fill every day up to today (Sundays only if ticked) with the default times. */
  const applyDefaults = () =>
    setRows((rs) => rs.map((r) => (r.date > today || plSet.has(r.date) ? r : { ...r, present: r.isSunday ? sundays : true, inTime: defIn, outTime: defOut, away: defAway })));

  // Live numbers, same rules as payroll.
  const calc = useMemo(() => {
    const per = new Map<string, ReturnType<typeof calculateDay> | null>();
    for (const r of rows) {
      if (!r.present) continue;
      try {
        per.set(r.date, calculateDay({ date: r.date, inTime: r.inTime, outTime: r.outTime, pausedSeconds: r.away * 60, breakMinutes: employee?.breakMinutes, otMinutes: r.ot }));
      } catch {
        per.set(r.date, null);
      }
    }
    const ok = [...per.values()].filter(Boolean) as ReturnType<typeof calculateDay>[];
    const fromEntries = entriesByMonth[month];
    const thekaMin = fromEntries ? fromEntries.minutes : Math.round((Number(theka) || 0) * 60);
    const m = calculateMonth(month, ok, thekaMin, employee?.hourlyRate ?? 0, fromEntries?.amount ?? 0);
    // PF days: Mon–Sat days with the month's minimum from In / Out (OT not counted), plus Mon–Sat PL days that aren't one already
    const min = pfEsiMinFor(month);
    const pfDates = new Set([...per.entries()].filter(([, c]) => c && countPayDays([c], min) > 0).map(([d]) => d));
    const pfDays = pfDates.size + (pl.enabled ? [...plSet].filter((d) => !pfDates.has(d) && !isSundayDate(d)).length : 0);
    return { per, month: m, pfDays, invalid: [...per.values()].filter((v) => v === null).length };
  }, [rows, month, theka, entriesByMonth, employee?.breakMinutes, employee?.hourlyRate, pl.enabled, plSet]);
  const monthEntries = entriesByMonth[month];
  const thekaChanged = !monthEntries && Math.round((Number(theka) || 0) * 60) !== (thekaByMonth[month] ?? 0);
  const teaNum = teaCups.trim() === "" ? 0 : Number(teaCups);
  const teaBad = !Number.isInteger(teaNum) || teaNum < 0 || teaNum > 2000;
  const teaChanged = !teaBad && teaNum !== (teaByMonth[month] ?? 0);
  const teaAmount = teaBad ? 0 : teaExpense(teaNum);
  const plList = [...plSet].sort();
  const plChanged = pl.enabled && plList.join() !== [...pl.saved].sort().join();
  const plPay = pl.enabled ? plList.length * pl.dayRate : 0;
  const payable = Math.round((calc.month.payableAmount + plPay) * 100) / 100;
  const thekaBad = theka !== "" && (!Number.isFinite(Number(theka)) || Number(theka) < 0 || Number(theka) > 744);

  const ticked = rows.filter((r) => r.present);
  /** Saved OT stays visible (and editable) even if the OT field is switched off later */
  const otUsed = rows.some((r) => r.ot > 0);
  const otTotal = ticked.reduce((s, r) => s + r.ot, 0);
  const removing = rows.filter((r) => r.saved && !r.present);

  const save = async () => {
    if (!employee) return;
    if (
      removing.length &&
      !(await confirmDialog({
        title: `Delete ${removing.length} saved day${removing.length === 1 ? "" : "s"}?`,
        message: `These days are saved but now unticked, so they will be deleted:\n${removing.map((r) => r.date).join(", ")}`,
        tone: "danger",
        confirmLabel: "Save and delete",
      }))
    )
      return;
    setError(null);
    start(async () => {
      try {
        const res = await api<{ created: number; updated: number; removed: number; plAdded: number; plRemoved: number }>(`/api/v1/employees/${encodeURIComponent(employee.id)}/month`, {
          method: "PUT",
          body: {
            month,
            days: ticked.map((r) => ({ date: r.date, inTime: r.inTime, outTime: r.outTime, pausedMinutes: r.away, otMinutes: r.ot })),
            removeDates: removing.map((r) => r.date),
            // Only when typed here; a month with Theka work entries keeps its Theka on the Theka work page.
            thekaHours: thekaChanged ? Number(theka) || 0 : undefined,
            // Only when changed; 0 / empty removes the month's tea
            teaCups: teaChanged ? teaNum || null : undefined,
            // PL / holiday days (Sarvottam): the whole list, only when changed
            plDates: plChanged ? plList : undefined,
          },
        });
        setDone(`${employee.name} · ${monthLabel(month)} saved: ${res.created} added, ${res.updated} changed, ${res.removed} removed${thekaChanged ? `, Theka ${Number(theka) || 0} h` : ""}${teaChanged ? `, Tea ${teaNum} cups` : ""}${plChanged ? `, ${plList.length} PL day(s)` : ""}.`);
        setOpen(false);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  const timeCls = "w-[8.75rem] min-w-[8.75rem] rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink outline-none focus:border-brand disabled:opacity-40";
  const m = calc.month;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDone(null);
          setMonth(defaultMonth);
          if (employeeId) setEmpId(employeeId);
          setOpen(true);
        }}
        className={compact ? btn.ghost : btn.primary}
      >
        <CalendarPlus className="size-4" /> {label}
      </button>
      {done && <span className="text-sm font-medium text-brand">{done}</span>}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="xl"
        title={employee && single ? `${label} · ${employee.name} (${employee.empCode})` : label}
        subtitle={`Enter or correct a whole month, and its Theka work. 8h+ Mon–Sat (from In / Out) = 1 Present (P); overtime, short-day and Sunday hours make up Total Working Hours (H).${otOn ? " OT typed in the OT column is paid and goes into H, but never makes a day Present." : ""}`}
      >
        {/* Who, which month, defaults */}
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-6 py-4">
          {!single && (
            <label>
              <span className={field.label}>Employee</span>
              <select value={empId} onChange={(e) => setEmpId(e.target.value)} className={`${field.input} w-64`}>
                <option value="">Choose employee…</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.empCode} · {e.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span className={field.label}>Month</span>
            <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className={`${field.input} w-44`} />
          </label>
          <label>
            <span className={field.label}>Default In</span>
            <input type="time" value={defIn} onChange={(e) => setDefIn(e.target.value)} className={`${field.input} w-[9.5rem]`} />
          </label>
          <label>
            <span className={field.label}>Default Out</span>
            <input type="time" value={defOut} onChange={(e) => setDefOut(e.target.value)} className={`${field.input} w-[9.5rem]`} />
          </label>
          <label>
            <span className={field.label}>Away (min)</span>
            <input type="number" min={0} value={defAway} onChange={(e) => setDefAway(Math.max(0, Number(e.target.value) || 0))} className={`${field.input} w-24`} />
          </label>
          <label className="flex items-center gap-2 pb-2.5 text-sm font-medium text-ink">
            <input type="checkbox" checked={sundays} onChange={(e) => setSundays(e.target.checked)} className="size-4 accent-[var(--brand)]" />
            Include Sundays
          </label>
          <button type="button" onClick={applyDefaults} disabled={!employee} className={`${btn.secondary} ml-auto`}>
            <Wand2 className="size-4" /> Apply defaults
          </button>
        </div>

        {/* Days */}
        <div className="no-scrollbar max-h-[52dvh] overflow-auto">
          {!employee ? (
            <p className="px-6 py-12 text-center text-sm text-ink-soft">Choose an employee to fill their attendance.</p>
          ) : loading ? (
            <p className="px-6 py-12 text-center text-sm text-ink-soft">Loading {employee.name} · {monthLabel(month)}…</p>
          ) : (
            <table className={`w-full ${otOn || otUsed ? "min-w-[1040px]" : "min-w-[900px]"} text-left text-sm`}>
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="border-b border-line text-xs font-semibold uppercase tracking-wider text-ink-faint">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-2 py-2.5">Day</th>
                  <th className="px-2 py-2.5 text-center">Present</th>
                  {pl.enabled && (
                    <th className="px-2 py-2.5 text-center" title={`Paid leave / holiday: paid one day of minimum wages (${fmtRupees(pl.dayRate)}). Sundays too (e.g. Diwali). Tick Present too if they worked that day: both are paid.`}>
                      PL
                    </th>
                  )}
                  <th className="px-2 py-2.5">In time</th>
                  <th className="px-2 py-2.5">Out time</th>
                  <th className="px-2 py-2.5">Away (m)</th>
                  {(otOn || otUsed) && (
                    <th className="px-2 py-2.5" title="Overtime apart from In / Out, as hours and minutes. Paid at the hourly rate and added to H, but it never makes the day Present (8h) or a PF day.">
                      OT (h : m)
                    </th>
                  )}
                  <th className="px-2 py-2.5 text-right">Hours worked</th>
                  <th className="px-2 py-2.5 text-right">P</th>
                  <th className="px-4 py-2.5 text-right" title="Overtime + hours on short days and Sundays">Total working hrs (H)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const c = calc.per.get(r.date);
                  const future = r.date > today;
                  return (
                    <tr key={r.date} className={`border-b border-line ${r.isSunday ? "bg-accent-soft/40" : ""} ${future ? "opacity-40" : ""}`}>
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-ink-soft">{r.date}</td>
                      <td className={`whitespace-nowrap px-2 py-2 ${r.isSunday ? "font-semibold text-accent" : "text-ink-soft"}`}>
                        {r.dayName}
                        {r.isSunday && <span className="ml-1 text-[11px] font-normal">(H)</span>}
                        {r.saved && <span className="ml-1.5 rounded bg-brand-soft px-1 text-[10px] font-semibold text-brand">saved</span>}
                      </td>
                      <td className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={r.present}
                          disabled={future}
                          onChange={(e) => update(r.date, { present: e.target.checked })}
                          className="size-4 accent-[var(--brand)]"
                          aria-label={`Present on ${r.date}`}
                        />
                      </td>
                      {pl.enabled && (
                        <td className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={plSet.has(r.date)}
                            disabled={future}
                            onChange={(e) => togglePl(r.date, e.target.checked)}
                            className="size-4 accent-[var(--accent)]"
                            aria-label={`PL on ${r.date}`}
                          />
                        </td>
                      )}
                      <td className="px-2 py-1.5">
                        <input type="time" value={r.inTime} disabled={!r.present} onChange={(e) => update(r.date, { inTime: e.target.value })} className={timeCls} aria-label={`In time ${r.date}`} />
                      </td>
                      <td className="px-2 py-1.5">
                        <input type="time" value={r.outTime} disabled={!r.present} onChange={(e) => update(r.date, { outTime: e.target.value })} className={timeCls} aria-label={`Out time ${r.date}`} />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          value={r.away}
                          disabled={!r.present}
                          onChange={(e) => update(r.date, { away: Math.max(0, Number(e.target.value) || 0) })}
                          className="w-20 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink outline-none focus:border-brand disabled:opacity-40"
                          aria-label={`Away minutes ${r.date}`}
                        />
                      </td>
                      {(otOn || otUsed) && (
                        <td className="px-2 py-1.5">
                          <OtInput minutes={r.ot} disabled={!r.present} date={r.date} onChange={(ot) => update(r.date, { ot })} />
                        </td>
                      )}
                      <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-ink">
                        {/* A PL day can also be Present (working on a holiday): both are paid */}
                        {plSet.has(r.date) && <span className={`rounded bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent ${r.present ? "mr-1.5" : ""}`}>PL · {fmtRupees(pl.dayRate)}</span>}
                        {!r.present ? (plSet.has(r.date) ? null : <span className="font-normal text-ink-faint">Off</span>) : c ? `${minutesToHours(c.netMinutes).toFixed(2)}h` : <span className="text-red-600">check times</span>}
                        {r.present && c?.inUsed && (c.inUsed !== r.inTime || c.outUsed !== r.outTime) && (
                          <span className="block text-[11px] font-normal text-ink-faint" title="Counted times: In within 10 min of a slot goes back to it, later goes to the next slot; Out goes back to its slot">{c.inUsed}–{c.outUsed}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-brand">{r.present && c ? c.presentDays : "—"}</td>
                      <td className={`whitespace-nowrap px-4 py-2 text-right tabular-nums ${c?.hMinutes ? "text-accent" : "text-ink-faint"}`}>
                        {r.present && c ? `${minutesToHours(c.hMinutes).toFixed(2)}h` : "—"}
                        {c?.isOvernight && <span className="ml-1 text-[10px]">+1d</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Advance: saved on its own (Give advance / Change this month's cut), not with the days */}
        {employee && (
          <div className="border-t border-line px-6 pt-3">
            <AdvanceBox
              key={`${empId}|${month}`}
              employeeId={empId}
              month={month}
              compact
              onCut={setAdvanceCut}
              onLoad={(r) => {
                setPl({ enabled: r.pl.enabled, dayRate: r.pl.dayRate, saved: r.pl.dates });
                setOtOn(!!r.overtime);
                setPermanent(!!r.permanent);
                setPlSet(new Set(r.pl.dates));
              }}
            />
          </div>
        )}

        {/* Totals + save */}
        <div className="flex flex-col gap-3 border-t border-line px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
            <span>Present (P): <b className="tabular-nums text-brand">{m.presentDays}</b></span>
            {permanent && (
              <span title={`PF / ESI days: Mon–Sat days with ${pfEsiMinFor(month) / 60}h+ worked from In / Out (after break; OT not counted), plus Mon–Sat PL days`}>
                PF days: <b className="tabular-nums text-ink">{calc.pfDays}</b>
              </span>
            )}
            <span>Working: <b className="tabular-nums text-ink">{minutesToHours(m.workingMinutes).toFixed(2)}h</b></span>
            {(otOn || otUsed) && <span title="Overtime typed in the OT column (already inside Working and H)">OT: <b className="tabular-nums text-accent">{hm(otTotal)}</b></span>}
            <label className="flex items-center gap-1.5">
              Theka work:
              <input
                type="number"
                min={0}
                step="0.25"
                value={theka}
                placeholder="0"
                disabled={!employee || loading || !!monthEntries}
                readOnly={!!monthEntries}
                title={monthEntries ? "From Theka work entries. Change it on the Theka work page." : undefined}
                onChange={(e) => setTheka(e.target.value)}
                className={`w-20 rounded-lg border bg-surface px-2 py-1 text-sm tabular-nums text-ink outline-none focus:border-brand ${thekaBad ? "border-red-500" : "border-line"}`}
                aria-label="Theka work hours for the month"
              />
              h
              {monthEntries && (
                <Link href={`${basePath}/theka?month=${month}&employee=${encodeURIComponent(empId)}`} className="text-xs font-medium text-brand hover:underline">
                  from {monthEntries.entries} Theka entr{monthEntries.entries === 1 ? "y" : "ies"} · {fmtRupees(monthEntries.amount)} contract pay
                </Link>
              )}
            </label>
            <span>Total working hrs (H): <b className="tabular-nums text-accent">{minutesToHours(m.normalHMinutes).toFixed(2)}h</b></span>
            {pl.enabled && plList.length > 0 && (
              <span title="One day of minimum wages for each PL / holiday day">
                PL: <b className="tabular-nums text-accent">{plList.length} × {fmtRupees(pl.dayRate)} = {fmtRupees(plPay)}</b>
              </span>
            )}
            <span>Payable: <b className="tabular-nums text-ink">{fmtRupees(payable)}</b></span>
            <label className="flex items-center gap-1.5" title={`Tea expense = cups × ₹${TEA_RATE_PER_CUP.toFixed(2)}, deducted from the salary in payroll`}>
              Tea cups:
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={2000}
                step={1}
                value={teaCups}
                placeholder="0"
                disabled={!employee || loading}
                onChange={(e) => setTeaCups(e.target.value)}
                className={`w-16 rounded-lg border bg-surface px-2 py-1 text-sm tabular-nums text-ink outline-none focus:border-brand ${teaBad ? "border-red-500" : "border-line"}`}
                aria-label="Tea cups for the month"
              />
              <span className="tabular-nums">× ₹{TEA_RATE_PER_CUP.toFixed(2)} = <b className={teaAmount ? "text-red-600" : "text-ink"}>{teaAmount ? `−${fmtRupees(teaAmount)}` : fmtRupees(0)}</b></span>
            </label>
            <span title="Payable − tea − this month's advance cut. PF and ESI are deducted on the Payroll page.">After tea &amp; advance: <b className="tabular-nums text-brand">{fmtRupees(payable - teaAmount - advanceCut)}</b></span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {removing.length > 0 && <span className="text-xs font-medium text-red-600">{removing.length} saved day(s) will be removed</span>}
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button
              type="button"
              onClick={save}
              disabled={!employee || pending || loading || thekaBad || teaBad || calc.invalid > 0 || (ticked.length === 0 && removing.length === 0 && !thekaChanged && !teaChanged && !plChanged)}
              className={btn.primary}
            >
              {pending ? "Saving…" : `Save ${ticked.length} day(s)${pl.enabled && plList.length ? ` + ${plList.length} PL` : ""}`}
            </button>
          </div>
        </div>
        {error && (
          <div className="px-6 pb-4">
            <FormError message={error} />
          </div>
        )}
      </Modal>
    </>
  );
}

/** "1:30" from 90 minutes */
const hm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/** Overtime as hours + minutes (not From / To times). */
function OtInput({ minutes, disabled, date, onChange }: { minutes: number; disabled: boolean; date: string; onChange: (min: number) => void }) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const cls = "w-14 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm tabular-nums text-ink outline-none focus:border-brand disabled:opacity-40";
  const num = (v: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
  return (
    <span className="flex items-center gap-1">
      <input type="number" min={0} max={16} value={h || ""} placeholder="0" disabled={disabled} onChange={(e) => onChange(num(e.target.value, 16) * 60 + m)} className={cls} aria-label={`OT hours ${date}`} />
      <span className="text-xs text-ink-faint">h</span>
      <input type="number" min={0} max={59} step={5} value={m || ""} placeholder="0" disabled={disabled} onChange={(e) => onChange(h * 60 + num(e.target.value, 59))} className={cls} aria-label={`OT minutes ${date}`} />
      <span className="text-xs text-ink-faint">m</span>
    </span>
  );
}
