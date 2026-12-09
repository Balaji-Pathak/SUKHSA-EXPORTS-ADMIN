import { test } from "node:test";
import assert from "node:assert/strict";
import { parseUom, productKey, qtyProblem, stockForCategoryName } from "./catalog";

test("duplicate key: case, spaces and * / x don't make a new product", () => {
  assert.equal(productKey("ANGLE 32*14G"), productKey("Angle 32x14G"));
  assert.equal(productKey("ANGLE40*14G"), productKey("Angle 40x14G"));
  assert.equal(productKey("30 BT RED EMERY STONE"), productKey("30 bt  red emery stone"));
  assert.notEqual(productKey("Flat 32x4"), productKey("Flat 32x4MM"));
  assert.notEqual(productKey("Round 12"), productKey("Round 16"));
});

test("sheet categories: goods keep stock, services & non-inventory don't", () => {
  assert.deepEqual(
    ["Raw Material", "Semi-Finished", "Finished Goods", "Paint", "Services & Non-Inventory", "Non Inventory", "Services"].map(stockForCategoryName),
    [true, true, true, true, false, false, false],
  );
});

test("units from the sheet and common spellings", () => {
  assert.deepEqual(["PCS", "KGS", "Units", "PRS", "kg", "Pcs.", "pairs", "metre", "xyz"].map(parseUom), ["PCS", "KGS", "UNITS", "PRS", "KGS", "PCS", "PRS", "MTR", null]);
});

test("stock quantities: plain numbers above 0, at most 3 decimals", () => {
  assert.equal(qtyProblem(14), null);
  assert.equal(qtyProblem(12.5), null);
  assert.match(qtyProblem(0) ?? "", /above 0/);
  assert.match(qtyProblem(-5) ?? "", /above 0/);
  assert.match(qtyProblem(1.2345) ?? "", /3 decimal/);
});
