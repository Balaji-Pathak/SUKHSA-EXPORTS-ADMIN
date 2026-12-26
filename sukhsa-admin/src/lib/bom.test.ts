import { test } from "node:test";
import assert from "node:assert/strict";
import { bomKey, bomWeight, cellNumber, cellText, parseBomRows } from "./bom";

const HEAD = ["Sr.No.", "Part's Name", "Size", "Qty per piece", "WEIGHT", "Finished qty", "Unfinished qty", "Comments"];

test("cells: Excel's date for 1/4, '2pc', letter O weight", () => {
  assert.equal(cellText(new Date(Date.UTC(2026, 3, 1))), "1/4");
  assert.deepEqual(cellNumber("2pc"), { value: 2, bad: false });
  assert.deepEqual(cellNumber("O.970"), { value: 0.97, bad: false });
  assert.deepEqual(cellNumber("abc"), { value: null, bad: true });
  assert.deepEqual(cellNumber(null), { value: null, bad: false });
  assert.equal(cellText({ richText: [{ text: "TAPA " }, { text: "PLANE" }] }), "TAPA PLANE");
});

test("BOM sheet: heading rows, single-row BOMs, rows without Sr.No., old parts", () => {
  const rows = [
    ["Plan"],
    HEAD,
    [1, "FRAME"],
    [1, "CHANNEL  LEG", "100x50x970", 3, 23.265],
    [1, "ANGLE", "45x3x540", 3, 2.945],
    [2, "FABA NEW", "480X150", 3, 3.99],
    [3, "TAPA (side cover)", "1.25 m.m."],
    [3, "TAPA RIVIT", "MS Rivit 14 NO.", 10, 0.07],
    [],
    [5, "GARD NEW", "710x150", 1, 1.316],
    [null, "GARD OLD", "710X120", 1, 1.072],
    [10, "CROSS PATTY (pressure strip)"],
    [10, "NUT  1/4", new Date(Date.UTC(2026, 3, 1)), 1, 0.004],
    [19, "PULLY", null, 1],
    [19, "BUSH SMALL", "BORE 45/48", "2pc", 2.133],
    [26, "RUBBER SHEET"],
  ];
  const r = parseBomRows(rows, "EXP PART");
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(
    r.boms.map((b) => [b.no, b.name, b.note, b.parts.length]),
    [
      [1, "FRAME", null, 2],
      [2, "FABA NEW", null, 1],
      [3, "TAPA (side cover)", "1.25 m.m.", 1],
      [5, "GARD NEW", null, 2],
      [10, "CROSS PATTY (pressure strip)", null, 1],
      [19, "PULLY", null, 1],
      [26, "RUBBER SHEET", null, 1],
    ],
  );
  const frame = r.boms[0];
  assert.equal(frame.parts[0].name, "CHANNEL LEG");
  assert.equal(frame.parts[0].row, 4);
  assert.equal(bomWeight(frame.parts), 26.21);
  const gard = r.boms[3];
  assert.deepEqual(gard.parts.map((p) => p.status), ["active", "old"]);
  assert.equal(bomWeight(gard.parts), 1.316);
  assert.equal(r.boms[4].parts[0].size, "1/4");
  assert.equal(r.boms[5].parts[0].qty, 2);
});

test("BOM sheet: no header, bad numbers, duplicate names", () => {
  assert.equal(parseBomRows([["a", "b"]], "X").boms.length, 0);
  const r = parseBomRows([HEAD, [1, "HOPPER", "x", "abc", 1], [2, "Hopper"], [2, "X", null, 1, 1]], "S");
  assert.equal(r.boms[0].parts[0].qty, null);
  assert.ok(r.warnings.some((w) => w.includes("qty")));
  assert.equal(r.boms[1].name, "Hopper (2)");
  assert.equal(bomKey(" Tapa  (side cover) "), "TAPA SIDE COVER");
});
