import { test } from "node:test";
import assert from "node:assert/strict";
import { idProofText, readDispatch } from "./dispatch";

const ok = { vehicleNo: "rj 14-gb 1234", driverMobile: "+91 98290 12345" };

test("vehicle and mobile are required and tidied", () => {
  assert.deepEqual(Object.keys(readDispatch({}).errors), ["vehicleNo", "driverMobile"]);
  const r = readDispatch(ok);
  assert.deepEqual(r.errors, {});
  assert.equal(r.value.vehicleNo, "RJ14GB1234");
  assert.equal(r.value.driverMobile, "9829012345");
  assert.equal(readDispatch({ ...ok, vehicleNo: "22 BH 1234 AA" }).errors.vehicleNo, undefined);
  assert.ok(readDispatch({ ...ok, vehicleNo: "1234567" }).errors.vehicleNo);
  assert.ok(readDispatch({ ...ok, driverMobile: "12345" }).errors.driverMobile);
});

test("ID proof is optional, but needs both the type and the number", () => {
  assert.ok(readDispatch({ ...ok, idType: "Voter ID" }).errors.idNumber);
  assert.ok(readDispatch({ ...ok, idNumber: "ABC1234567" }).errors.idType);
  const other = readDispatch({ ...ok, idType: "Other", idNumber: "PAN ABCDE1234F" });
  assert.deepEqual(other.errors, {});
  assert.equal(idProofText(other.value), "ID: PAN ABCDE1234F");
  assert.deepEqual(readDispatch({ ...ok, idType: "Driving licence", idNumber: "rj14 20150012345" }).errors, {});
});

test("only the last 4 digits of an Aadhaar are kept", () => {
  const r = readDispatch({ ...ok, idType: "Aadhaar", idNumber: "1111 2222 3456" });
  assert.deepEqual(r.errors, {});
  assert.equal(r.value.idNumber, "3456");
  assert.equal(idProofText(r.value), "Aadhaar ending 3456");
  assert.ok(readDispatch({ ...ok, idType: "Aadhaar", idNumber: "12345" }).errors.idNumber);
});
