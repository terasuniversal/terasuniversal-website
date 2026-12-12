// SF-FT02 W2: fixed messages for the errors the quotation RPCs raise. The database text is never shown
// (CLAUDE.md section 15): an unknown error gets the generic message. Plain JS (like malaysia-datetime-local.js)
// so both quotation-workflow.ts and quotation-revision.ts can import it at runtime under node's type stripping,
// which cannot resolve an extensionless import of a sibling .ts file.

export const QUOTATION_EXPIRED_ACCEPT_MESSAGE =
  "This quotation has expired and cannot be accepted. Create a revision, update its validity date, and send it to the client again.";

export const QUOTATION_RPC_GENERIC_MESSAGE = "The quotation could not be saved. Reload the page and try again.";

/** @type {Readonly<Record<string, string>>} */
const QUOTATION_RPC_MESSAGES = Object.freeze({
  forbidden: "You do not have permission to change quotations.",
  quotation_expired: QUOTATION_EXPIRED_ACCEPT_MESSAGE,
  quotation_not_draft: "Only draft quotations can be edited. Create a revision instead.",
  quotation_items_not_draft: "Only draft quotations can be edited. Create a revision instead.",
  quotation_stale: "Someone else changed this quotation after you opened it. Reload the page and review it before saving again.",
  quotation_items_total_mismatch: "The line items do not add up to the quotation subtotal. Reload the quotation and review it; if it persists, create a revision.",
  quotation_not_found: "This quotation could not be found. Reload the page and try again.",
  opportunity_not_found: "Opportunity not found.",
  opportunity_resolved: "This opportunity is already resolved, so a new quotation cannot be created for it.",
  quotation_opportunity_changed: "The opportunity of this quotation changed while you were working on it. Reload the page.",
  quotation_family_opportunity_mismatch: "The revisions of this quotation belong to different opportunities. Contact an administrator.",
  invalid_transition: "This quotation is no longer in a state that allows this action. Reload the page.",
  idempotency_key_reused: "This form was already used for a different request. Reload the page and try again.",
  request_in_progress: "This request is still being processed. Wait a moment, then reload the page.",
  "totals_invalid:negative_line": "A line discount cannot be larger than the line amount.",
  "totals_invalid:discount_exceeds_subtotal": "Discount cannot exceed the quotation amount.",
  "totals_invalid:out_of_range": "The quotation amount is too large.",
  invalid_input: "Some quotation values are not valid. Check them (amounts take at most 2 decimal places) and try again.",
  // SF-UX02 M-C1 void_quotation
  cancellation_reason_required: "Give a reason of 10 to 500 characters.",
  already_cancelled: "This quotation is already voided. Reload the page.",
  use_void_and_revise: "An accepted quotation cannot be voided here. An administrator must void its invoice and revise it.",
  // SF-UX02 C3 create_quotation_revision after void & revise
  quotation_revision_exists: "A revision of this quotation already exists. Open the latest revision instead.",
  // SF-UX02 Q1 create_finance_quotation_intake / is_quotable_opportunity. Input errors only; 'forbidden' and 42501
  // keep the permission message above and are never shown as an input problem (N534-2).
  "invalid_input:customer": "Check the customer details: a contact name, and a valid email or phone number, are required.",
  "invalid_input:company": "The selected company no longer exists. Search for it again or enter a new company name.",
  "invalid_input:title": "Give the opportunity a title of up to 200 characters.",
  "invalid_input:override_reason": "Give a reason of 10 to 500 characters.",
  "invalid_input:header": "Some quotation values are not valid. Reload the page and try again.",
  "invalid_input:opportunity": "Choose an opportunity first.",
  open_opportunity_exists: "This customer already has an open opportunity.",
  opportunity_not_quotable: "This opportunity is not open for a new quotation. Choose an open opportunity.",
});

/**
 * @param {{ code?: string | null; message?: string | null } | null | undefined} error
 * @returns {string}
 */
export function quotationRpcErrorMessage(error) {
  const text = (error?.message ?? "").trim();
  if (Object.hasOwn(QUOTATION_RPC_MESSAGES, text)) return QUOTATION_RPC_MESSAGES[text];
  const key = text.split(":")[0].trim();
  if (Object.hasOwn(QUOTATION_RPC_MESSAGES, key)) return QUOTATION_RPC_MESSAGES[key];
  if (error?.code === "42501") return QUOTATION_RPC_MESSAGES.forbidden;
  return QUOTATION_RPC_GENERIC_MESSAGE;
}
