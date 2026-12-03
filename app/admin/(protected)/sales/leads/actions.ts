"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, requireModuleCapability } from "../../../../../lib/auth/session";
import { isSuperAdmin } from "../../../../../lib/auth/rbac";
import { redirect } from "next/navigation";
import { formatMalaysiaDateTime } from "../../../../../lib/date-time";
import {
  salesLeadStatusSchema,
  salesLeadCreateSchema,
  salesLeadAssignSchema,
  salesLeadNoteSchema,
  salesLeadFollowUpSchema,
  convertLeadToOpportunitySchema,
  fieldErrors,
  leadAttributionSchema,
  salesLeadQualificationSchema,
  salesLeadTemperatureSchema,
  salesLeadContactUpdateSchema,
  salesLeadContactTargetSchema,
} from "../../../../../lib/validation/schemas";
import { LOST_REASON_LABELS, type SalesCrmLostReason } from "../../../../../lib/sales/crm";
import { DISQUALIFICATION_REASONS, DISQUALIFICATION_REASON_LABELS, QUALIFICATION_REASONS, QUALIFICATION_REASON_LABELS } from "../../../../../lib/sales/qualification";
import { parseFollowUpDateTimeLocal } from "../../../../../lib/sales/follow-up-date";
import { leadStatusChangeBlock } from "../../../../../lib/sales/lead-status";
import { mapContactRpcError, type LeadContactErrorKind } from "../../../../../lib/sales/lead-contact";

export type SalesActionState = {
  message?: string;
  errors?: Record<string, string>;
  status?: "success" | "error";
  /** Submitted text values echoed back on failure so the form can re-populate itself (UAT F-U11). */
  values?: Record<string, string>;
};

const LEAD_CREATE_FIELDS = ["contact_name", "company_name", "email", "phone", "course_interest", "notes", "source_channel", "campaign_id", "attribution_notes"] as const;

export async function createLead(
  _prev: SalesActionState,
  formData: FormData,
): Promise<SalesActionState> {
  await requireRole("editor");
  await requireModuleAccess("sales_leads", "edit");

  const parsed = salesLeadCreateSchema.safeParse({
    contact_name: formData.get("contact_name"),
    company_name: formData.get("company_name") ?? "",
    email: formData.get("email"),
    phone: formData.get("phone"),
    course_interest: formData.get("course_interest") ?? "",
    notes: formData.get("notes") ?? "",
    source_channel: formData.get("source_channel") ?? "",
    campaign_id: formData.get("campaign_id") ?? "",
    attribution_notes: formData.get("attribution_notes") ?? "",
  });
  // Echo only the form's own text fields (bounded by the form's maxLength), never anything server-derived.
  const values = Object.fromEntries(LEAD_CREATE_FIELDS.map((k) => {
    const v = formData.get(k);
    return [k, typeof v === "string" ? v.slice(0, 3000) : ""];
  }));
  if (!parsed.success) return { errors: fieldErrors(parsed.error), values };

  const supabase = await createSupabaseServerClient();
  const { data: leadId, error } = await supabase.rpc("create_internal_sales_lead", {
    p_contact_name: parsed.data.contact_name,
    p_email: parsed.data.email || null,
    p_phone: parsed.data.phone || null,
    p_company_name: parsed.data.company_name || null,
    p_course_interest: parsed.data.course_interest || null,
    p_notes: parsed.data.notes || null,
    p_source_channel: parsed.data.source_channel || null,
    p_campaign_id: parsed.data.campaign_id || null,
    p_attribution_notes: parsed.data.attribution_notes || null,
  });

  if (error || !leadId) {
    if (error?.message?.includes("contact_method_required")) return { message: "Enter an email address or phone number.", values };
    if (error?.message?.includes("invalid_email")) return { message: "Enter a valid email address.", values };
    if (error?.message?.includes("invalid_attribution_source")) return { message: "Select a valid source channel.", values };
    // Never surface raw RPC text (UAT F-U1 / CLAUDE.md §15): authorization failures get a clear, generic message.
    if (error?.code === "42501" || /forbidden/i.test(error?.message ?? "")) return { message: "You don't have permission to create leads.", values };
    if (error) console.error("createLead: create_internal_sales_lead failed", { code: error.code });
    return { message: "Unable to create the lead. Please try again.", values };
  }

  revalidatePath("/admin/sales/leads");
  revalidatePath("/admin/sales");
  redirect(`/admin/sales/leads/${leadId}`);
}

export async function setLeadAttribution(leadMetadataId: string, formData: FormData): Promise<void> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_leads", "edit");
  const parsed = leadAttributionSchema.safeParse({ source: formData.get("source"), campaign_id: formData.get("campaign_id") ?? "", utm_source: formData.get("utm_source") ?? "", utm_medium: formData.get("utm_medium") ?? "", utm_campaign: formData.get("utm_campaign") ?? "", utm_content: formData.get("utm_content") ?? "", utm_term: formData.get("utm_term") ?? "", notes: formData.get("notes") ?? "" });
  if (!parsed.success) redirect(`/admin/sales/leads/${leadMetadataId}?attributionError=${encodeURIComponent("Please enter valid attribution details.")}`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("sales_lead_attributions").upsert({ lead_metadata_id: leadMetadataId, source: parsed.data.source, campaign_id: parsed.data.campaign_id || null, utm_source: parsed.data.utm_source || null, utm_medium: parsed.data.utm_medium || null, utm_campaign: parsed.data.utm_campaign || null, utm_content: parsed.data.utm_content || null, utm_term: parsed.data.utm_term || null, notes: parsed.data.notes || null }, { onConflict: "lead_metadata_id" });
  if (error) redirect(`/admin/sales/leads/${leadMetadataId}?attributionError=${encodeURIComponent("Unable to save marketing attribution.")}`);
  const logged = await logActivity(supabase, leadMetadataId, "note_added", `Marketing attribution updated by ${profile.full_name ?? "staff"}`, profile.id);
  revalidateLead(leadMetadataId);
  if (!logged) redirect(`/admin/sales/leads/${leadMetadataId}?attributionError=${encodeURIComponent(ACTIVITY_NOT_RECORDED)}`);
  redirect(`/admin/sales/leads/${leadMetadataId}?attributionSaved=1`);
}

function revalidateLead(id: string) {
  revalidatePath(`/admin/sales/leads/${id}`);
  revalidatePath("/admin/sales/leads");
  revalidatePath("/admin/sales");
}

// The change itself is already committed when the timeline write runs (separate statements, no
// transaction), so a failed activity insert is reported as a partial success, never retried here.
const ACTIVITY_NOT_RECORDED = "Saved, but the timeline entry could not be recorded. Refresh to check before trying again.";
// SF-FT02 W2 (B5-APP): an update that matched no row (removed, or hidden by RLS) is reported, never followed by a
// timeline entry; database error text is never shown.
const LEAD_NOT_UPDATED = "This lead was not changed. It may have been removed or you may not have access. Reload the page.";
const LEAD_UPDATE_FAILED = "Unable to update the lead. Try again.";

async function logActivity(
  supabase: any,
  leadMetadataId: string,
  type: string,
  note: string | null,
  actorId: string,
  metadata?: Record<string, unknown>
): Promise<boolean> {
  const { error } = await supabase.from("sales_activity").insert({ lead_metadata_id: leadMetadataId, type, note, actor_id: actorId, ...(metadata ? { metadata } : {}) });
  if (error) console.error("sales lead activity insert failed", { type, code: error.code });
  return !error;
}

/** Status transitions (incl. Mark Lost) — admin+ only, per sales_lead_metadata's RLS. Won is refused here: it is set only by accept_quotation(). */
export async function updateLeadStatus(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_leads", "edit");
  const parsed = salesLeadStatusSchema.safeParse({
    status: formData.get("status"),
    lost_reason: formData.get("lost_reason") ?? "",
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { status, lost_reason } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: currentLead, error: currentError } = await supabase.from("sales_lead_metadata").select("status").eq("id", leadMetadataId).maybeSingle();
  if (currentError) return { message: "Unable to load the lead. Try again." };
  if (!currentLead) return { message: "Lead not found." };
  const blocked = leadStatusChangeBlock(currentLead.status, status);
  if (blocked) return { message: blocked };
  // An already-won lead keeps its original won_at; re-submitting Won changes nothing.
  if (currentLead.status === "won" && status === "won") return {};

  const patch: Record<string, unknown> = {
    status,
    updated_at: new Date().toISOString(),
    lost_reason: status === "lost" ? lost_reason : null,
    won_at: status === "won" ? new Date().toISOString() : null,
  };
  // Conditional on the status just read, so a change made in between (for
  // example a quotation being accepted) is not overwritten.
  const { data: updated, error } = await supabase.from("sales_lead_metadata").update(patch).eq("id", leadMetadataId).eq("status", currentLead.status).select("id").maybeSingle();
  if (error) return { message: error.message };
  if (!updated) return { message: "This lead changed while you were working. Refresh and try again." };

  const activityType = status === "won" ? "won" : status === "lost" ? "lost" : "status_changed";
  const note =
    status === "lost" && lost_reason
      ? `Marked lost — reason: ${LOST_REASON_LABELS[lost_reason as SalesCrmLostReason]}`
      : `Status changed to ${status.replace(/_/g, " ")}`;
  const logged = await logActivity(supabase, leadMetadataId, activityType, note, profile.id);

  revalidateLead(leadMetadataId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED, status: "error" };
  return {};
}

/** Assignment — admin+ only, per sales_lead_metadata's RLS. */
export async function assignLead(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_leads", "edit");
  const parsed = salesLeadAssignSchema.safeParse({ assigned_to: formData.get("assigned_to") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const assignedTo = parsed.data.assigned_to || null;

  const supabase = await createSupabaseServerClient();
  const { data: updated, error } = await supabase
    .from("sales_lead_metadata")
    .update({ assigned_to: assignedTo, updated_at: new Date().toISOString() })
    .eq("id", leadMetadataId)
    .select("id");
  if (error) return { message: LEAD_UPDATE_FAILED };
  if (!updated || updated.length === 0) return { message: LEAD_NOT_UPDATED };

  let assigneeName = "Unassigned";
  if (assignedTo) {
    const { data: assignee } = await supabase.from("profiles").select("full_name").eq("id", assignedTo).maybeSingle();
    assigneeName = assignee?.full_name || "a staff member";
  }
  const logged = await logActivity(supabase, leadMetadataId, "assigned", `Assigned to ${assigneeName}`, profile.id);

  revalidateLead(leadMetadataId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED, status: "error" };
  return {};
}

/** Follow-up date/priority — admin+ only, per sales_lead_metadata's RLS. */
export async function setLeadFollowUp(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_leads", "edit");
  const parsed = salesLeadFollowUpSchema.safeParse({
    follow_up_at: formData.get("follow_up_at") ?? "",
    priority: formData.get("priority") || undefined,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error), status: "error" };
  const dateResult = parseFollowUpDateTimeLocal(parsed.data.follow_up_at ?? "");
  if (!dateResult.valid) return { errors: { follow_up_at: "Enter a valid follow-up date and time." }, status: "error" };
  const followUpAt = dateResult.value;

  const supabase = await createSupabaseServerClient();
  const { data: existing, error: readError } = await supabase.from("sales_lead_metadata").select("priority").eq("id", leadMetadataId).maybeSingle();
  if (readError) return { message: "Unable to load the lead. Try again.", status: "error" };
  if (!existing) return { message: LEAD_NOT_UPDATED, status: "error" };
  const patch: Record<string, unknown> = { follow_up_at: followUpAt, updated_at: new Date().toISOString() };
  if (parsed.data.priority) patch.priority = parsed.data.priority;
  const { data: updated, error } = await supabase.from("sales_lead_metadata").update(patch).eq("id", leadMetadataId).select("id");
  if (error) return { message: "Unable to update the follow-up. Try again.", status: "error" };
  if (!updated || updated.length === 0) return { message: LEAD_NOT_UPDATED, status: "error" };

  let logged = true;
  if (followUpAt) {
    logged = await logActivity(
      supabase,
      leadMetadataId,
      "followup_scheduled",
      `Follow-up set for ${formatMalaysiaDateTime(followUpAt)}`,
      profile.id
    );
  }
  if (parsed.data.priority && existing?.priority && existing.priority !== parsed.data.priority) {
    logged = (await logActivity(supabase, leadMetadataId, "priority_changed", `Priority changed to ${parsed.data.priority}`, profile.id, { old_value: existing.priority, new_value: parsed.data.priority })) && logged;
  }

  revalidateLead(leadMetadataId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED, status: "error" };
  const returnTo = formData.get("return_to");
  if (typeof returnTo === "string" && returnTo.startsWith("/admin/sales/follow-ups")) {
    const separator = returnTo.includes("?") ? "&" : "?";
    redirect(`${returnTo}${separator}feedback=${followUpAt ? "saved" : "cleared"}`);
  }
  return { message: followUpAt ? "Follow-up saved." : "Follow-up cleared.", status: "success" };
}

const QUALIFICATION_REASON_SET = new Set<string>(QUALIFICATION_REASONS);
const DISQUALIFICATION_REASON_SET = new Set<string>(DISQUALIFICATION_REASONS);

export async function updateLeadQualification(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_leads", "edit");
  const parsed = salesLeadQualificationSchema.safeParse({
    qualification_status: formData.get("qualification_status"),
    reason: formData.get("reason") ?? "",
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { qualification_status, reason } = parsed.data;
  const reasonValue = reason ?? "";
  if (qualification_status === "qualified" && !QUALIFICATION_REASON_SET.has(reasonValue)) return { message: "Select a valid qualification reason." };
  if (qualification_status === "unqualified" && !DISQUALIFICATION_REASON_SET.has(reasonValue)) return { message: "Select a valid disqualification reason." };
  if (qualification_status === "pending" && reasonValue) return { message: "Pending Leads cannot have a qualification reason." };

  const supabase = await createSupabaseServerClient();
  const { data: current, error: readError } = await supabase.from("sales_lead_metadata").select("qualification_status, qualification_reason, disqualification_reason").eq("id", leadMetadataId).maybeSingle();
  if (readError) return { message: "Unable to load the lead. Try again." };
  if (!current) return { message: "Lead not found." };
  if (current.qualification_status === qualification_status && (current.qualification_reason ?? current.disqualification_reason ?? null) === (reasonValue || null)) return {};

  const patch = {
    qualification_status,
    qualification_reason: qualification_status === "qualified" ? reasonValue : null,
    disqualification_reason: qualification_status === "unqualified" ? reasonValue : null,
    qualification_changed_at: new Date().toISOString(),
    qualification_changed_by: profile.id,
    updated_at: new Date().toISOString(),
  };
  const { data: updated, error } = await supabase.from("sales_lead_metadata").update(patch).eq("id", leadMetadataId).select("id");
  if (error) return { message: LEAD_UPDATE_FAILED };
  if (!updated || updated.length === 0) return { message: LEAD_NOT_UPDATED };
  const oldValue = current.qualification_status;
  const label = qualification_status === "qualified" ? QUALIFICATION_REASON_LABELS[reasonValue as keyof typeof QUALIFICATION_REASON_LABELS] : qualification_status === "unqualified" ? DISQUALIFICATION_REASON_LABELS[reasonValue as keyof typeof DISQUALIFICATION_REASON_LABELS] : null;
  const logged = await logActivity(supabase, leadMetadataId, "qualification_changed", `Qualification changed to ${qualification_status}${label ? ` — ${label}` : ""}`, profile.id, { old_value: oldValue, new_value: qualification_status, reason: reasonValue || null });
  revalidateLead(leadMetadataId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED, status: "error" };
  return {};
}

export async function updateLeadTemperature(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_leads", "edit");
  const parsed = salesLeadTemperatureSchema.safeParse({ temperature: formData.get("temperature") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const nextTemperature = parsed.data.temperature || null;
  const supabase = await createSupabaseServerClient();
  const { data: current, error: readError } = await supabase.from("sales_lead_metadata").select("temperature").eq("id", leadMetadataId).maybeSingle();
  if (readError) return { message: "Unable to load the lead. Try again." };
  if (!current) return { message: "Lead not found." };
  if ((current.temperature ?? null) === nextTemperature) return {};
  const { data: updated, error } = await supabase.from("sales_lead_metadata").update({ temperature: nextTemperature, updated_at: new Date().toISOString() }).eq("id", leadMetadataId).select("id");
  if (error) return { message: LEAD_UPDATE_FAILED };
  if (!updated || updated.length === 0) return { message: LEAD_NOT_UPDATED };
  const logged = await logActivity(supabase, leadMetadataId, "temperature_changed", `Temperature changed to ${nextTemperature ?? "Not set"}`, profile.id, { old_value: current.temperature, new_value: nextTemperature });
  revalidateLead(leadMetadataId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED, status: "error" };
  return {};
}

/**
 * Notes — editor+ (lower bar than status/assignment, per sales_activity's
 * own RLS: adding a note doesn't change the lead's pipeline disposition).
 * Append-only: this always inserts a new activity row, never edits one.
 */
export async function addLeadNote(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_leads", "edit");
  const parsed = salesLeadNoteSchema.safeParse({ note: formData.get("note") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("sales_activity")
    .insert({ lead_metadata_id: leadMetadataId, type: "note_added", note: parsed.data.note, actor_id: profile.id });
  if (error) return { message: error.message };

  revalidateLead(leadMetadataId);
  return {};
}

/**
 * Task 3: Convert Lead to Opportunity — admin+ (matches the RLS floor on
 * sales_opportunities itself). Delegates the whole cascade (duplicate
 * check, snapshot, opportunity_created activity) to the
 * convert_lead_to_opportunity() SECURITY DEFINER RPC so the guard against a
 * second opportunity for the same lead is enforced atomically at the
 * database, not just re-checked in this action.
 */
export async function convertLeadToOpportunity(
  leadMetadataId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  await requireModuleCapability("sales_leads", "edit");
  const parsed = convertLeadToOpportunitySchema.safeParse({
    title: formData.get("title"),
    expected_close_date: formData.get("expected_close_date") ?? "",
    estimated_value: formData.get("estimated_value") || null,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: opportunityId, error } = await supabase.rpc("convert_lead_to_opportunity", {
    p_lead_metadata_id: leadMetadataId,
    p_title: parsed.data.title,
    p_expected_close_date: parsed.data.expected_close_date || null,
    p_estimated_value: parsed.data.estimated_value ?? null,
  });

  if (error) {
    if (error.message?.includes("opportunity_already_exists")) {
      return { message: "This lead has already been converted to an opportunity." };
    }
    return { message: error.message };
  }

  revalidateLead(leadMetadataId);
  revalidatePath("/admin/sales/opportunities");
  redirect(`/admin/sales/opportunities/${opportunityId}`);
}

/**
 * Super-Admin-only Test/Demo classification. Excludes a lead (and its whole
 * opportunity/quotation chain via DB propagation) from every operational
 * Sales KPI/report/export. Ordinary Sales staff and admins cannot mark real
 * revenue as test — the DB RPC enforces current_role() = 'super_admin' as the
 * real boundary; this app guard is defense in depth.
 */
export async function markLeadTest(leadMetadataId: string, isTest: boolean): Promise<SalesActionState> {
  const profile = await requireRole("admin");
  await requireModuleAccess("sales_leads", "edit");
  if (!isSuperAdmin(profile.role)) return { message: "Only Super Admin can change test/demo classification." };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_lead_test", { p_lead_metadata_id: leadMetadataId, p_is_test: isTest });
  if (error) {
    if (/forbidden/i.test(error.message)) return { message: "Only Super Admin can change test/demo classification." };
    if (/lead_not_found/i.test(error.message)) return { message: "Lead not found." };
    return { message: error.message };
  }
  revalidateLead(leadMetadataId);
  return {};
}

export type LeadContactActionState = SalesActionState & { kind?: LeadContactErrorKind };

/**
 * Corrects the contact details of an enquiry, proposal-request or internal lead through the
 * update_sales_lead_contact RPC. The original submission is never modified: the RPC stores one
 * complete corrected record per lead. The RPC repeats the role and module checks, so this
 * guard is not the only line of defence. Errors are mapped to fixed messages and logged by
 * code only, because the submitted values are personal data.
 */
export async function updateLeadContact(
  leadMetadataId: string,
  expectedVersion: number | null,
  _prev: LeadContactActionState,
  formData: FormData,
): Promise<LeadContactActionState> {
  await requireRole("editor");
  await requireModuleAccess("sales_leads", "edit");

  const target = salesLeadContactTargetSchema.safeParse({ lead_metadata_id: leadMetadataId, expected_version: expectedVersion });
  if (!target.success) return { status: "error", message: "This lead could not be updated. Reload the page.", kind: "error" };

  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };
  const parsed = salesLeadContactUpdateSchema.safeParse({
    contact_name: text("contact_name"),
    company: text("company"),
    email: text("email"),
    phone: text("phone"),
  });
  if (!parsed.success) return { status: "error", errors: fieldErrors(parsed.error), kind: "invalid" };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("update_sales_lead_contact", {
    p_lead_metadata_id: target.data.lead_metadata_id,
    p_expected_version: target.data.expected_version,
    p_contact_name: parsed.data.contact_name,
    p_company: parsed.data.company || null,
    p_email: parsed.data.email || null,
    p_phone: parsed.data.phone || null,
  });

  if (error || typeof data !== "number") {
    const mapped = mapContactRpcError(error);
    console.error("update_sales_lead_contact failed", { code: error?.code ?? null, kind: mapped.kind });
    return { status: "error", message: mapped.message, kind: mapped.kind };
  }

  revalidatePath(`/admin/sales/leads/${target.data.lead_metadata_id}`);
  revalidatePath("/admin/sales/leads");
  revalidatePath("/admin/sales/follow-ups");
  revalidatePath("/admin/sales");
  return { status: "success", message: "Contact details updated." };
}
