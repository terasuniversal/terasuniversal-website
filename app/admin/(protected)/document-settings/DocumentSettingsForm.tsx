"use client";

import { useActionState, useState } from "react";
import { Card, Field } from "../../../../components/admin/ui";
import type { BankCode } from "../../../../lib/documents/payment-block";
import type { MaskedBankAccount } from "../../../../lib/sales/document-settings";
import { saveDocumentSettings, type DocumentSettingsFormState } from "./actions";

/** What the page hands to the browser: texts, days and MASKED accounts only (AC-33). */
export interface DocumentSettingsCurrent {
  baseVersion: number;
  quotationValidityDays: number;
  quotationDefaultTerms: string;
  invoiceDueDays: number;
  invoiceDefaultPaymentTerms: string;
  ownerAttested: boolean;
  banks: MaskedBankAccount[];
}

const INITIAL: DocumentSettingsFormState = {};

const BANKS: { code: BankCode; title: string; defaultLabel: string }[] = [
  { code: "maybank", title: "Maybank account", defaultLabel: "Maybank" },
  { code: "cimb", title: "CIMB account", defaultLabel: "CIMB Bank" },
];

function BankFieldset({ code, title, defaultLabel, stored, errors }: {
  code: BankCode;
  title: string;
  defaultLabel: string;
  stored: MaskedBankAccount | undefined;
  errors: Record<string, string> | undefined;
}) {
  const [included, setIncluded] = useState(Boolean(stored));
  const [mode, setMode] = useState<"keep" | "new">(stored ? "keep" : "new");
  // D-B2-2: a new Maybank number always needs the QR confirmed again, so the box starts unticked in "new" mode.
  const [qrAttested, setQrAttested] = useState(Boolean(stored?.qrAccountAttested));
  const err = (field: string) => errors?.[`${code}_${field}`];

  return (
    <fieldset className="ta-doc-settings-bank" data-included={included ? "true" : "false"}>
      <legend>{title}</legend>
      <label className="ta-check">
        <input type="checkbox" name={`${code}_include`} checked={included} onChange={(e) => setIncluded(e.currentTarget.checked)} />
        Include this account
      </label>
      {err("include") && <div className="ta-alert ta-alert-error">{err("include")}</div>}
      <div className="ta-doc-settings-bank-body">
        {stored && (
          <div role="radiogroup" aria-label={`${title} number`} style={{ display: "grid", gap: 4 }}>
            <label className="ta-check">
              <input type="radio" name={`${code}_mode`} value="keep" checked={mode === "keep"} onChange={() => setMode("keep")} />
              Keep the current number ({stored.maskedNumber})
            </label>
            <label className="ta-check">
              <input
                type="radio"
                name={`${code}_mode`}
                value="new"
                checked={mode === "new"}
                onChange={() => { setMode("new"); setQrAttested(false); }}
              />
              Enter a new number
            </label>
          </div>
        )}
        {!stored && <input type="hidden" name={`${code}_mode`} value="new" />}
        <div className="ta-doc-settings-grid">
          <Field label="Bank name on invoices" name={`${code}_bank_label`} error={err("bank_label")} required>
            <input type="text" name={`${code}_bank_label`} defaultValue={stored?.bankLabel || defaultLabel} maxLength={80} />
          </Field>
          <Field label="Account holder" name={`${code}_account_holder`} error={err("account_holder")} required>
            <input type="text" name={`${code}_account_holder`} defaultValue={stored?.accountHolder || "TERAS UNIVERSAL SDN. BHD."} maxLength={120} />
          </Field>
        </div>
        {mode === "new" && (
          <div className="ta-doc-settings-grid">
            <Field label="Account number" name={`${code}_account_number`} error={err("account_number")} hint="Digits only, 8 to 20." required>
              <input
                type="text"
                name={`${code}_account_number`}
                inputMode="numeric"
                pattern="[0-9]{8,20}"
                autoComplete="off"
                spellCheck={false}
                maxLength={20}
                defaultValue=""
              />
            </Field>
            <Field label="Type the account number again" name={`${code}_account_number_confirm`} error={err("account_number_confirm")} required>
              <input
                type="text"
                name={`${code}_account_number_confirm`}
                inputMode="numeric"
                pattern="[0-9]{8,20}"
                autoComplete="off"
                spellCheck={false}
                maxLength={20}
                defaultValue=""
                onPaste={(e) => e.preventDefault()}
              />
            </Field>
          </div>
        )}
        <label className="ta-check">
          <input type="checkbox" name={`${code}_show_on_payable`} defaultChecked={stored ? stored.showOnPayable : true} />
          Print this account on payable invoices
        </label>
        {code === "maybank" && (
          <label className="ta-check">
            <input type="checkbox" name="maybank_qr_account_attested" checked={qrAttested} onChange={(e) => setQrAttested(e.currentTarget.checked)} />
            I confirm the DuitNow QR on invoices pays into this Maybank account
          </label>
        )}
        {err("qr_account_attested") && <div className="ta-alert ta-alert-error">{err("qr_account_attested")}</div>}
      </div>
    </fieldset>
  );
}

export function DocumentSettingsForm({ current }: { current: DocumentSettingsCurrent }) {
  const [state, action, pending] = useActionState(saveDocumentSettings, INITIAL);
  const errors = state.errors;

  return (
    <Card title={current.baseVersion > 0 ? `Save a new version (replaces v${current.baseVersion} for new documents)` : "Save the first version"}>
      <form action={action} className="ta-card-pad ta-doc-settings-form" autoComplete="off">
        {state.message && <div className="ta-alert ta-alert-error" role="alert">{state.message}</div>}
        <input type="hidden" name="base_version" value={current.baseVersion} />

        <div className="ta-doc-settings-grid">
          <Field label="Quotation validity (days)" name="quotation_validity_days" error={errors?.quotation_validity_days} hint="1 to 365. Used for new quotations and revisions." required>
            <input type="number" name="quotation_validity_days" inputMode="numeric" min={1} max={365} step={1} defaultValue={current.quotationValidityDays} required />
          </Field>
          <Field label="Invoice due (days after invoice date)" name="invoice_due_days" error={errors?.invoice_due_days} hint="1 to 90. Staff can still shorten it on a draft." required>
            <input type="number" name="invoice_due_days" inputMode="numeric" min={1} max={90} step={1} defaultValue={current.invoiceDueDays} required />
          </Field>
        </div>
        <Field label="Quotation terms & conditions" name="quotation_default_terms" error={errors?.quotation_default_terms} required>
          <textarea name="quotation_default_terms" rows={7} maxLength={3000} defaultValue={current.quotationDefaultTerms} required />
        </Field>
        <Field label="Invoice payment terms" name="invoice_default_payment_terms" error={errors?.invoice_default_payment_terms} hint="Do not put account numbers here; they belong in the bank accounts below." required>
          <textarea name="invoice_default_payment_terms" rows={4} maxLength={3000} defaultValue={current.invoiceDefaultPaymentTerms} required />
        </Field>

        {BANKS.map((bank) => (
          <BankFieldset
            key={bank.code}
            code={bank.code}
            title={bank.title}
            defaultLabel={bank.defaultLabel}
            stored={current.banks.find((b) => b.bankCode === bank.code)}
            errors={errors}
          />
        ))}
        {errors?.bank_accounts && <div className="ta-alert ta-alert-error">{errors.bank_accounts}</div>}

        <div className="ta-doc-settings-attest">
          <label className="ta-check">
            <input type="checkbox" name="owner_attested" defaultChecked={false} />
            I am the Owner and I confirm these bank details are correct for TERAS UNIVERSAL SDN. BHD.
          </label>
          {errors?.owner_attested && <div className="ta-alert ta-alert-error">{errors.owner_attested}</div>}
          <small className="ta-muted">Bank details print only on payable invoices issued after this version is saved. Issued invoices never change.</small>
        </div>

        <Field label="Reason for this change" name="change_reason" error={errors?.change_reason} hint="5 to 500 characters. Do not include account numbers." required>
          <textarea name="change_reason" rows={2} maxLength={500} defaultValue="" required />
        </Field>

        <button type="submit" className="ta-btn ta-btn-primary" disabled={pending} style={{ justifySelf: "start" }}>
          {pending ? "Saving…" : "Save new version"}
        </button>
      </form>
    </Card>
  );
}
