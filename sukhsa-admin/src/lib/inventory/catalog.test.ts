import { test } from "node:test";
import assert from "node:assert/strict";
import { isStocked, parseUom, productKey, qtyProblem, typeForCategoryName, typeForProduct } from "./catalog";

test("duplicate key: case, spaces and * / x don't make a new product", () => {
  assert.equal(productKey("ANGLE 32*14G"), productKey("Angle 32x14G"));
  assert.equal(productKey("ANGLE40*14G"), productKey("Angle 40x14G"));
  assert.equal(productKey("30 BT RED EMERY STONE"), productKey("30 bt  red emery stone"));
  assert.notEqual(productKey("Flat 32x4"), productKey("Flat 32x4MM"));
  assert.notEqual(productKey("Round 12"), productKey("Round 16"));
});

test("sheet categories map to product types", () => {
  assert.equal(typeForCategoryName("Raw Material"), "raw_material");
  assert.equal(typeForCategoryName("Semi-Finished"), "semi_finished");
  assert.equal(typeForCategoryName("Finished Goods"), "finished_good");
  assert.equal(typeForCategoryName("Paint"), "raw_material");
  assert.equal(typeForCategoryName("Services & Non-Inventory"), "non_inventory");
});

test("services vs non-inventory items inside the mixed category", () => {
  assert.equal(typeForProduct("non_inventory", "Delivery Fee (Self-order)"), "service");
  assert.equal(typeForProduct("non_inventory", "Deposit"), "non_inventory");
  assert.equal(typeForProduct("non_inventory", "Settle Due"), "non_inventory");
  assert.equal(typeForProduct("raw_material", "Delivery pipe"), "raw_material");
});

test("only goods keep stock", () => {
  assert.deepEqual(["raw_material", "semi_finished", "finished_good", "service", "non_inventory"].map((t) => isStocked(t as never)), [true, true, true, false, false]);
});

test("units from the sheet and common spellings", () => {
  assert.deepEqual(["PCS", "KGS", "Units", "PRS", "kg", "Pcs.", "pairs", "metre", "xyz"].map(parseUom), ["PCS", "KGS", "UNITS", "PRS", "KGS", "PCS", "PRS", "MTR", null]);
});

test("stock quantities: whole numbers for pieces, 3 decimals for kilograms", () => {
  assert.equal(qtyProblem(12, "PCS"), null);
  assert.match(qtyProblem(1.5, "PCS") ?? "", /whole numbers/);
  assert.equal(qtyProblem(12.345, "KGS"), null);
  assert.match(qtyProblem(1.2345, "KGS") ?? "", /3 decimal/);
});
