import {
  INVOICE_DEFAULT_PAYMENT_TERMS,
  INVOICE_DUE_DAYS,
  QUOTATION_DEFAULT_TERMS,
  QUOTATION_VALIDITY_DAYS,
} from "./document-defaults";
import { maskAccountNumber, type BankCode } from "../documents/payment-block";

/**
 * SF-UX02 B2: the defaults a new quotation, a quotation revision and a new invoice start with, from the active Document
 * Settings version (public.get_document_defaults). With no saved version the RPC returns the B1 constants byte for byte
 * (AC-24); B1_DOCUMENT_DEFAULTS is that same set, kept equal to the SQL literal by scripts/sfux02-b2-contract.mts.
 * No bank field is ever part of this shape.
 */
export interface DocumentDefaults {
  versionNo: number | null;
  quotationValidityDays: number;
  quotationDefaultTerms: string;
  invoiceDueDays: number;
  invoiceDefaultPaymentTerms: string;
}

export const B1_DOCUMENT_DEFAULTS: DocumentDefaults = {
  versionNo: null,
  quotationValidityDays: QUOTATION_VALIDITY_DAYS,
  quotationDefaultTerms: QUOTATION_DEFAULT_TERMS,
  invoiceDueDays: INVOICE_DUE_DAYS,
  invoiceDefaultPaymentTerms: INVOICE_DEFAULT_PAYMENT_TERMS,
};

interface DocumentDefaultsRow {
  version_no: number | null;
  quotation_validity_days: number;
  quotation_default_terms: string;
  invoice_due_days: number;
  invoice_default_payment_terms: string;
}

/** The subset of a Supabase client this loader uses (the project's server client is untyped; see CLAUDE.md §4). */
export interface DocumentDefaultsClient {
  rpc(fn: "get_document_defaults"): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

export function parseDocumentDefaults(data: unknown): DocumentDefaults | null {
  const row = (Array.isArray(data) ? data[0] : data) as Partial<DocumentDefaultsRow> | null | undefined;
  if (!row || typeof row !== "object") return null;
  const days = (value: unknown, max: number) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
  if (!days(row.quotation_validity_days, 365) || !days(row.invoice_due_days, 90)) return null;
  if (typeof row.quotation_default_terms !== "string" || typeof row.invoice_default_payment_terms !== "string") return null;
  if (row.version_no !== null && !(Number.isInteger(row.version_no) && (row.version_no as number) >= 1)) return null;
  return {
    versionNo: row.version_no ?? null,
    quotationValidityDays: row.quotation_validity_days as number,
    quotationDefaultTerms: row.quotation_default_terms,
    invoiceDueDays: row.invoice_due_days as number,
    invoiceDefaultPaymentTerms: row.invoice_default_payment_terms,
  };
}

/**
 * Reads the active defaults. A failed read is an error, not a silent fall-back to the B1 constants: once B2 is live a
 * fall-back would quietly ignore the Owner's settings (CLAUDE.md §20 rule 8). Only the error code is logged.
 */
export async function loadDocumentDefaults(supabase: DocumentDefaultsClient): Promise<DocumentDefaults> {
  const { data, error } = await supabase.rpc("get_document_defaults");
  if (error) {
    console.error("Document defaults read failed", { code: error.code ?? null });
    throw new Error("The document defaults could not be loaded. Reload the page and try again.");
  }
  const parsed = parseDocumentDefaults(data);
  if (!parsed) {
    console.error("Document defaults read failed", { code: "unexpected_shape" });
    throw new Error("The document defaults could not be loaded. Reload the page and try again.");
  }
  return parsed;
}

/**
 * A stored bank account WITHOUT its number: what the Document Settings page may hand to the browser (AC-33, N314-8).
 * The full number stays on the server; "keep current" re-uses it inside public.save_document_settings_version.
 */
export interface MaskedBankAccount {
  bankCode: BankCode;
  bankLabel: string;
  accountHolder: string;
  maskedNumber: string;
  showOnPayable: boolean;
  qrAccountAttested: boolean;
  hasQr: boolean;
}

export function maskBankAccounts(raw: unknown): MaskedBankAccount[] {
  if (!Array.isArray(raw)) return [];
  const out: MaskedBankAccount[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (row.bank_code !== "maybank" && row.bank_code !== "cimb") continue;
    out.push({
      bankCode: row.bank_code,
      bankLabel: typeof row.bank_label === "string" ? row.bank_label : "",
      accountHolder: typeof row.account_holder === "string" ? row.account_holder : "",
      maskedNumber: maskAccountNumber(typeof row.account_number === "string" ? row.account_number : ""),
      showOnPayable: row.show_on_payable === true,
      qrAccountAttested: row.qr_account_attested === true,
      hasQr: typeof row.qr_asset_key === "string" && row.qr_asset_key.length > 0,
    });
  }
  return out;
}
