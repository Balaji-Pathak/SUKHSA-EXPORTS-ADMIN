import { test } from "node:test";
import assert from "node:assert/strict";
import { netPayroll } from "./payroll-summary";
import { adjustInTime, adjustOutTime, calculateDay, calculateMonth, calculateStatutory, countPayDays, dayPaidMinutes, dayPayable, inHandSalary, isSundayDate, PayrollInputError, pfEsiMinFor, TEA_RATE_PER_CUP, teaExpense } from "./payroll";

// 2026-10-05 is a Monday, 2026-10-04 is a Sunday.
const MON = "2026-10-05";
const SUN = "2026-10-04";

test("Sunday detection", () => {
  assert.equal(isSundayDate(SUN), true);
  assert.equal(isSundayDate(MON), false);
});

test("full 8h day: 09:00-17:30 => gross 510, break 30, net 480, 1 Present, 0 OT, 0 H", () => {
  const r = calculateDay({ date: MON, inTime: "09:00", outTime: "17:30" });
  assert.deepEqual(
    [r.grossMinutes, r.breakMinutes, r.netMinutes, r.presentDays, r.overtimeMinutes, r.hMinutes, r.status, r.isOvernight],
    [510, 30, 480, 1, 0, 0, "completed", false],
  );
});

test("minutes beyond 8h are overtime and count as H", () => {
  const r = calculateDay({ date: MON, inTime: "09:00", outTime: "19:00" }); // gross 600, net 570
  assert.equal(r.presentDays, 1);
  assert.equal(r.overtimeMinutes, 90);
  assert.equal(r.hMinutes, 90);
});

test("under 8h: 0 Present, 0 OT, all net minutes are H, short_shift", () => {
  const r = calculateDay({ date: MON, inTime: "09:00", outTime: "16:00" }); // gross 420, net 390
  assert.deepEqual([r.netMinutes, r.presentDays, r.overtimeMinutes, r.hMinutes, r.status], [390, 0, 0, 390, "short_shift"]);
});

test("break only at gross >= 4.5h (boundary)", () => {
  assert.equal(calculateDay({ date: MON, inTime: "09:00", outTime: "13:29" }).breakMinutes, 0); // 269
  assert.equal(calculateDay({ date: MON, inTime: "09:00", outTime: "13:30" }).breakMinutes, 30); // 270
  assert.equal(calculateDay({ date: MON, inTime: "09:00", outTime: "13:00" }).netMinutes, 240);
});

test("one minute under 8h is not Present (Out 17:29 counts back to 17:00)", () => {
  const r = calculateDay({ date: MON, inTime: "09:00", outTime: "17:29" }); // Out used 17:00: gross 480, net 450
  assert.equal(r.outUsed, "17:00");
  assert.equal(r.presentDays, 0);
  assert.equal(r.hMinutes, 450);
});

test("Sunday: 0 Present, all net minutes are OT and H", () => {
  const r = calculateDay({ date: SUN, inTime: "09:00", outTime: "17:30" });
  assert.deepEqual([r.presentDays, r.overtimeMinutes, r.hMinutes, r.status], [0, 480, 480, "completed"]);
  assert.equal(calculateDay({ date: SUN, inTime: "09:00", outTime: "09:00" }).status, "short_shift");
});

test("paused (Away) time is rounded to the nearest minute and removed before the break rule", () => {
  // 09:00-14:00 = 300 min, paused 40 min -> gross 260 (< 270, no break)
  const r = calculateDay({ date: MON, inTime: "09:00", outTime: "14:00", pausedSeconds: 40 * 60 });
  assert.equal(r.grossMinutes, 260);
  assert.equal(r.breakMinutes, 0);
  assert.equal(calculateDay({ date: MON, inTime: "09:00", outTime: "10:00", pausedSeconds: 90 }).pausedMinutes, 2); // 1.5 -> 2
  assert.equal(calculateDay({ date: MON, inTime: "09:00", outTime: "10:00", pausedSeconds: 89 }).pausedMinutes, 1);
});

test("overnight shift: out before in adds 24 hours", () => {
  const r = calculateDay({ date: MON, inTime: "22:00", outTime: "06:30" }); // 510 span
  assert.deepEqual([r.isOvernight, r.grossMinutes, r.netMinutes, r.presentDays], [true, 510, 480, 1]);
});

test("invalid time is rejected", () => {
  assert.throws(() => calculateDay({ date: MON, inTime: "25:00", outTime: "09:00" }), PayrollInputError);
});

test("month: payable = (Working - Theka from H) x rate; gross and Theka amounts", () => {
  const days = [
    { presentDays: 1 as const, netMinutes: 570, hMinutes: 90, overtimeMinutes: 90 },
    { presentDays: 0 as const, netMinutes: 390, hMinutes: 390, overtimeMinutes: 0 },
  ];
  const m = calculateMonth("2026-10", days, 60, 84.38);
  assert.deepEqual(
    [m.presentDays, m.workingMinutes, m.overtimeMinutes, m.totalHMinutes, m.normalHMinutes, m.netPayableMinutes, m.netPayableHours, m.payableAmount],
    [1, 960, 90, 480, 420, 900, 15, 1265.7],
  );
  assert.equal(m.grossPayable, 1350.08);
  assert.equal(m.thekaDeductionAmount, 84.38);
  // Theka larger than H only wipes out H: the Present day's 8 h stays paid (8h x 84.38)
  const big = calculateMonth("2026-10", days, 10_000, 84.38);
  assert.equal(big.netPayableMinutes, 480);
  assert.equal(big.payableAmount, 675.04);
  assert.equal(big.thekaDeductionAmount, 675.04); // 480 min of H x rate
});

test("matches October 2026 master sheet for EMP-001", () => {
  const full = Array.from({ length: 14 }, () => ({ presentDays: 1 as const, netMinutes: 480, hMinutes: 0 }));
  const short = [390, 420, 450, 420, 450, 240].map((n) => ({ presentDays: 0 as const, netMinutes: n, hMinutes: n }));
  const m = calculateMonth("2026-10", [...full, ...short], 60, 84.38);
  assert.equal(m.workingMinutes / 60, 151.5); // Working Hours
  assert.equal(m.presentDays, 14); // Present (P)
  assert.equal(m.normalHMinutes / 60, 38.5); // Normal Hours (H)
  assert.equal(m.payableAmount, 12699.19); // Net Payable
});

test("day preview payable matches old app (8.00h x 84.38 = 675.04; 6.50h = 548.47)", () => {
  assert.equal(dayPayable(480, 84.38), 675.04);
  assert.equal(dayPayable(390, 84.38), 548.47);
});

test("2-decimal hourly rate: 8h x 75.13 = 601.04", () => {
  const m = calculateMonth("2026-10", [{ presentDays: 1, netMinutes: 480, hMinutes: 0 }], 0, 75.13);
  assert.equal(m.payableAmount, 601.04);
});

test("Theka entries: hours come off H once, contract pay is added on top", () => {
  // 11h day (P = 1, H = 3h), 5h of Theka work, rate ₹100/h, contract pay ₹500 (pieces x per-piece rate)
  const day = calculateDay({ date: "2026-10-05", inTime: "08:00", outTime: "19:30", breakMinutes: 30 });
  assert.equal(day.hMinutes, 180);
  const m = calculateMonth("2026-10", [day], 300, 100, 500);
  assert.equal(m.workingMinutes, 660);
  assert.equal(m.normalHMinutes, 0);
  assert.equal(m.netPayableMinutes, 480); // only the 3h of H is cut; the 8h day stays paid
  assert.equal(m.thekaDeductionAmount, 300);
  assert.equal(m.hourlyPayable, 800);
  assert.equal(m.contractPay, 500);
  assert.equal(m.payableAmount, 1300);
  // No contract pay: same as before
  assert.equal(calculateMonth("2026-10", [day], 300, 100).payableAmount, 800);
  // Theka within H: 2h off 3h of H -> 9h paid
  assert.equal(calculateMonth("2026-10", [day], 120, 100).netPayableMinutes, 540);
});

test("day paid minutes: Theka comes off that day's H only", () => {
  assert.equal(dayPaidMinutes(660, 180, 300), 480); // 11h day, H 3h, 5h Theka
  assert.equal(dayPaidMinutes(660, 180, 60), 600); // 1h Theka out of 3h H
  assert.equal(dayPaidMinutes(480, 0, 300), 480); // exact 8h day: no H, nothing cut
  assert.equal(dayPaidMinutes(390, 390, 300), 90); // short day: H = whole day
});

test("Tea: cups x ₹2.50, taken off the in-hand salary once", () => {
  assert.equal(TEA_RATE_PER_CUP, 2.5);
  assert.equal(teaExpense(62), 155);
  assert.equal(teaExpense(3), 8); // 7.50 is rounded off
  assert.equal(teaExpense(57), 143);
  assert.equal(teaExpense(0), 0);
  assert.equal(teaExpense(10, 3), 30); // a month saved at another rate keeps that rate
  // Net payable 12,000 - PF 1,200 - ESI 75 - tea 155 = 10,570
  assert.equal(inHandSalary(12000, 1200, 75, 155), 10570);
  assert.equal(inHandSalary(601.04, 0, 0, 8), 593);
});

test("Advance payment: taken off the in-hand salary once; the summarized payroll matches", () => {
  assert.equal(inHandSalary(12000, 1200, 75, 155, 2000), 8570);
  assert.equal(inHandSalary(12000, 1200, 75, 155, 0), inHandSalary(12000, 1200, 75, 155));
  const row = { name: "A", teaCups: 62, teaRate: 2.5, teaAmount: 155, payableAmount: 12000.4, esi: 75, pf: 1200 };
  const s = netPayroll([{ ...row, advance: 2000 }, { ...row, advance: 0 }]);
  assert.deepEqual(s.rows.map((r) => [r.advance, r.final]), [[2000, 8570], [0, 10570]]);
  assert.equal(s.rows[0].final, inHandSalary(row.payableAmount, row.pf, row.esi, row.teaAmount, 2000));
  assert.equal(s.totals.advance, 2000);
  assert.equal(s.totals.final, 19140);
});

test("PF / ESI days: only Mon-Sat days with 4 h+ net work (after break) count", () => {
  const rule = pfEsiMinFor("2026-12");
  assert.equal(rule, 240);
  const day = (outTime: string, date = "2026-12-07", pausedSeconds = 0) => calculateDay({ date, inTime: "09:00", outTime, pausedSeconds }); // 7 Dec 2026 = Monday
  // the threshold itself, to the minute
  assert.equal(countPayDays([{ netMinutes: 239 }], rule), 0);
  assert.equal(countPayDays([{ netMinutes: 240 }], rule), 1);
  // 9-12:30 = 3.5 h no; 9-13 = 4 h yes; 9-13:30 = 4.5 h - 30 min break = 4 h yes; full day yes
  assert.equal(countPayDays([day("12:30")], rule), 0);
  assert.equal(countPayDays([day("12:59")], rule), 0); // Out counts back to 12:30
  assert.equal(countPayDays([day("13:00")], rule), 1);
  assert.equal(countPayDays([day("13:30")], rule), 1);
  assert.equal(countPayDays([day("17:30")], rule), 1);
  // Away (paused) time comes off too: 9-13 with 10 min away = 3 h 50 min -> not counted
  assert.equal(countPayDays([day("13:00", "2026-12-07", 600)], rule), 0);
  // Sundays never count, however long (6 Dec 2026 = Sunday)
  assert.equal(countPayDays([day("18:00", "2026-12-06")], rule), 0);
});

test("PF / ESI days: 5.5 h up to November 2026, 4 h from December 2026", () => {
  assert.deepEqual(["2025-10", "2025-12", "2026-01", "2026-09", "2026-10", "2026-11"].map(pfEsiMinFor), Array(6).fill(330));
  assert.deepEqual(["2026-12", "2027-01", "2027-10", "2027-11"].map(pfEsiMinFor), Array(4).fill(240));
  const day = (outTime: string, date = "2026-11-02") => calculateDay({ date, inTime: "09:00", outTime });
  const nov = pfEsiMinFor("2026-11");
  assert.equal(countPayDays([day("13:00")], nov), 0);
  assert.equal(countPayDays([day("14:59")], nov), 0);
  assert.equal(countPayDays([day("15:00")], nov), 1);
  assert.equal(countPayDays([day("13:00"), day("15:00", "2026-11-03"), day("14:00", "2026-11-04"), day("17:30", "2026-11-05")], nov), 2);
});

test("PF / ESI days: the older rule (0) still counts every completed Mon-Sat shift, for months frozen with it", () => {
  const short = calculateDay({ date: "2026-12-07", inTime: "09:00", outTime: "12:00" });
  assert.equal(countPayDays([short], 0), 1);
  assert.equal(countPayDays([short], pfEsiMinFor("2026-12")), 0);
});

test("PF / ESI amount uses the counted days: basic x days / days in month without Sundays", () => {
  // Nov 2026 has 25 days without Sundays; 20 counted days on ₹10,000 basic -> ₹8,000, ESI ₹60, PF ₹960
  const st = calculateStatutory("2026-11", 20, 10000);
  assert.deepEqual([st.daysInMonth, st.amount, st.esi, st.pf], [25, 8000, 60, 960]);
});

test("In time: up to 10 min after a slot counts as the slot, later goes to the next slot", () => {
  assert.deepEqual(["09:00", "09:05", "09:10", "09:11", "09:15", "09:29", "08:45", "07:05", "07:10", "09:40", "09:30", "08:20", "23:45"].map(adjustInTime),
    ["09:00", "09:00", "09:00", "09:30", "09:30", "09:30", "09:00", "07:00", "07:00", "09:30", "09:30", "08:30", "00:00"]);
});

test("Out time: always counts back to the slot it is in", () => {
  assert.deepEqual(["17:30", "17:45", "17:46", "17:59", "18:00", "16:10", "16:20", "15:05"].map(adjustOutTime),
    ["17:30", "17:30", "17:30", "17:30", "18:00", "16:00", "16:00", "15:00"]);
});

test("adjusted timings drive hours, Present and PF/ESI days on every date", () => {
  // 9:05 -> 9:00, 17:30: 8 h net -> 1P (was 7.92 h, short)
  const d = calculateDay({ date: "2026-11-02", inTime: "09:05", outTime: "17:30" });
  assert.equal(d.inUsed, "09:00");
  assert.equal(d.outUsed, "17:30");
  assert.equal(d.netMinutes, 480);
  assert.equal(d.presentDays, 1);
  // 9:00 - 17:45 -> Out 17:30: 8 h, not 8.25 h
  assert.equal(calculateDay({ date: "2026-11-02", inTime: "09:00", outTime: "17:45" }).netMinutes, 480);
  // 9:15 -> 9:30 and 17:50 -> 17:30: 7.5 h net, short day
  const late = calculateDay({ date: "2026-11-02", inTime: "09:15", outTime: "17:50" });
  assert.deepEqual([late.inUsed, late.outUsed, late.netMinutes, late.presentDays], ["09:30", "17:30", 450, 0]);
  // 8:45 -> 9:00, 17:30: 8 h -> 1P
  assert.equal(calculateDay({ date: "2026-11-02", inTime: "08:45", outTime: "17:30" }).presentDays, 1);
  // 23:45 in, 08:10 out next day -> 00:00 - 08:00
  const nightLate = calculateDay({ date: "2026-11-02", inTime: "23:45", outTime: "08:10" });
  assert.deepEqual([nightLate.inUsed, nightLate.outUsed, nightLate.netMinutes], ["00:00", "08:00", 450]);
  // 9:10 - 15:10 -> 9:00 - 15:00 = 5.5 h net: a PF/ESI day
  assert.equal(countPayDays([calculateDay({ date: "2026-11-02", inTime: "09:10", outTime: "15:10" })], pfEsiMinFor("2026-11")), 1);
  // Overnight still works: 21:05 - 05:40 -> 21:00 - 05:30
  const night = calculateDay({ date: "2026-11-02", inTime: "21:05", outTime: "05:40" });
  assert.equal(night.isOvernight, true);
  assert.equal(night.netMinutes, 480);
  // Earlier months use the same rounding
  const old = calculateDay({ date: "2026-10-30", inTime: "09:05", outTime: "17:30" });
  assert.equal(old.inUsed, "09:00");
  assert.equal(old.netMinutes, 480);
  assert.equal(old.presentDays, 1);
});

// ---------- Advance in monthly cuts, PL pay ----------
import { advanceSchedule } from "./advance-plan";
import { plDayRate } from "./payroll";

test("Advance: ₹5,000 at ₹1,000 a month is repaid in 5 months, last cut never more than due", () => {
  const s = advanceSchedule([{ month: "2026-12", amount: 5000, monthlyCut: 1000 }], new Map(), new Map(), "2027-06");
  assert.deepEqual(s.map((m) => [m.month, m.cut, m.dueAfter]), [["2026-12", 1000, 4000], ["2027-01", 1000, 3000], ["2027-02", 1000, 2000], ["2027-03", 1000, 1000], ["2027-04", 1000, 0]]);
  const odd = advanceSchedule([{ month: "2026-12", amount: 2500, monthlyCut: 1000 }], new Map(), new Map(), "2027-06");
  assert.deepEqual(odd.map((m) => m.cut), [1000, 1000, 500]);
});

test("Advance: old records (no monthly cut) are cut in full in their own month, as before", () => {
  const s = advanceSchedule([{ month: "2026-11", amount: 5000 }], new Map(), new Map(), "2027-02");
  assert.deepEqual(s.map((m) => [m.month, m.cut, m.dueAfter]), [["2026-11", 5000, 0]]);
});

test("Advance: an admin's cut for one month (skip, or more), a second advance, and a frozen month", () => {
  const given = [
    { month: "2026-12", amount: 5000, monthlyCut: 1000 },
    { month: "2027-02", amount: 2000, monthlyCut: 500 },
  ];
  const s = advanceSchedule(given, new Map([["2027-01", 0]]), new Map(), "2027-03");
  // Dec 1000 -> 4000; Jan skipped -> 4000; Feb +2000 = 6000, cut 500 -> 5500; Mar 500 -> 5000
  assert.deepEqual(s.map((m) => [m.month, m.cut, m.dueAfter]), [["2026-12", 1000, 4000], ["2027-01", 0, 4000], ["2027-02", 500, 5500], ["2027-03", 500, 5000]]);
  // A cut chosen above what is due is limited to what is due
  const big = advanceSchedule([{ month: "2026-12", amount: 3000, monthlyCut: 1000 }], new Map([["2026-12", 9000]]), new Map(), "2027-01");
  assert.deepEqual(big.map((m) => [m.cut, m.dueAfter]), [[3000, 0]]);
  // A frozen month keeps its cut even if the plan changed later
  const fr = advanceSchedule([{ month: "2026-12", amount: 5000, monthlyCut: 2000 }], new Map(), new Map([["2026-12", 1000]]), "2027-01");
  assert.deepEqual(fr.map((m) => [m.cut, m.dueAfter]), [[1000, 4000], [2000, 2000]]);
});

test("PL pay: one day of minimum wages, rounded off; 0 without basic pay", () => {
  // Dec 2026: 31 days, 4 Sundays -> 27 days; 12000 / 27 = 444.4 -> 444
  assert.equal(plDayRate("2026-12", 12000), 444);
  // Nov 2026: 30 - 5 Sundays = 25; 10000 / 25 = 400
  assert.equal(plDayRate("2026-11", 10000), 400);
  assert.equal(plDayRate("2026-12", 0), 0);
});

test("PF / ESI can be switched off: that deduction 0, the amount unchanged", () => {
  const on = calculateStatutory("2026-12", 20, 10000);
  const off = calculateStatutory("2026-12", 20, 10000, { pf: true, esi: false });
  assert.deepEqual([off.amount, off.pf, off.esi, off.netAmount], [on.amount, on.pf, 0, on.amount - on.pf]);
  const noPf = calculateStatutory("2026-12", 20, 10000, { pf: false, esi: true });
  assert.deepEqual([noPf.pf, noPf.esi], [0, on.esi]);
});

test("OT field: paid and in H, but never makes a day Present or a PF day", () => {
  // 9:00-16:30 = 7 h net + 1 h OT -> not Present, 8 h paid, all 8 h in H, still a PF day (7 h from In / Out)
  const short = calculateDay({ date: "2026-11-19", inTime: "09:00", outTime: "16:30", otMinutes: 60 });
  assert.deepEqual([short.presentDays, short.netMinutes, short.hMinutes, short.otMinutes], [0, 480, 480, 60]);
  assert.equal(countPayDays([short], pfEsiMinFor("2026-11")), 1);
  // 8 h + 2 h OT -> Present, H = 2 h
  const full = calculateDay({ date: "2026-11-17", inTime: "09:00", outTime: "17:30", otMinutes: 120 });
  assert.deepEqual([full.presentDays, full.netMinutes, full.hMinutes, full.overtimeMinutes], [1, 600, 120, 120]);
  // 3 h + 4 h OT: OT never counts toward the 5.5 h PF minimum
  const tiny = calculateDay({ date: "2026-11-10", inTime: "09:00", outTime: "12:00", otMinutes: 240 });
  assert.equal(countPayDays([tiny], pfEsiMinFor("2026-11")), 0);
  // no OT -> same result as before (no otMinutes key)
  assert.equal("otMinutes" in calculateDay({ date: "2026-11-02", inTime: "09:00", outTime: "17:30" }), false);
});
