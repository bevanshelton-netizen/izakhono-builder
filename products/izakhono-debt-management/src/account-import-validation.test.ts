import { strict as assert } from "node:assert";
import { validateAccountImport, type AccountImportRow } from "./account-import-validation";

const valid: AccountImportRow = {
  rowNumber: 2,
  creditorAccountRef: "EDU-2026-001",
  debtorReferenceToken: "opaque-token-001",
  originalCreditor: "Example Training Institute",
  currency: "ZAR",
  outstandingMinor: 125000,
  balanceAsOf: "2026-12-01T00:00:00Z",
  evidenceDocumentRef: "vault://synthetic/evidence-001",
};
const one = validateAccountImport([valid]);
assert.deepEqual(one.acceptedRows, [2]);
assert.deepEqual(one.rejectedRows, []);
assert.equal(one.createsAccounts, false);
assert.equal(one.activatesCases, false);

const duplicate = validateAccountImport([valid, { ...valid, rowNumber: 3 }]);
assert.deepEqual(duplicate.acceptedRows, [2]);
assert.deepEqual(duplicate.rejectedRows, [3]);
assert.equal(duplicate.issues[0].code, "DUPLICATE_CREDITOR_ACCOUNT_REFERENCE");

const invalid = validateAccountImport([{
  ...valid, rowNumber: 4, creditorAccountRef: " ", debtorReferenceToken: "",
  originalCreditor: "x\nInjected", currency: "R", outstandingMinor: -1,
  balanceAsOf: "not-a-date", evidenceDocumentRef: "",
}]);
assert.deepEqual(invalid.rejectedRows, [4]);
assert.equal(invalid.issues.length, 7);
assert.deepEqual(validateAccountImport([]), {
  acceptedRows: [], rejectedRows: [], issues: [], createsAccounts: false, activatesCases: false,
});
const unsafeNumber = validateAccountImport([{ ...valid, rowNumber: 5, outstandingMinor: Number.MAX_SAFE_INTEGER + 1 }]);
assert.equal(unsafeNumber.issues[0].code, "INVALID_OUTSTANDING_AMOUNT");
console.log("account-import-validation: 11 assertions passed");
