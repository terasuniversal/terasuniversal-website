"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, requireModuleCapability } from "../../../../../lib/auth/session";
import {
  opportunityStageSchema,
  opportunityAssignSchema,
  opportunityExpectedCloseSchema,
  opportunityLostSchema,
  salesLeadNoteSchema,
  opportunityCompanyLinkSchema,
  fieldErrors,
} from "../../../../../lib/validation/schemas";
import { sanitizeSearchTerm } from "../../../../../lib/sales/crm";
import { ACTIVITY_UNSAVED_NOTICE, LINK_FAILED_NOTICE, companyLinkNotice, withNotice } from "../../../../../lib/sales/activity-notice";

export type SalesActionState = { message?: string; errors?: Record<string, string> };

function revalidateOpportunity(id: string) {
  revalidatePath(`/admin/sales/opportunities/${id}`);
  revalidatePath("/admin/sales/opportunities");
  revalidatePath("/admin/sales");
}

// The opportunity change is already committed when the timeline write runs (no shared
// transaction), so a failed activity insert is reported as a partial success, never retried.
const ACTIVITY_NOT_RECORDED = "Saved, but the timeline entry could not be recorded. Refresh to check before trying again.";
// SF-FT02 W2 (B5-APP): an update that matched no row (removed, or hidden by RLS) is reported, never followed by a
// timeline entry; database error text is never shown.
const OPPORTUNITY_NOT_UPDATED = "This opportunity was not changed. It may have been removed or you may not have access. Reload the page.";
const OPPORTUNITY_UPDATE_FAILED = "Unable to update the opportunity. Try again.";

async function logActivity(supabase: any, leadMetadataId: string, opportunityId: string, type: string, note: string | null, actorId: string): Promise<boolean> {
  const { error } = await supabase.from("sales_activity").insert({ lead_metadata_id: leadMetadataId, opportunity_id: opportunityId, type, note, actor_id: actorId });
  if (error) console.error("sales opportunity activity insert failed", { type, code: error.code });
  return !error;
}

async function getLeadMetadataId(supabase: any, opportunityId: string): Promise<string | null> {
  const { data } = await supabase.from("sales_opportunities").select("lead_metadata_id").eq("id", opportunityId).maybeSingle();
  return data?.lead_metadata_id ?? null;
}

/** Stage transitions other than Won/Lost (those go through the cascade RPCs below) — admin+ only. */
export async function updateOpportunityStage(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_opportunities", "edit");
  const parsed = opportunityStageSchema.safeParse({ stage: formData.get("stage") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (parsed.data.stage === "won" || parsed.data.stage === "lost") {
    return { message: "Use Mark Won / Mark Lost for won or lost outcomes so the linked quotation and lead stay consistent." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: current } = await supabase.from("sales_opportunities").select("stage, lead_metadata_id").eq("id", opportunityId).maybeSingle();
  if (!current) return { message: "Opportunity not found." };
  if (current.stage === "won" || current.stage === "lost" || current.stage === "cancelled") {
    return { message: `This opportunity is already ${current.stage} — its stage can no longer be changed.` };
  }

  const { error } = await supabase
    .from("sales_opportunities")
    .update({ stage: parsed.data.stage, updated_at: new Date().toISOString() })
    .eq("id", opportunityId);
  if (error) return { message: error.message };

  const logged = await logActivity(supabase, current.lead_metadata_id, opportunityId, "status_changed", `Stage changed to ${parsed.data.stage}`, profile.id);

  revalidateOpportunity(opportunityId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED };
  return {};
}

/** admin+ only, per sales_opportunities RLS. */
export async function assignOpportunity(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireModuleCapability("sales_opportunities", "edit");
  const parsed = opportunityAssignSchema.safeParse({ assigned_to: formData.get("assigned_to") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const assignedTo = parsed.data.assigned_to || null;

  const supabase = await createSupabaseServerClient();
  const leadMetadataId = await getLeadMetadataId(supabase, opportunityId);
  const { data: updated, error } = await supabase
    .from("sales_opportunities")
    .update({ assigned_to: assignedTo, updated_at: new Date().toISOString() })
    .eq("id", opportunityId)
    .select("id");
  if (error) return { message: OPPORTUNITY_UPDATE_FAILED };
  if (!updated || updated.length === 0) return { message: OPPORTUNITY_NOT_UPDATED };

  let assigneeName = "Unassigned";
  if (assignedTo) {
    const { data: assignee } = await supabase.from("profiles").select("full_name").eq("id", assignedTo).maybeSingle();
    assigneeName = assignee?.full_name || "a staff member";
  }
  const logged = leadMetadataId ? await logActivity(supabase, leadMetadataId, opportunityId, "assigned", `Assigned to ${assigneeName}`, profile.id) : true;

  revalidateOpportunity(opportunityId);
  if (!logged) return { message: ACTIVITY_NOT_RECORDED };
  return {};
}

/** Expected close date + probability — admin+ only. */
export async function setOpportunityExpectedClose(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  await requireModuleCapability("sales_opportunities", "edit");
  const parsed = opportunityExpectedCloseSchema.safeParse({
    expected_close_date: formData.get("expected_close_date") ?? "",
    probability: formData.get("probability") || null,
  });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: updated, error } = await supabase
    .from("sales_opportunities")
    .update({
      expected_close_date: parsed.data.expected_close_date || null,
      probability: parsed.data.probability ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", opportunityId)
    .select("id");
  if (error) return { message: OPPORTUNITY_UPDATE_FAILED };
  if (!updated || updated.length === 0) return { message: OPPORTUNITY_NOT_UPDATED };

  revalidateOpportunity(opportunityId);
  return {};
}

/** Task 12: lost flow — delegates to the mark_opportunity_lost() cascade RPC (requires a reason, cascades the lead too). */
export async function markOpportunityLost(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  await requireModuleCapability("sales_opportunities", "edit");
  const parsed = opportunityLostSchema.safeParse({ lost_reason: formData.get("lost_reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("mark_opportunity_lost", {
    p_opportunity_id: opportunityId,
    p_reason: parsed.data.lost_reason,
  });
  if (error) return { message: error.message };

  revalidateOpportunity(opportunityId);
  revalidatePath("/admin/sales/leads");
  return {};
}

/** Notes — editor+ (same rationale as Lead Detail's addLeadNote). */
export async function addOpportunityNote(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_opportunities", "edit");
  const parsed = salesLeadNoteSchema.safeParse({ note: formData.get("note") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const leadMetadataId = await getLeadMetadataId(supabase, opportunityId);
  const { error } = await supabase
    .from("sales_activity")
    .insert({ lead_metadata_id: leadMetadataId, opportunity_id: opportunityId, type: "note_added", note: parsed.data.note, actor_id: profile.id });
  if (error) return { message: error.message };

  revalidateOpportunity(opportunityId);
  return {};
}

// --------------------------------------------------------------------
// Phase 4A — Company linking (Client Onboarding)
// --------------------------------------------------------------------

export interface CompanyCandidate {
  id: string;
  company_id: string;
  company_name: string;
  industry: string | null;
  person_in_charge: string | null;
}

/**
 * Manual search for "Link Existing Company" — editor+ (read-only; the
 * mutation itself, linkCompany(), stays admin+). Exact-name/registration
 * matching for the auto-suggested candidate happens server-side in
 * opportunities/[id]/page.tsx; this is the broader manual search a staff
 * member falls back to when there's no suggestion or it's the wrong one.
 */
export async function searchCompaniesForLink(_prev: CompanyCandidate[], formData: FormData): Promise<CompanyCandidate[]> {
  await requireRole("editor");
  await requireModuleAccess("sales_opportunities");
  const term = sanitizeSearchTerm(String(formData.get("q") ?? ""));
  if (!term) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("companies")
    .select("id, company_id, company_name, industry, person_in_charge")
    .is("deleted_at", null)
    .ilike("company_name", `%${term}%`)
    .order("company_name")
    .limit(10);
  return (data ?? []) as CompanyCandidate[];
}

/**
 * Confirms a Company link chosen by staff (either the auto-suggested exact
 * match or a manual search result). A plain form action (no useActionState)
 * since each candidate row is its own single-button form, so every outcome
 * comes back to the opportunity page as a fixed notice.
 *
 * SF-UX02 ONB-1: the write goes through public.link_opportunity_company only.
 * sales_opportunities_update deliberately excludes Won rows, so a direct
 * UPDATE was filtered to zero rows; the RPC sets company_id + updated_at and
 * writes the company_linked timeline entry in the same transaction.
 */
export async function linkCompany(opportunityId: string, formData: FormData): Promise<void> {
  await requireModuleCapability("sales_opportunities", "edit");
  const opportunityPath = `/admin/sales/opportunities/${opportunityId}`;
  const parsed = opportunityCompanyLinkSchema.safeParse({
    opportunity_id: opportunityId,
    company_id: String(formData.get("company_id") ?? "").trim(),
  });
  if (!parsed.success) redirect(withNotice(opportunityPath, LINK_FAILED_NOTICE));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("link_opportunity_company", {
    p_opportunity_id: parsed.data.opportunity_id,
    p_company_id: parsed.data.company_id,
  });
  if (error) {
    const notice = companyLinkNotice(error);
    // N-Q0-1: log the code only; database text never reaches the page.
    if (notice === LINK_FAILED_NOTICE) console.error("opportunity company link failed", { code: error.code ?? null });
    redirect(withNotice(opportunityPath, notice));
  }
  const status = (data as { status?: unknown } | null)?.status;
  if (status === "already_linked_same") redirect(withNotice(opportunityPath, "link-same"));
  if (status !== "linked") {
    console.error("opportunity company link failed", { code: "unexpected_status" });
    redirect(withNotice(opportunityPath, LINK_FAILED_NOTICE));
  }
  revalidateOpportunity(opportunityId);
}
