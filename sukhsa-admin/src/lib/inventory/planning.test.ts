import { test } from "node:test";
import assert from "node:assert/strict";
import { levelsProblem, stockEffect, stockStatus } from "./catalog";
import { canPromise, planDispatch, planSupply, suggestedOrder } from "./planning";

const today = "2026-12-11";

test("order bigger than stock: shortage, arrival and earliest dispatch (20 in stock, 30 ordered, 15 days)", () => {
  const p = planSupply({ required: 30, stock: 20, leadTimeDays: 15, today });
  assert.deepEqual(p, { status: "waiting", available: 20, shortage: 10, toOrder: 10, arrival: "2026-12-26", earliestDispatch: "2026-12-26" });
  assert.equal(canPromise(p, "2026-12-25"), false);
  assert.equal(canPromise(p, "2026-12-26"), true);
});

test("enough stock goes out today; no lead time means no promise", () => {
  assert.equal(planSupply({ required: 20, stock: 20, leadTimeDays: null, today }).earliestDispatch, today);
  const p = planSupply({ required: 21, stock: 20, leadTimeDays: null, today });
  assert.equal(p.status, "unknown");
  assert.equal(canPromise(p, "2030-01-01"), false);
});

test("reserved and incoming stock (for later: purchase orders)", () => {
  const p = planSupply({ required: 30, stock: 20, reserved: 5, incoming: [{ qty: 15, date: "2026-12-14" }], leadTimeDays: 15, today });
  assert.deepEqual([p.shortage, p.toOrder, p.earliestDispatch], [15, 0, "2026-12-14"]);
  const late = planSupply({ required: 30, stock: 20, incoming: [{ qty: 10, date: "2026-12-01" }], leadTimeDays: 15, today });
  assert.equal(late.earliestDispatch, today);
});

test("a whole order waits for its slowest product", () => {
  const a = planSupply({ required: 1, stock: 5, leadTimeDays: 3, today });
  const b = planSupply({ required: 9, stock: 5, leadTimeDays: 3, today });
  assert.equal(planDispatch([a, b]), "2026-12-14");
  assert.equal(planDispatch([a, planSupply({ required: 9, stock: 5, leadTimeDays: null, today })]), null);
});

test("rejected goods never add to the available stock", () => {
  assert.equal(stockEffect({ kind: "in", qty: 5 }), 5);
  assert.equal(stockEffect({ kind: "out", qty: 5 }), -5);
  assert.equal(stockEffect({ kind: "rejected", direction: "in", qty: 5 }), 0);
  assert.equal(stockEffect({ kind: "rejected", direction: "out", qty: 5 }), -5);
});

test("stock status with minimum 10, maximum 50, critical 5", () => {
  const at = (stockQty: number) => stockStatus({ stockQty, minStock: 10, maxStock: 50, criticalStock: 5 });
  assert.deepEqual([0, 4, 5, 9, 10, 50, 51].map(at), ["critical", "critical", "low", "low", "ok", "ok", "over"]);
  assert.equal(stockStatus({ stockQty: 0, minStock: null, maxStock: null, criticalStock: null }), "out");
  assert.equal(stockStatus({ stockQty: 3, minStock: null, maxStock: null, criticalStock: null }), "unset");
});

test("levels must be in order; suggested order fills to the maximum", () => {
  assert.equal(levelsProblem({ minStock: 10, maxStock: 50, criticalStock: 5 }), null);
  assert.match(levelsProblem({ minStock: 10, maxStock: 50, criticalStock: 11 }) ?? "", /Critical/);
  assert.match(levelsProblem({ minStock: 60, maxStock: 50, criticalStock: null }) ?? "", /Minimum/);
  assert.equal(suggestedOrder({ stockQty: 4, minStock: 10, maxStock: 50 }), 46);
  assert.equal(suggestedOrder({ stockQty: 4, minStock: 10, maxStock: null }), 6);
});
