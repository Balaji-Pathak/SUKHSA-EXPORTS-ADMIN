import "server-only";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, INDEXES, type Employee, type PlDay } from "@/lib/schema";
import { ApiError, type Actor } from "@/lib/api/errors";
import { COMPANY } from "@/lib/company";
import { isSundayDate, plDayRate } from "@/lib/payroll";
import { todayIST } from "@/lib/dates";
import { logChange } from "./audit";
import { basicPayFor } from "./payroll";

/**
 * PL / holiday days (Sarvottam): a permanent employee's day off that is still paid half a day of minimum wages
 * (plDayRate). Ticked in Build attendance instead of Present; no in / out times. The day also counts for PF / ESI.
 * A day that also has attendance is paid as attendance only.
 */

export const PL_ENABLED = !!COMPANY.plHalfDay;

async function col() {
  return (await getDb()).collection<PlDay>(COLLECTIONS.plDays);
}

let ready: Promise<unknown> | null = null;
async function ensureIndexes(c: Awaited<ReturnType<typeof col>>) {
  ready ??= Promise.all((INDEXES[COLLECTIONS.plDays] ?? []).map(([spec, opts]) => c.createIndex(spec, opts))).catch((e) => {
    ready = null;
    console.error("[pl] index setup failed:", e);
  });
  await ready;
}

/** PL dates per employee and month ("<employeeId>|<YYYY-MM>" -> dates). Empty when the company has no PL pay. */
export async function plDates(f: { months?: string[]; employeeId?: string }) {
  const map = new Map<string, string[]>();
  if (!PL_ENABLED) return map;
  const q: Record<string, unknown> = {};
  if (f.months) q.month = { $in: f.months };
  if (f.employeeId) q.employeeId = f.employeeId;
  for (const d of await (await col()).find(q, { projection: { employeeId: 1, month: 1, date: 1 } }).sort({ date: 1 }).toArray()) {
    const k = `${d.employeeId}|${d.month}`;
    map.set(k, [...(map.get(k) ?? []), d.date]);
  }
  return map;
}

/** Pay for one PL day of this employee in this month (₹0 when not permanent or no basic pay). */
export async function plRateFor(emp: Pick<Employee, "_id" | "category">, month: string) {
  if (!PL_ENABLED || emp.category !== "permanent") return 0;
  return plDayRate(month, await basicPayFor(month, emp._id));
}

/**
 * Check the month's PL dates before anything is saved. `attendanceDates` = the days that will have attendance after the save.
 * Returns the cleaned, sorted list.
 */
export async function checkPlDates(emp: Employee, month: string, dates: string[], attendanceDates: Set<string>) {
  if (!PL_ENABLED) throw new ApiError(400, "PL days are not used in this company");
  const list = [...new Set(dates)].sort();
  if (!list.length) return list;
  if (emp.category !== "permanent") throw new ApiError(400, "PL days are only for permanent staff");
  if ((await plRateFor(emp, month)) <= 0) throw new ApiError(400, `${emp.name} has no Basic pay (minimum wages) saved, so a PL day can't be paid. Add it on the employee first.`);
  const today = todayIST();
  for (const d of list) {
    if (d.slice(0, 7) !== month) throw new ApiError(400, `${d} is not in ${month}`);
    if (isSundayDate(d)) throw new ApiError(400, `${d} is a Sunday. PL is paid only for Monday to Saturday.`);
    if (d > today) throw new ApiError(400, `${d} is in the future`);
    if (attendanceDates.has(d)) throw new ApiError(400, `${d} is ticked as both Present and PL. Choose one.`);
  }
  return list;
}

/** Replace the month's PL dates with `dates` (already checked). Returns how many were added and removed. */
export async function savePlDates(emp: Employee, month: string, dates: string[], actor: Actor) {
  const c = await col();
  const prev = (await c.find({ employeeId: emp._id, month }, { projection: { date: 1 } }).toArray()).map((d) => d.date);
  const add = dates.filter((d) => !prev.includes(d));
  const remove = prev.filter((d) => !dates.includes(d));
  if (!add.length && !remove.length) return { added: 0, removed: 0 };
  await ensureIndexes(c);
  const now = new Date();
  const byName = actor.name || actor.email;
  if (remove.length) await c.deleteMany({ employeeId: emp._id, date: { $in: remove } });
  if (add.length)
    await c.bulkWrite(
      add.map((date) => ({
        updateOne: {
          filter: { _id: `${date}_${emp._id}` },
          update: { $setOnInsert: { _id: `${date}_${emp._id}`, employeeId: emp._id, empCode: emp.empCode, date, month, createdBy: actor.id, createdByName: byName, createdAt: now } },
          upsert: true,
        },
      })),
    );
  await logChange(actor, {
    action: "attendance.pl_days",
    entity: "attendance",
    entityId: `${month}_${emp._id}`,
    reason: `PL / holiday days for ${emp.empCode}`,
    changes: { "PL days": { from: prev.length ? prev.join(", ") : null, to: dates.length ? dates.join(", ") : null } },
  });
  return { added: add.length, removed: remove.length };
}
