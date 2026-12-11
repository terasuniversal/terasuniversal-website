"use client";

import Link from "next/link";
import { useState, useTransition, type KeyboardEvent } from "react";
import { Card, Field } from "../../../../../../../components/admin/ui";
import type { CourseCommercialOption } from "../../../../../../../lib/sales/course-commercial";
import { QuotationItemsEditor } from "../../QuotationItemsEditor";
import { createFinanceQuotationIntake, searchIntakeCompanies, type IntakeCompanyOption, type SalesActionState } from "../../actions";

/**
 * SF-UX02 Q1: the new-customer quotation form. The customer section is rendered inside QuotationItemsEditor's form,
 * so course, items and pricing are the same editor as every other quotation. Customer fields are controlled so they
 * survive a refused submit (duplicate, validation) and the user can add a reason or change the customer.
 */
export function FinanceIntakeForm({
  courseOptions,
  initialHeader,
  requestId,
}: {
  courseOptions: CourseCommercialOption[];
  initialHeader: { valid_until: string; terms: string };
  requestId: string;
}) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [company, setCompany] = useState<IntakeCompanyOption | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [results, setResults] = useState<IntakeCompanyOption[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, startSearch] = useTransition();
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [title, setTitle] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  function runSearch() {
    startSearch(async () => {
      const result = await searchIntakeCompanies(searchTerm);
      if ("error" in result) {
        setSearchError(result.error);
        setResults(null);
      } else {
        setSearchError(null);
        setResults(result.rows);
      }
    });
  }
  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    // Enter searches; it must not submit the quotation form around it.
    if (event.key === "Enter") {
      event.preventDefault();
      runSearch();
    }
  }
  function chooseCompany(option: IntakeCompanyOption) {
    setCompany(option);
    if (!title.trim()) setTitle(`Quotation for ${option.company_name}`.slice(0, 200));
  }

  function customerSection(state: SalesActionState) {
    const errors = state.errors ?? {};
    return (
      <Card title="Customer">
        <div className="ta-card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {state.duplicate && (
            <div className="ta-alert ta-alert-error" role="alert" aria-live="polite">
              <p style={{ margin: 0 }}>
                {state.duplicate.opportunity_no ? <>This customer already has an open opportunity, <strong>{state.duplicate.opportunity_no}</strong>.</> : "This customer already has an open opportunity."}
              </p>
              <p style={{ margin: "6px 0 0" }}>
                {state.duplicate.opportunity_id
                  ? <Link href={`/admin/sales/quotations/new?opportunityId=${state.duplicate.opportunity_id}`} className="ta-link">Quote {state.duplicate.opportunity_no} instead</Link>
                  : "Ask Sales about that opportunity,"}
                {" "}or give a reason below and create the quotation again.
              </p>
            </div>
          )}

          <fieldset style={{ border: 0, padding: 0, margin: 0, display: "flex", gap: 16, flexWrap: "wrap" }}>
            <legend style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Company</legend>
            <label className="ta-touch-check" style={{ fontSize: 13.5 }}>
              <input type="radio" name="company_mode" checked={mode === "new"} onChange={() => { setMode("new"); setCompany(null); }} />
              New company
            </label>
            <label className="ta-touch-check" style={{ fontSize: 13.5 }}>
              <input type="radio" name="company_mode" checked={mode === "existing"} onChange={() => setMode("existing")} />
              Existing company
            </label>
          </fieldset>

          {mode === "new" ? (
            <Field label="Company name" name="company_name" required error={errors.company_name}>
              <input name="company_name" value={companyName} maxLength={160} onChange={(e) => setCompanyName(e.target.value)} onBlur={() => { if (!title.trim() && companyName.trim()) setTitle(`Quotation for ${companyName.trim()}`.slice(0, 200)); }} />
            </Field>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input type="hidden" name="company_id" value={company?.id ?? ""} />
              {company ? (
                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13.5 }}>
                  <span><strong>{company.company_name}</strong>{company.registration_no ? ` · ${company.registration_no}` : ""}</span>
                  <button type="button" className="ta-btn ta-btn-outline ta-btn-sm" onClick={() => setCompany(null)}>Change company</button>
                </div>
              ) : (
                <>
                  <Field label="Search companies" name="company_search" hint="Company name or registration number" error={errors.company_name ?? searchError ?? undefined}>
                    <input value={searchTerm} maxLength={100} onChange={(e) => setSearchTerm(e.target.value)} onKeyDown={onSearchKey} autoComplete="off" />
                  </Field>
                  <button type="button" className="ta-btn ta-btn-outline ta-btn-sm" style={{ alignSelf: "flex-start" }} onClick={runSearch} disabled={searching}>
                    {searching ? "Searching…" : "Search"}
                  </button>
                  <div aria-live="polite">
                    {results && results.length === 0 && <p className="ta-muted-sub" style={{ margin: 0 }}>No company matches. Use New company instead.</p>}
                    {results && results.length > 0 && (
                      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                        {results.map((option) => (
                          <li key={option.id}>
                            <button type="button" className="ta-btn ta-btn-outline ta-btn-sm" style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }} onClick={() => chooseCompany(option)}>
                              {option.company_name}{option.registration_no ? ` · ${option.registration_no}` : ""}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <Field label="Opportunity title" name="title" required error={errors.title} hint="Shown to Sales on the opportunity created with this quotation">
            <input name="title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="ta-field-row">
            <Field label="Contact name" name="contact_name" required error={errors.contact_name}>
              <input name="contact_name" value={contactName} maxLength={120} onChange={(e) => setContactName(e.target.value)} />
            </Field>
            {/* type="text": the browser's own email rule differs from the lead core's; the server applies the core's (N534-1). */}
            <Field label="Email" name="email" error={errors.email} hint="Email or phone is required">
              <input name="email" type="text" inputMode="email" autoComplete="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>
          <div className="ta-field-row">
            <Field label="Phone" name="phone" error={errors.phone}>
              <input name="phone" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </div>
          <Field label="Billing address" name="billing_address" error={errors.billing_address} hint={mode === "existing" ? "Leave empty to use the company's billing address" : undefined}>
            <textarea name="billing_address" rows={4} value={billingAddress} maxLength={1000} onChange={(e) => setBillingAddress(e.target.value)} />
          </Field>
          {(state.duplicate || overrideReason) && (
            <Field label="Reason to create another opportunity" name="override_reason" error={errors.override_reason} hint="10 to 500 characters. Recorded on the new opportunity and in the audit log.">
              <textarea name="override_reason" rows={3} value={overrideReason} maxLength={500} onChange={(e) => setOverrideReason(e.target.value)} />
            </Field>
          )}
        </div>
      </Card>
    );
  }

  return (
    <QuotationItemsEditor
      action={createFinanceQuotationIntake}
      initialHeader={{ valid_until: initialHeader.valid_until, terms: initialHeader.terms, training_service_address: "" }}
      courseOptions={courseOptions}
      submitLabel="Create Draft Quotation"
      requestId={requestId}
      renderCustomer={customerSection}
    />
  );
}
