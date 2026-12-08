import { malaysiaTodayIso } from "../date-time";

// SF-UX02 B1 (OWNER-CRM-SFUX02-B-DECISIONS-20261207). Staff-supplied texts, verbatim (REQ-04 / REQ-05).
// N234-2: the invoice default is the REQ-05 paragraph ONLY. Payment-details lines never appear here, in tests or in
// fixtures; they belong to the Owner-controlled Document Settings of Phase B2 (D-B-7).

/** D-B-1: the default T&C of a NEW quotation (existing quotations and revisions keep their own terms). */
export const QUOTATION_DEFAULT_TERMS = [
  "TERMS & CONDITIONS:",
  "",
  "1. This quotation is valid for 30 days from the date of issue.",
  "2. Full payment must be made before the commencement of the training.",
  "3. Registration is confirmed only upon receipt of full payment.",
  "4. Teras Universal Sdn. Bhd. reserves the right to amend the training schedule if necessary due to unforeseen circumstances.",
].join("\n");

/**
 * D-B-5: the payment terms a new invoice starts with. The same literal is written by
 * public.create_invoice_from_quotation_unguarded (migration 20261207100000); scripts/sfux02-b1-contract.mts keeps the two equal.
 */
export const INVOICE_DEFAULT_PAYMENT_TERMS =
  "Payment must be made within 7 days from the invoice date or before the commencement of the training, whichever is earlier. Kindly state the Invoice Number as the payment reference. Registration will only be confirmed upon receipt of full payment. Thank you for choosing Teras Universal Sdn. Bhd.";

/** D-B-2: a new quotation (and a revision) is valid for 30 days from its MYT issue date. */
export const QUOTATION_VALIDITY_DAYS = 30;
/** D-B-4: an invoice is due 7 days after its MYT invoice date; staff shorten it by hand when training starts earlier. */
export const INVOICE_DUE_DAYS = 7;

/** Calendar arithmetic on "YYYY-MM-DD"; returns "" for anything that is not a real date, so a half-typed input stays untouched. */
export function addDaysIso(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** SF-UX02 B2: `days` comes from the active Document Settings version (lib/sales/document-settings.ts). */
export function defaultQuotationValidUntil(now: Date = new Date(), days: number = QUOTATION_VALIDITY_DAYS): string {
  return addDaysIso(malaysiaTodayIso(now), days);
}

export function dueDateForInvoiceDate(invoiceDate: string, days: number = INVOICE_DUE_DAYS): string {
  return addDaysIso(invoiceDate, days);
}

/** D-B-12 / D-B-17: the frozen creator name, or null when there is none to show (no snapshot, or a blank one). */
export function preparedByName(snapshot: string | null | undefined): string | null {
  const name = snapshot?.trim();
  return name ? name : null;
}

/**
 * D-B-14 / D-B-15: appends "Prepared by: <name>" to a document's terms block. With no snapshot the input is returned
 * unchanged (same value, same type), so every document created before B1-M2 renders byte for byte as before.
 */
export function withPreparedBy<T extends string | null>(text: T, snapshot: string | null | undefined): T | string {
  const name = preparedByName(snapshot);
  if (!name) return text;
  const line = `Prepared by: ${name}`;
  return text && text.trim() ? `${text}\n\n${line}` : line;
}
