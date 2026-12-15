"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireModuleAccess, requireModuleCapability } from "../../../../lib/auth/session";
import { isAdmin } from "../../../../lib/auth/rbac";
import {
  fieldErrors,
  operationalExemptionGrantSchema,
  operationalExemptionRevokeSchema,
  sponsorshipCancelSchema,
  sponsorshipCloseSchema,
  sponsorshipCommitmentNotesSchema,
  sponsorshipCommitmentSchema,
  sponsorshipLinkSchema,
  sponsorshipUnlinkSchema,
} from "../../../../lib/validation/schemas";
import { searchCompanyCandidates, type CompanyCandidate } from "../../../../lib/sales/company-search";
import { sponsorshipRpcErrorCode, sponsorshipRpcErrorMessage } from "../../../../lib/sales/sponsorships";

/**
 * SF-UX02 D1 (Release 1) Server Actions. Each one: module guard first, Zod parse, one D1 definer RPC (which repeats
 * the gate, every bound and every state rule), error check, revalidate. There is no direct table write anywhere:
 * the D1 tables have SELECT policies only.
 */
export type SponsorshipActionState = { message?: string; errors?: Record<string, string>; ok?: string };

const ADMIN_ONLY = "Only an Admin with Sponsorships edit access can do this.";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function failed(step: string, error: { code?: string | null; message?: string | null }): SponsorshipActionState {
  // Code only: database text and row data never go to the log or the page.
  console.error("sponsorship action failed", { step, code: sponsorshipRpcErrorCode(error) });
  return { message: sponsorshipRpcErrorMessage(error) };
}

function revalidateCommitment(id?: string | null) {
  revalidatePath("/admin/sponsorships");
  if (id) revalidatePath(`/admin/sponsorships/${id}`);
}

function readCommitmentForm(formData: FormData) {
  return sponsorshipCommitmentSchema.safeParse({
    commitment_type: text(formData, "commitment_type"),
    po_kind: text(formData, "po_kind"),
    sponsor_kind: text(formData, "sponsor_kind"),
    sponsor_company_id: text(formData, "sponsor_company_id"),
    sponsor_name: text(formData, "sponsor_name"),
    sponsor_registration_no: text(formData, "sponsor_registration_no"),
    reference_no: text(formData, "reference_no"),
    issued_date: text(formData, "issued_date"),
    valid_until: text(formData, "valid_until"),
    amount_limit: text(formData, "amount_limit"),
    notes: text(formData, "notes"),
  });
}

/** Sponsor picker (A-3): the ONB-1 company search, read-only. No company is ever created here. */
export async function searchSponsorCompanies(_prev: CompanyCandidate[], formData: FormData): Promise<CompanyCandidate[]> {
  await requireModuleCapability("sponsorships", "edit");
  const supabase = await createSupabaseServerClient();
  return searchCompanyCandidates(supabase, text(formData, "q"));
}

export async function createSponsorshipCommitment(_prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  const parsed = readCommitmentForm(formData);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_sponsorship_commitment", { p: parsed.data });
  if (error) return failed("create", error);
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== "string") return { message: "The sponsorship reference was saved, but its page could not be opened. Find it in the list." };
  revalidateCommitment(id);
  redirect(`/admin/sponsorships/${id}`);
}

export async function updateSponsorshipCommitment(id: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  const parsed = readCommitmentForm(formData);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_sponsorship_commitment", { p_id: id, p: parsed.data });
  if (error) return failed("update", error);
  revalidateCommitment(id);
  return { ok: "Saved." };
}

/** Allowed even after a linked invoice was issued (commitment_frozen covers every other field). */
export async function updateSponsorshipNotes(id: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  const parsed = sponsorshipCommitmentNotesSchema.safeParse({ valid_until: text(formData, "valid_until"), notes: text(formData, "notes") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_sponsorship_commitment", { p_id: id, p: parsed.data });
  if (error) return failed("update_notes", error);
  revalidateCommitment(id);
  return { ok: "Notes and validity saved." };
}

export async function closeSponsorshipCommitment(id: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  const parsed = sponsorshipCloseSchema.safeParse({ reason: text(formData, "reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("close_sponsorship_commitment", { p_id: id, p_reason: parsed.data.reason || null });
  if (error) return failed("close", error);
  revalidateCommitment(id);
  return { ok: "Closed. It stays on every invoice it was already printed on." };
}

/** D-PD-8: Admin role and Sponsorships edit. Existing invoice snapshots never change. */
export async function cancelSponsorshipCommitment(id: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  const profile = await requireModuleCapability("sponsorships", "edit");
  if (!isAdmin(profile.role)) return { message: ADMIN_ONLY };
  const parsed = sponsorshipCancelSchema.safeParse({ reason: text(formData, "reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_sponsorship_commitment", { p_id: id, p_reason: parsed.data.reason });
  if (error) return failed("cancel", error);
  revalidateCommitment(id);
  return { ok: "Cancelled." };
}

/** A-1: a separate step on the quotation page; the RPC locks invoice -> quotation -> commitment and re-checks draft. */
export async function linkSponsorshipToQuotation(quotationId: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  await requireModuleAccess("sales_quotations");
  const parsed = sponsorshipLinkSchema.safeParse({
    commitment_id: text(formData, "commitment_id"),
    quotation_id: quotationId,
    expected_amount: text(formData, "expected_amount"),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("link_commitment_to_quotation", {
    p_commitment_id: parsed.data.commitment_id,
    p_quotation_id: parsed.data.quotation_id,
    p_expected_amount: parsed.data.expected_amount === "" ? null : Number(parsed.data.expected_amount),
  });
  if (error) return failed("link", error);
  revalidatePath(`/admin/sales/quotations/${quotationId}`);
  revalidateCommitment(parsed.data.commitment_id);
  return { ok: "Sponsorship reference linked." };
}

export async function unlinkSponsorshipFromQuotation(quotationId: string, commitmentId: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  await requireModuleCapability("sponsorships", "edit");
  await requireModuleAccess("sales_quotations");
  const parsed = sponsorshipUnlinkSchema.safeParse({ commitment_id: commitmentId, quotation_id: quotationId, reason: text(formData, "reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("unlink_commitment_from_quotation", {
    p_commitment_id: parsed.data.commitment_id,
    p_quotation_id: parsed.data.quotation_id,
    p_reason: parsed.data.reason || null,
  });
  if (error) return failed("unlink", error);
  revalidatePath(`/admin/sales/quotations/${quotationId}`);
  revalidateCommitment(commitmentId);
  return { ok: "Sponsorship reference unlinked." };
}

/** M-D1d (D-PD-5): no money effect; the invoice amounts and status never change. Admin role and Sponsorships edit. */
export async function grantOperationalExemption(invoiceId: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  const profile = await requireModuleCapability("sponsorships", "edit");
  if (!isAdmin(profile.role)) return { message: ADMIN_ONLY };
  const parsed = operationalExemptionGrantSchema.safeParse({
    invoice_id: invoiceId,
    reason: text(formData, "reason"),
    reference_no: text(formData, "reference_no"),
    commitment_id: text(formData, "commitment_id"),
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("grant_operational_exemption", {
    p_invoice_id: parsed.data.invoice_id,
    p_reason: parsed.data.reason,
    p_reference_no: parsed.data.reference_no,
    p_commitment_id: parsed.data.commitment_id || null,
  });
  if (error) return failed("grant_exemption", error);
  revalidatePath(`/admin/invoices/${invoiceId}`);
  return { ok: "Exemption granted. The invoice amounts and status are unchanged." };
}

export async function revokeOperationalExemption(invoiceId: string, exemptionId: string, _prev: SponsorshipActionState, formData: FormData): Promise<SponsorshipActionState> {
  const profile = await requireModuleCapability("sponsorships", "edit");
  if (!isAdmin(profile.role)) return { message: ADMIN_ONLY };
  const parsed = operationalExemptionRevokeSchema.safeParse({ exemption_id: exemptionId, invoice_id: invoiceId, reason: text(formData, "reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_operational_exemption", { p_exemption_id: parsed.data.exemption_id, p_reason: parsed.data.reason });
  if (error) return failed("revoke_exemption", error);
  revalidatePath(`/admin/invoices/${invoiceId}`);
  return { ok: "Exemption revoked." };
}
