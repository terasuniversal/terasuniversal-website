import { COMPANY_DOCUMENT_CONFIG } from "./company";
import { DOCUMENT_QR_ASSETS, isDocumentQrAssetKey, type DocumentQrAssetKey } from "./qr-assets";

/**
 * SF-UX02 B2: the payment block of a payable invoice.
 *
 * v0 is the block every invoice printed before B2 (and every invoice issued while no Owner-attested settings version
 * exists, D-B2-3): DuitNow QR, bank label and account holder, no account number. It is stored as payment_block_snapshot
 * = {"v":0} for invoices issued after B2-M2 and as null for older invoices (N313-3); both render exactly the same.
 * v1 is frozen at issue by app.snapshot_invoice_issue from the active settings version: up to two accounts, each with
 * its full number, and the allow-listed QR for the Maybank account only.
 */
export const V0_PAYMENT_BLOCK = COMPANY_DOCUMENT_CONFIG.invoicePaymentQr;

export type BankCode = "maybank" | "cimb";
export const BANK_CODES: readonly BankCode[] = ["maybank", "cimb"];

export interface PaymentBlockQr {
  key: DocumentQrAssetKey;
  path: string;
  sha256: string;
}

export interface PaymentBlockAccount {
  bankCode: BankCode;
  bankLabel: string;
  accountHolder: string;
  accountNumber: string;
  qr: PaymentBlockQr | null;
}

export type PaymentBlock =
  | { version: 0 }
  | { version: 1; settingsVersionNo: number; accounts: PaymentBlockAccount[] }
  // A snapshot that does not match either shape: the invoice prints no payment details at all (fail closed).
  | { version: "invalid" };

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseAccount(raw: unknown): PaymentBlockAccount | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const bankCode = row.bank_code;
  if (bankCode !== "maybank" && bankCode !== "cimb") return null;
  if (!isNonEmptyString(row.bank_label) || !isNonEmptyString(row.account_holder)) return null;
  if (typeof row.account_number !== "string" || !/^\d{8,20}$/.test(row.account_number)) return null;
  let qr: PaymentBlockQr | null = null;
  if (row.qr !== null && row.qr !== undefined) {
    const q = row.qr as Record<string, unknown>;
    if (!q || typeof q !== "object" || !isDocumentQrAssetKey(q.key)) return null;
    const asset = DOCUMENT_QR_ASSETS[q.key];
    // The snapshot must name the allow-listed file exactly, and only for the bank it belongs to.
    if (q.path !== asset.path || q.sha256 !== asset.sha256 || asset.bankCode !== bankCode) return null;
    qr = { key: q.key, path: asset.path, sha256: asset.sha256 };
  }
  return { bankCode, bankLabel: row.bank_label.trim(), accountHolder: row.account_holder.trim(), accountNumber: row.account_number, qr };
}

/** Reads invoices.payment_block_snapshot. null (pre-B2) and {"v":0} are both v0 (N313-3). */
export function parsePaymentBlockSnapshot(raw: unknown): PaymentBlock {
  if (raw === null || raw === undefined) return { version: 0 };
  if (typeof raw !== "object" || Array.isArray(raw)) return { version: "invalid" };
  const snap = raw as Record<string, unknown>;
  if (snap.v === 0) return { version: 0 };
  if (snap.v !== 1 || !Number.isInteger(snap.version_no) || (snap.version_no as number) < 1 || !Array.isArray(snap.accounts)) {
    return { version: "invalid" };
  }
  if (snap.accounts.length < 1 || snap.accounts.length > 2) return { version: "invalid" };
  const accounts: PaymentBlockAccount[] = [];
  for (const entry of snap.accounts) {
    const account = parseAccount(entry);
    if (!account) return { version: "invalid" };
    accounts.push(account);
  }
  if (new Set(accounts.map((a) => a.bankCode)).size !== accounts.length) return { version: "invalid" };
  return { version: 1, settingsVersionNo: snap.version_no as number, accounts };
}

/** Last four digits only, for every screen and log outside the payable invoice itself (D-B2-4, AC-33). */
export function maskAccountNumber(accountNumber: string | null | undefined): string {
  const digits = (accountNumber ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "••••";
}

/** "Issued by" (D-B2-5, invoices only): the frozen name, or null when there is none to show. */
export function issuedByName(snapshot: string | null | undefined): string | null {
  const name = snapshot?.trim();
  return name ? name : null;
}
