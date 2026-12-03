/**
 * SF-FT02 W3 B3 (OWNER-CRM-W3-LOCAL-20261203): which payment block a printed invoice may carry.
 *
 * The DuitNow QR is STATIC (one QR for every invoice; the payer types the amount and reference), so a printed QR on an
 * invoice that is not payable invites a payment nobody is owed. Only an invoice that is open AND has a balance gets the
 * QR and the bank details; everything else gets no QR asset at all (no <img>, no preload, no CSS url()).
 *
 *   payable   -- issued / partially_paid with balance_due > 0: QR, bank, account name, payment reference.
 *   paid      -- status paid with balance_due <= 0: a "paid in full" panel, no payment instructions.
 *   cancelled -- status cancelled: a "cancelled, not payable" panel, no payment instructions.
 *   withheld  -- anything else (an unknown status, a paid invoice that still shows a balance, an open invoice with no
 *                balance, a balance that is not a number): fail closed -- no QR, only the generic "contact TERAS"
 *                fallback, so a data inconsistency can never print a payable-looking document.
 */
export type InvoicePaymentMode = "payable" | "paid" | "cancelled" | "withheld";

export function invoicePaymentMode(invoice: { status: unknown; balance_due: unknown }): InvoicePaymentMode {
  const balance = typeof invoice.balance_due === "number" || typeof invoice.balance_due === "string" ? Number(invoice.balance_due) : Number.NaN;
  if (invoice.status === "cancelled") return "cancelled";
  if (!Number.isFinite(balance)) return "withheld";
  if (invoice.status === "paid") return balance <= 0 ? "paid" : "withheld";
  if (invoice.status === "issued" || invoice.status === "partially_paid") return balance > 0 ? "payable" : "withheld";
  return "withheld";
}

/** The status sentence that replaces the "Payment is due by ..." term on an invoice that must not be paid. */
export const INVOICE_SETTLED_TERMS: Record<"paid" | "cancelled", string> = {
  paid: "This invoice has been paid in full. No further payment is required.",
  cancelled: "This invoice has been cancelled and is not payable. Do not make any payment against this invoice.",
};
