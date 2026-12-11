// SF-UX02 Q0 (C524-1): quotations are searched on their own snapshot columns, never through sales_opportunities, so
// Finance gets no contact-name oracle over opportunities that have no quotation.
const QUOTATION_SEARCH_FIELDS = ["quotation_no", "customer_company_name", "customer_contact_name"] as const;
const INVOICE_SEARCH_FIELDS = [
  "invoice_no",
  "billing_name",
  "billing_company",
  "customer_company_name",
  "customer_contact_name",
  "quotation_number_snapshot",
] as const;

/** Build a safe PostgREST OR filter from already-sanitized free text. */
function ilikeFilters(fields: readonly string[], term: string): string[] {
  return fields.map((field) => `${field}.ilike.%${term}%`);
}

export function buildQuotationSearchFilter(term: string): string {
  return ilikeFilters(QUOTATION_SEARCH_FIELDS, term).join(",");
}

export function buildInvoiceSearchFilter(term: string): string {
  return ilikeFilters(INVOICE_SEARCH_FIELDS, term).join(",");
}
