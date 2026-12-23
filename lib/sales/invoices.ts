/**
 * Invoice Module V1 -- types and display constants only. Money math
 * (round2/computeLineTotal/computeQuotationTotals) lives in lib/sales/crm.ts
 * and is imported directly by callers that need it -- not duplicated here,
 * per the explicit instruction to reuse the exact quotation money
 * convention end-to-end so quotation and invoice can never drift.
 */
import { malaysiaTodayIso } from "../date-time";

export type InvoiceStatus = "draft" | "issued" | "partially_paid" | "paid" | "cancelled";

export const INVOICE_STATUS_ORDER: InvoiceStatus[] = ["draft", "issued", "partially_paid", "paid", "cancelled"];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  partially_paid: "Partially Paid",
  paid: "Paid",
  cancelled: "Cancelled",
};

/** Full vocabulary the invoice_payments table supports (sized for Phase 2 ToyyibPay). */
export type InvoicePaymentProvider = "cash" | "bank_transfer" | "cheque" | "toyyibpay" | "other";

/** V1 only offers these through record_manual_payment() -- 'toyyibpay' is Phase 2. */
export const MANUAL_PAYMENT_PROVIDERS: Exclude<InvoicePaymentProvider, "toyyibpay">[] = ["cash", "bank_transfer", "cheque", "other"];

export const PAYMENT_PROVIDER_LABELS: Record<InvoicePaymentProvider, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  cheque: "Cheque",
  toyyibpay: "ToyyibPay",
  other: "Other",
};

export type InvoicePaymentStatus = "pending" | "successful" | "failed" | "cancelled" | "refunded" | "superseded";

export type InvoiceItemUnit = "pax" | "session" | "day" | "lot" | "unit";

/** Row shape of public.invoices. */
export interface InvoiceRow {
  id: string;
  invoice_no: string;
  quotation_id: string;
  quotation_number_snapshot: string | null;
  opportunity_id: string;
  company_id: string | null;
  customer_company_name: string | null;
  customer_contact_name: string | null;
  customer_registration_no: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  training_service_address_snapshot: string | null;
  billing_name: string;
  billing_company: string | null;
  billing_registration_no: string | null;
  billing_address: string | null;
  billing_email: string | null;
  billing_phone: string | null;
  invoice_date: string;
  due_date: string;
  currency: string;
  subtotal: number;
  discount_amount: number;
  taxable_amount: number;
  tax_rate: number;
  tax_amount: number;
  sst_applicable: boolean | null;
  tax_label_snapshot: string | null;
  tax_basis_snapshot: string | null;
  sst_registration_number_snapshot: string | null;
  sst_effective_date_snapshot: string | null;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  status: InvoiceStatus;
  notes: string | null;
  payment_terms: string | null;
  issued_at: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  /** SF-UX02 M-C2: why the invoice was voided (10..500, set only by cancel_invoice); null on invoices voided before M-C2. */
  cancellation_reason?: string | null;
  /** SF-UX02 M-C2: profile id of the staff member who voided it. */
  cancelled_by?: string | null;
  /** SF-UX02 M-C3a: the invoice this one replaces after a void & revise; written only by create_invoice_from_quotation. */
  replaces_invoice_id?: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  /** SF-UX02 B1-M2: creator name frozen at insert; null/absent = no "Prepared by" line (D-B-15). */
  prepared_by_name_snapshot?: string | null;
  /** SF-UX02 B2-M2: frozen at issue by app.snapshot_invoice_issue; all null on drafts and pre-B2 invoices. */
  document_settings_version_id?: string | null;
  /** {"v":1,...} | {"v":0} | null; read only through lib/documents/payment-block.ts parsePaymentBlockSnapshot. */
  payment_block_snapshot?: unknown;
  /** SF-UX02 D1 M-D1c: {"v":1,"commitments":[...]} | {"v":0} | null (drafts, pre-D1); read only through lib/sales/sponsorships.ts. */
  sponsorship_snapshot?: unknown;
  issued_by?: string | null;
  issued_by_name_snapshot?: string | null;
  updated_by: string | null;
}

/** Row shape of public.invoice_items. */
export interface InvoiceItemRow {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit: InvoiceItemUnit;
  unit_price: number;
  discount: number;
  line_total: number;
  sort_order: number;
  source_quotation_item_id: string | null;
  course_id_snapshot: string | null;
  course_name_snapshot: string | null;
  hrdf_claim: boolean | null;
  package_includes_snapshot: Array<Record<string, unknown>>;
}

/** Row shape of public.invoice_payments. */
export interface InvoicePaymentRow {
  id: string;
  invoice_id: string;
  payment_provider: InvoicePaymentProvider;
  payment_method: string | null;
  amount: number;
  currency: string;
  status: InvoicePaymentStatus;
  provider_bill_code: string | null;
  provider_transaction_id: string | null;
  provider_reference: string | null;
  payment_reference: string | null;
  payment_source: "customer" | "hrdf" | null;
  hrdf_claim_id: string | null;
  notes: string | null;
  /** Nullable since Phase 2A: means "the payment actually succeeded" -- a pending ToyyibPay attempt has none yet. */
  paid_at: string | null;
  verified_at: string | null;
  /** Phase 2B: the ToyyibPay-hosted payment page URL for a pending attempt. */
  payment_url: string | null;
  /** Phase 2A: provider-confirmed amount, set only on successful finalization -- distinct from `amount` (the requested amount). */
  verified_amount: number | null;
  /** Phase 2A: set only when TERAS actually received a ToyyibPay callback POST -- never Get Bill Transactions/reconciliation. */
  callback_received_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export type ReceiptStatus = "issued" | "refunded" | "voided";

export interface ReceiptRow {
  id: string;
  receipt_no: string;
  invoice_id: string;
  invoice_payment_id: string;
  receipt_date: string;
  currency: string;
  amount_received: number;
  payment_provider_snapshot: string | null;
  payment_method_snapshot: string | null;
  payment_source_snapshot: "customer" | "hrdf" | null;
  payment_reference_snapshot: string | null;
  provider_reference_snapshot: string | null;
  invoice_number_snapshot: string;
  customer_name_snapshot: string | null;
  customer_company_snapshot: string | null;
  customer_registration_no_snapshot: string | null;
  customer_email_snapshot: string | null;
  invoice_grand_total_snapshot: number;
  amount_paid_after_snapshot: number;
  balance_after_snapshot: number;
  notes: string | null;
  status: ReceiptStatus;
  issued_at: string;
  refunded_at: string | null;
  voided_at: string | null;
  created_by: string | null;
  /** SF-UX02 B1-M2: creator name frozen at insert; null/absent = no "Prepared by" line (D-B-15). */
  prepared_by_name_snapshot?: string | null;
  created_at: string;
}

/**
 * Overdue is derived, never stored (architecture audit section J/5) -- a
 * cancelled or fully-paid invoice is never overdue regardless of due_date,
 * and a stale due_date with zero balance isn't overdue either.
 */
export function isInvoiceOverdue(invoice: Pick<InvoiceRow, "status" | "due_date" | "balance_due">, now: Date = new Date()): boolean {
  if (invoice.status === "cancelled" || invoice.status === "paid") return false;
  if (invoice.balance_due <= 0) return false;
  // SF-FT02 W3 B4: compare calendar dates in Malaysia. The former local-midnight Date compare ran in the server's (UTC)
  // day, so an invoice became overdue up to 8 hours late; due_date is a date-only "YYYY-MM-DD", so string order is date order.
  return String(invoice.due_date).slice(0, 10) < malaysiaTodayIso(now);
}

/** What the status Badge should actually show -- "overdue" is a display-time overlay on issued/partially_paid, never a 6th stored status value. */
export function effectiveInvoiceStatus(invoice: Pick<InvoiceRow, "status" | "due_date" | "balance_due">, now: Date = new Date()): string {
  return isInvoiceOverdue(invoice, now) ? "overdue" : invoice.status;
}
