"use client";

import { useActionState, useState } from "react";
import { Field } from "../../../../components/admin/ui";
import type { CompanyCandidate } from "../../../../lib/sales/company-search";
import { COMMITMENT_TYPE_LABELS, PO_KIND_LABELS, SPONSOR_KIND_LABELS } from "../../../../lib/sales/sponsorships";
import type { SponsorshipCommitmentType, SponsorshipPoKind, SponsorshipSponsorKind } from "../../../../lib/supabase/database.types";
import { searchSponsorCompanies, type SponsorshipActionState } from "./actions";

type BoundAction = (state: SponsorshipActionState, formData: FormData) => Promise<SponsorshipActionState>;
// Option lists from the label maps (kept out of the Zod module so the client bundle does not carry it).
const COMMITMENT_TYPES = Object.keys(COMMITMENT_TYPE_LABELS) as SponsorshipCommitmentType[];
const PO_KINDS = Object.keys(PO_KIND_LABELS) as SponsorshipPoKind[];
const SPONSOR_KINDS = Object.keys(SPONSOR_KIND_LABELS) as SponsorshipSponsorKind[];
const INITIAL: SponsorshipActionState = {};

function Feedback({ state }: { state: SponsorshipActionState }) {
  return (
    <>
      {state.message && <div className="ta-alert ta-alert-error" role="alert">{state.message}</div>}
      {state.ok && <div className="ta-alert ta-alert-success" role="status">{state.ok}</div>}
    </>
  );
}

export interface CommitmentFormValues {
  commitment_type: string;
  po_kind: string;
  sponsor_kind: string;
  sponsor_company_id: string;
  sponsor_company_label: string;
  sponsor_name: string;
  sponsor_registration_no: string;
  reference_no: string;
  issued_date: string;
  valid_until: string;
  amount_limit: string;
  notes: string;
}

export const EMPTY_COMMITMENT: CommitmentFormValues = {
  commitment_type: "LO",
  po_kind: "",
  sponsor_kind: "employer",
  sponsor_company_id: "",
  sponsor_company_label: "",
  sponsor_name: "",
  sponsor_registration_no: "",
  reference_no: "",
  issued_date: "",
  valid_until: "",
  amount_limit: "",
  notes: "",
};

/**
 * Create / edit a commitment. Fields are controlled so a refused save keeps what was typed. The sponsor company is
 * optional (A-3): picking one from the ONB-1 search fills the sponsor name, and without company read access (or with
 * no matching company) the free-text sponsor name is the record. No company is created here.
 */
export function SponsorshipCommitmentForm({ action, initial, submitLabel }: { action: BoundAction; initial: CommitmentFormValues; submitLabel: string }) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [values, setValues] = useState<CommitmentFormValues>(initial);
  const [results, searchAction, searching] = useActionState<CompanyCandidate[], FormData>(searchSponsorCompanies, []);
  const set = (key: keyof CommitmentFormValues) => (event: { currentTarget: { value: string } }) => {
    const next = event.currentTarget.value;
    setValues((current) => ({ ...current, [key]: next, ...(key === "commitment_type" && next !== "PO" ? { po_kind: "" } : {}) }));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="ta-card-pad" style={{ border: "1px solid var(--ta-line)", borderRadius: 9 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--ta-navy)", marginBottom: 6 }}>Sponsor company (optional)</div>
        {values.sponsor_company_id ? (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
            <span>Linked to <strong>{values.sponsor_company_label || "the selected company"}</strong></span>
            <button type="button" className="ta-btn ta-btn-outline ta-btn-sm" onClick={() => setValues((current) => ({ ...current, sponsor_company_id: "", sponsor_company_label: "" }))}>Remove link</button>
          </div>
        ) : (
          <>
            <form action={searchAction} style={{ display: "flex", gap: 8 }}>
              <input name="q" placeholder="Search an existing company…" aria-label="Search an existing company" style={{ flex: 1 }} maxLength={100} />
              <button type="submit" className="ta-btn ta-btn-outline ta-btn-sm" disabled={searching}>{searching ? "Searching…" : "Search"}</button>
            </form>
            {results.length > 0 && (
              <div style={{ marginTop: 8, border: "1px solid var(--ta-line)", borderRadius: 9, overflow: "hidden" }}>
                {results.map((company) => (
                  <div key={company.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: "1px solid var(--ta-line)", fontSize: 13 }}>
                    <span><strong>{company.company_name}</strong><span style={{ color: "var(--ta-muted)" }}> · {company.company_id}</span></span>
                    <button
                      type="button"
                      className="ta-btn ta-btn-primary ta-btn-sm"
                      onClick={() => setValues((current) => ({ ...current, sponsor_company_id: company.id, sponsor_company_label: company.company_name, sponsor_name: current.sponsor_name || company.company_name }))}
                    >
                      Use this company
                    </button>
                  </div>
                ))}
              </div>
            )}
            <small style={{ display: "block", marginTop: 6, color: "var(--ta-muted)" }}>No match? Leave this empty and type the sponsor name below. Companies are created only through Client Onboarding.</small>
          </>
        )}
      </div>

      <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Feedback state={state} />
        <input type="hidden" name="sponsor_company_id" value={values.sponsor_company_id} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
          <Field label="Type" name="commitment_type" error={state.errors?.commitment_type} required>
            <select name="commitment_type" value={values.commitment_type} onChange={set("commitment_type")} required>
              {COMMITMENT_TYPES.map((type) => <option key={type} value={type}>{COMMITMENT_TYPE_LABELS[type]}</option>)}
            </select>
          </Field>
          {values.commitment_type === "PO" && (
            <Field label="PO kind" name="po_kind" error={state.errors?.po_kind} required hint="A government Local Order is recorded as a PO of kind Local Order.">
              <select name="po_kind" value={values.po_kind} onChange={set("po_kind")} required>
                <option value="">Choose…</option>
                {PO_KINDS.map((kind) => <option key={kind} value={kind}>{PO_KIND_LABELS[kind]}</option>)}
              </select>
            </Field>
          )}
          {values.commitment_type !== "PO" && <input type="hidden" name="po_kind" value="" />}
          <Field label="Sponsor type" name="sponsor_kind" error={state.errors?.sponsor_kind} required>
            <select name="sponsor_kind" value={values.sponsor_kind} onChange={set("sponsor_kind")} required>
              {SPONSOR_KINDS.map((kind) => <option key={kind} value={kind}>{SPONSOR_KIND_LABELS[kind]}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
          <Field label="Sponsor name" name="sponsor_name" error={state.errors?.sponsor_name} required>
            <input type="text" name="sponsor_name" value={values.sponsor_name} onChange={set("sponsor_name")} minLength={2} maxLength={200} required />
          </Field>
          <Field label="Sponsor registration no." name="sponsor_registration_no" error={state.errors?.sponsor_registration_no}>
            <input type="text" name="sponsor_registration_no" value={values.sponsor_registration_no} onChange={set("sponsor_registration_no")} maxLength={50} />
          </Field>
          <Field label="Reference no." name="reference_no" error={state.errors?.reference_no} required hint="LO / PO / Local Order number, or the HRD Corp grant reference.">
            <input type="text" name="reference_no" value={values.reference_no} onChange={set("reference_no")} maxLength={100} required />
          </Field>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
          <Field label="Issued date" name="issued_date" error={state.errors?.issued_date}>
            <input type="date" name="issued_date" value={values.issued_date} onChange={set("issued_date")} />
          </Field>
          <Field label="Valid until" name="valid_until" error={state.errors?.valid_until}>
            <input type="date" name="valid_until" value={values.valid_until} onChange={set("valid_until")} />
          </Field>
          <Field label="Amount limit (RM)" name="amount_limit" error={state.errors?.amount_limit} hint="For information only. It never blocks an invoice or a payment.">
            <input type="text" inputMode="decimal" name="amount_limit" value={values.amount_limit} onChange={set("amount_limit")} placeholder="0.00" maxLength={14} />
          </Field>
        </div>
        <Field label="Notes" name="notes" error={state.errors?.notes}>
          <textarea name="notes" rows={3} value={values.notes} onChange={set("notes")} maxLength={2000} />
        </Field>
        <div className="ta-form-actions">
          <button type="submit" className="ta-btn ta-btn-primary" disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
        </div>
      </form>
    </div>
  );
}

/** Notes and valid-until only: still allowed after an invoice that uses the reference was issued. */
export function SponsorshipNotesForm({ action, initial }: { action: BoundAction; initial: { valid_until: string; notes: string } }) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [validUntil, setValidUntil] = useState(initial.valid_until);
  const [notes, setNotes] = useState(initial.notes);
  return (
    <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Feedback state={state} />
      <Field label="Valid until" name="valid_until" error={state.errors?.valid_until}>
        <input type="date" name="valid_until" value={validUntil} onChange={(event) => setValidUntil(event.currentTarget.value)} />
      </Field>
      <Field label="Notes" name="notes" error={state.errors?.notes}>
        <textarea name="notes" rows={3} value={notes} onChange={(event) => setNotes(event.currentTarget.value)} maxLength={2000} />
      </Field>
      <div className="ta-form-actions">
        <button type="submit" className="ta-btn ta-btn-outline" disabled={pending}>{pending ? "Saving…" : "Save notes and validity"}</button>
      </div>
    </form>
  );
}

/** One reason box and one button: close, cancel, unlink, release and revoke. */
export function SponsorshipReasonForm({
  action,
  label,
  buttonLabel,
  required,
  hint,
  danger,
}: {
  action: BoundAction;
  label: string;
  buttonLabel: string;
  required: boolean;
  hint?: string;
  danger?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  return (
    <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Feedback state={state} />
      <Field label={label} name="reason" error={state.errors?.reason} required={required} hint={hint}>
        <textarea name="reason" rows={2} minLength={required ? 10 : undefined} maxLength={500} required={required} />
      </Field>
      <div className="ta-form-actions">
        <button type="submit" className={`ta-btn ${danger ? "ta-btn-danger" : "ta-btn-outline"} ta-btn-sm`} disabled={pending}>{pending ? "Working…" : buttonLabel}</button>
      </div>
    </form>
  );
}

export interface LinkCandidate {
  id: string;
  label: string;
}

/**
 * Link a commitment to this quotation (A-1). The soft warning compares the expected amounts already linked plus the
 * new one with the quotation total: UI only, never a block (O-D1-1). The figures come from the list RPC.
 */
export function SponsorshipLinkForm({
  action,
  candidates,
  linkedExpectedAmounts,
  quotationTotal,
}: {
  action: BoundAction;
  candidates: LinkCandidate[];
  linkedExpectedAmounts: number[];
  quotationTotal: number;
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [expected, setExpected] = useState("");
  const next = /^\d{1,10}(\.\d{1,2})?$/.test(expected.trim()) ? Number(expected) : 0;
  const plannedCents = [...linkedExpectedAmounts, next].reduce((sum, value) => sum + Math.round(Number(value) * 100), 0);
  const overTotal = plannedCents > Math.round(quotationTotal * 100);

  if (candidates.length === 0) {
    return <p style={{ margin: 0, fontSize: 13, color: "var(--ta-muted)" }}>No active sponsorship reference is available to link. Record one in Sponsorships first.</p>;
  }
  return (
    <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Feedback state={state} />
      <Field label="Sponsorship reference" name="commitment_id" error={state.errors?.commitment_id} required>
        <select name="commitment_id" defaultValue="" required>
          <option value="" disabled>Choose…</option>
          {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
        </select>
      </Field>
      <Field label="Expected sponsor share (RM)" name="expected_amount" error={state.errors?.expected_amount} hint="Optional and for information only.">
        <input type="text" inputMode="decimal" name="expected_amount" value={expected} onChange={(event) => setExpected(event.currentTarget.value)} placeholder="0.00" maxLength={14} />
      </Field>
      {overTotal && <div className="ta-alert ta-alert-warning" role="status">The expected sponsor shares add up to more than this quotation&apos;s total. You can still link it; check the amounts with the sponsor.</div>}
      <div className="ta-form-actions">
        <button type="submit" className="ta-btn ta-btn-primary ta-btn-sm" disabled={pending}>{pending ? "Linking…" : "Link reference"}</button>
      </div>
    </form>
  );
}

/** M-D1d attend-before-payment exemption (Admin role and Sponsorships edit). No money effect. */
export function OperationalExemptionForm({ action, candidates }: { action: BoundAction; candidates: LinkCandidate[] }) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  return (
    <form action={formAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <Feedback state={state} />
      <Field label="Reference no." name="reference_no" error={state.errors?.reference_no} required hint="The LO, PO or approval that allows attendance before payment.">
        <input type="text" name="reference_no" maxLength={100} required />
      </Field>
      {candidates.length > 0 && (
        <Field label="Sponsorship reference (optional)" name="commitment_id" error={state.errors?.commitment_id}>
          <select name="commitment_id" defaultValue="">
            <option value="">None</option>
            {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
          </select>
        </Field>
      )}
      <Field label="Reason" name="reason" error={state.errors?.reason} required>
        <textarea name="reason" rows={2} minLength={10} maxLength={500} required />
      </Field>
      <div className="ta-form-actions">
        <button type="submit" className="ta-btn ta-btn-outline ta-btn-sm" disabled={pending}>{pending ? "Granting…" : "Grant exemption"}</button>
      </div>
    </form>
  );
}
