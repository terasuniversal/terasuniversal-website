import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildInvoiceSearchFilter, buildQuotationSearchFilter } from "../lib/sales/search.ts";

const quotationFilter = buildQuotationSearchFilter("QA Company");
for (const field of ["quotation_no", "customer_company_name", "customer_contact_name"]) {
  assert.match(quotationFilter, new RegExp(`${field}\\.ilike\\.%QA Company%`));
}
// SF-UX02 Q0 (C524-1): no opportunity lookup feeds the quotation search any more.
assert.doesNotMatch(quotationFilter, /opportunity_id\.in/);
assert.match(buildQuotationSearchFilter("QT-2026-0016"), /quotation_no\.ilike\.%QT-2026-0016%/);

const invoiceFilter = buildInvoiceSearchFilter("QA Company");
for (const field of [
  "invoice_no",
  "billing_name",
  "billing_company",
  "customer_company_name",
  "customer_contact_name",
  "quotation_number_snapshot",
]) {
  assert.match(invoiceFilter, new RegExp(`${field}\\.ilike\\.%QA Company%`));
}

const followUpsPage = await readFile("app/admin/(protected)/sales/follow-ups/page.tsx", "utf8");
const followUpForm = await readFile("app/admin/(protected)/sales/follow-ups/FollowUpInlineForm.tsx", "utf8");
const followUpAction = await readFile("app/admin/(protected)/sales/leads/actions.ts", "utf8");
assert.match(followUpsPage, /FollowUpInlineForm/);
assert.match(followUpForm, /useActionState/);
assert.match(followUpForm, /disabled=\{savePending \|\| clearPending\}/);
assert.match(followUpForm, /disabled=\{clearPending \|\| savePending\}/);
assert.match(followUpForm, /Saving…/);
assert.match(followUpForm, /Clearing…/);
assert.match(followUpForm, /ta-alert-success/);
assert.match(followUpForm, /role=\{state\.status === "success" \? "status" : "alert"\}/);
assert.match(followUpAction, /Follow-up saved\./);
assert.match(followUpAction, /Follow-up cleared\./);
assert.match(followUpAction, /status: "error"/);
assert.match(followUpAction, /returnTo\.startsWith\("\/admin\/sales\/follow-ups"\)/);
assert.match(followUpsPage, /feedback === "cleared"/);

console.log("Sales staff efficiency fix pack contracts passed: quotation/invoice search fields and follow-up pending/success/error feedback.");
