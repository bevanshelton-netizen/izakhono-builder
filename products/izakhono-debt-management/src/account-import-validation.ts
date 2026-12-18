export interface AccountImportRow {
  rowNumber: number;
  creditorAccountRef: string;
  debtorReferenceToken: string;
  originalCreditor: string;
  currency: string;
  outstandingMinor: number;
  balanceAsOf: string;
  evidenceDocumentRef: string;
}
export interface AccountImportIssue {
  rowNumber: number;
  field: keyof AccountImportRow | "duplicate";
  code: string;
}
export interface AccountImportValidation {
  acceptedRows: number[];
  rejectedRows: number[];
  issues: AccountImportIssue[];
  createsAccounts: false;
  activatesCases: false;
}

/**
 * Validates already-parsed, minimised creditor import rows.
 * This pure validator does not parse arbitrary CSV, persist records, create cases,
 * decide legal enforceability, or authorise contact. Use opaque debtor tokens,
 * never national ID numbers, bank details, card data or free-text debtor notes.
 */
export function validateAccountImport(rows: AccountImportRow[]): AccountImportValidation {
  const issues: AccountImportIssue[] = [];
  const seen = new Set<string>();
  const acceptedRows: number[] = [];
  const rejectedRows: number[] = [];

  for (const row of rows) {
    const before = issues.length;
    const add = (field: AccountImportIssue["field"], code: string) =>
      issues.push({ rowNumber: row.rowNumber, field, code });

    if (!Number.isSafeInteger(row.rowNumber) || row.rowNumber < 1) add("rowNumber", "INVALID_ROW_NUMBER");
    const ref = row.creditorAccountRef.trim();
    if (!ref || ref.length > 100 || /[\r\n\u0000]/.test(ref)) add("creditorAccountRef", "INVALID_ACCOUNT_REFERENCE");
    const token = row.debtorReferenceToken.trim();
    if (!token || token.length > 128 || /[\r\n\u0000]/.test(token)) add("debtorReferenceToken", "INVALID_DEBTOR_TOKEN");
    const creditor = row.originalCreditor.trim();
    if (!creditor || creditor.length > 160 || /[\r\n\u0000]/.test(creditor)) add("originalCreditor", "INVALID_CREDITOR_NAME");
    if (!/^[A-Z]{3}$/.test(row.currency)) add("currency", "INVALID_CURRENCY_CODE");
    if (!Number.isSafeInteger(row.outstandingMinor) || row.outstandingMinor <= 0) add("outstandingMinor", "INVALID_OUTSTANDING_AMOUNT");
    if (!Number.isFinite(Date.parse(row.balanceAsOf))) add("balanceAsOf", "INVALID_BALANCE_DATE");
    const evidence = row.evidenceDocumentRef.trim();
    if (!evidence || evidence.length > 300 || /[\r\n\u0000]/.test(evidence)) add("evidenceDocumentRef", "EVIDENCE_REFERENCE_REQUIRED");

    const duplicateKey = ref.toLowerCase();
    if (ref && seen.has(duplicateKey)) add("duplicate", "DUPLICATE_CREDITOR_ACCOUNT_REFERENCE");
    if (ref) seen.add(duplicateKey);

    if (issues.length === before) acceptedRows.push(row.rowNumber);
    else rejectedRows.push(row.rowNumber);
  }

  return { acceptedRows, rejectedRows, issues, createsAccounts: false, activatesCases: false };
}
