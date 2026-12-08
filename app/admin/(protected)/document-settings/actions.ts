"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "../../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { documentSettingsVersionSchema, fieldErrors } from "../../../../lib/validation/schemas";
import { BANK_CODES, type BankCode } from "../../../../lib/documents/payment-block";

export type DocumentSettingsFormState = { errors?: Record<string, string>; message?: string };

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function checked(formData: FormData, name: string): boolean {
  return formData.get(name) === "on";
}

/** The form posts one fixed group of fields per bank (maybank_*, cimb_*); only ticked banks are submitted. */
function readForm(formData: FormData) {
  const included = BANK_CODES.filter((code) => checked(formData, `${code}_include`));
  return {
    included,
    input: {
      base_version: text(formData, "base_version"),
      quotation_validity_days: text(formData, "quotation_validity_days"),
      quotation_default_terms: text(formData, "quotation_default_terms"),
      invoice_due_days: text(formData, "invoice_due_days"),
      invoice_default_payment_terms: text(formData, "invoice_default_payment_terms"),
      owner_attested: checked(formData, "owner_attested"),
      change_reason: text(formData, "change_reason"),
      bank_accounts: included.map((code) => ({
        bank_code: code,
        mode: text(formData, `${code}_mode`) === "keep" ? "keep" : "new",
        bank_label: text(formData, `${code}_bank_label`),
        account_holder: text(formData, `${code}_account_holder`),
        account_number: text(formData, `${code}_account_number`),
        account_number_confirm: text(formData, `${code}_account_number_confirm`),
        show_on_payable: checked(formData, `${code}_show_on_payable`),
        qr_account_attested: code === "maybank" && checked(formData, `${code}_qr_account_attested`),
      })),
    },
  };
}

/** "bank_accounts.1.account_number" -> "cimb_account_number", so each message lands next to its own field. */
function toFormField(key: string, included: readonly BankCode[]): string {
  const match = /^bank_accounts\.(\d+)(?:\.(\w+))?$/.exec(key);
  if (!match) return key;
  const code = included[Number(match[1])];
  if (!code) return "bank_accounts";
  return match[2] ? `${code}_${match[2]}` : `${code}_include`;
}

const RPC_FIELD_MESSAGES: Record<string, string> = {
  quotation_validity_days: "Use 1 to 365 days",
  invoice_due_days: "Use 1 to 90 days",
  quotation_default_terms: "Check the quotation terms (they must not contain an account number)",
  invoice_default_payment_terms: "Check the invoice payment terms (they must not contain an account number)",
  change_reason: "Give the reason in 5 to 500 characters, without an account number",
  owner_attested: "Confirm that the account details are correct",
  bank_accounts: "Check the bank accounts",
};

/**
 * SF-UX02 B2 (D-B2-1..4): saves a NEW Document Settings version. Super Admin only. The database writes the masked
 * audit row itself (app.audit_document_settings_version); nothing is logged here except an error code and the base
 * version - never the form data, nor the database message, detail or hint (N314-8).
 */
export async function saveDocumentSettings(_prev: DocumentSettingsFormState, formData: FormData): Promise<DocumentSettingsFormState> {
  await requireRole("super_admin");
  const { included, input } = readForm(formData);
  const parsed = documentSettingsVersionSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const [key, message] of Object.entries(fieldErrors(parsed.error))) errors[toFormField(key, included)] ??= message;
    return { errors, message: "Please correct the highlighted fields. Account numbers must be typed again." };
  }
  const d = parsed.data;

  const supabase = await createSupabaseServerClient();
  // POST (the supabase-js default): the arguments never appear in a URL or an access log (N314-3).
  const { data, error } = await supabase.rpc("save_document_settings_version", {
    p_base_version: d.base_version,
    p_quotation_validity_days: d.quotation_validity_days,
    p_quotation_default_terms: d.quotation_default_terms,
    p_invoice_due_days: d.invoice_due_days,
    p_invoice_default_payment_terms: d.invoice_default_payment_terms,
    p_bank_accounts: d.bank_accounts.map((a) => ({
      bank_code: a.bank_code,
      bank_label: a.bank_label,
      account_holder: a.account_holder,
      keep_current: a.mode === "keep",
      account_number: a.mode === "new" ? a.account_number : null,
      show_on_payable: a.show_on_payable,
      qr_account_attested: a.qr_account_attested,
    })),
    p_owner_attested: d.owner_attested,
    p_change_reason: d.change_reason,
  });

  if (error) {
    const token = error.message === "stale_version" || error.message === "invalid_document_settings" ? error.message
      : error.code === "42501" ? "forbidden" : "unexpected";
    console.error("Document settings save failed", { code: token, version: d.base_version });
    if (token === "stale_version") return { message: "A newer version was saved meanwhile. Reload the page and enter your changes again." };
    if (token === "forbidden") return { message: "Only an active Super Admin can save document settings." };
    if (token === "invalid_document_settings") {
      // DETAIL carries a field code only (never a value), e.g. "bank_accounts.0.account_number".
      const field = typeof error.details === "string" && /^[a-z_]+(?:\.\d+(?:\.[a-z_]+)?)?$/.test(error.details) ? error.details : "";
      const formField = toFormField(field, included);
      const base = field.startsWith("bank_accounts.") ? "Check this bank detail" : RPC_FIELD_MESSAGES[field] ?? "Check the settings";
      return { errors: formField ? { [formField]: base } : undefined, message: "The settings were not saved. Account numbers must be typed again." };
    }
    return { message: "The settings could not be saved. Try again; nothing was changed." };
  }

  const savedVersion = typeof data === "number" ? data : Number(data);
  revalidatePath("/admin/document-settings");
  redirect(`/admin/document-settings?saved=${Number.isInteger(savedVersion) ? savedVersion : ""}`);
}
