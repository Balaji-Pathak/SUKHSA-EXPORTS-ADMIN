import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingPieces, piecesFromDescription, progressOf, resolveProgress } from "./work-progress";

test("allotted pieces are read from the description", () => {
  assert.equal(piecesFromDescription("Manufacturing chakki 20 pieces"), 20);
  assert.equal(piecesFromDescription("Cutting Loha – 10 Pieces"), 10);
  assert.equal(piecesFromDescription("30 pcs glass"), 30);
  assert.equal(piecesFromDescription("1,200 pc"), 1200);
  assert.equal(piecesFromDescription("Cutting loha 0 lices"), null);
  assert.equal(piecesFromDescription("Clean machine 3"), null);
});

test("partially done: pieces compared with the allotted total", () => {
  assert.deepEqual(resolveProgress("partial", 12, 20), { ok: true, progress: "partial", completedPieces: 12, autoDone: false });
  assert.equal(pendingPieces(12, 20), 8);
  const over = resolveProgress("partial", 25, 20);
  assert.equal(over.ok, false);
  assert.match(!over.ok ? over.error : "", /can't be more than the 20 allotted/);
  // full quantity -> Done
  assert.deepEqual(resolveProgress("partial", 20, 20), { ok: true, progress: "done", completedPieces: 20, autoDone: true });
  // needs a total, and more than 0
  assert.equal(resolveProgress("partial", 5, null).ok, false);
  assert.equal(resolveProgress("partial", 0, 20).ok, false);
  assert.equal(resolveProgress("partial", 2.5, 20).ok, false);
});

test("not started = 0 pieces; done = all pieces", () => {
  assert.deepEqual(resolveProgress("not_started", 7, 20), { ok: true, progress: "not_started", completedPieces: 0, autoDone: false });
  assert.deepEqual(resolveProgress("done", 3, 20), { ok: true, progress: "done", completedPieces: 20, autoDone: false });
  assert.deepEqual(resolveProgress("done", 0, null), { ok: true, progress: "done", completedPieces: 0, autoDone: false });
  assert.equal(resolveProgress("done", 0, 0).ok, false);
});

test("older records: completion worked out from status", () => {
  assert.equal(progressOf({ status: "done" }), "done");
  assert.equal(progressOf({ status: "planned" }), "not_started");
  assert.equal(progressOf({ status: "planned", completedPieces: 4 }), "partial");
});
