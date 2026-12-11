"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireRole, requireModuleAccess } from "../../../../lib/auth/session";
import { companySchema, fieldErrors } from "../../../../lib/validation/schemas";
import { ACTIVITY_UNSAVED_NOTICE, LINK_FAILED_NOTICE, withNotice } from "../../../../lib/sales/activity-notice";

export type CompanyFormState = { errors?: Record<string, string>; message?: string };

const FIELDS = [
  "company_name", "registration_no", "industry", "company_type", "address", "postcode",
  "city", "state", "country", "phone", "email", "website", "person_in_charge",
  "pic_position", "pic_phone", "pic_email", "billing_address", "status", "remarks",
];

// Sales CRM Phase 4A handoff — present only when creating a company from a
// Won Opportunity's "Create Company" action.
const HANDOFF_FIELD = "source_opportunity_id";

function readForm(formData: FormData) {
  const o: any = {};
  for (const k of FIELDS) o[k] = String(formData.get(k) ?? "").trim();
  o.status = o.status || "active";
  return o;
}
function toPayload(data: any) {
  const out: any = { ...data };
  for (const k of FIELDS) if (k !== "company_name" && k !== "status" && !out[k]) out[k] = null;
  return out;
}
function mapErr(e: { code?: string; message: string }): CompanyFormState {
  if (e.code === "23505") return { errors: { registration_no: "A company with this registration number already exists." } };
  // N-Q0-1: a database message can name tables, constraints or policies; log the code and show a generic message.
  console.error("company write failed", { code: e.code ?? null });
  return { message: "The company could not be saved. Check the details and try again." };
}

export async function createCompany(_prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const profile = await requireRole("admin");
  // Unconditional, same as every other companies route and matching
  // schedules/actions.ts's identical Sales-handoff precedent — see
  // new/page.tsx's comment for why the earlier presence-only exemption on
  // source_opportunity_id was removed rather than hardened.
  await requireModuleAccess("companies", "edit");
  const parsed = companySchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const sourceOpportunityId = String(formData.get(HANDOFF_FIELD) ?? "").trim() || null;
  // The handoff path also links the new company onto the opportunity, which is an Opportunities write.
  if (sourceOpportunityId) await requireModuleAccess("sales_opportunities", "edit");

  // Sales CRM Phase 4A duplicate safety (Task 5) — scoped to the handoff
  // path only, per instruction not to change the standalone Companies
  // module's own create behavior. No DB unique constraint exists on
  // company_name (only company_id, the generated business code, is
  // unique) or on registration_no despite createCompany's own mapErr()
  // below assuming one -- see DATABASE_AUDIT note in this migration's
  // commit; app-level exact-match check is the only real protection here.
  // N-Q0-1: the opportunity is read before the company is created, so a missing or unreadable one stops here with a
  // clear message instead of leaving a new company with nothing linked to it.
  let handoffLeadMetadataId: string | null = null;
  if (sourceOpportunityId) {
    const { data: opp, error: oppError } = await supabase
      .from("sales_opportunities")
      .select("id, lead_metadata_id")
      .eq("id", sourceOpportunityId)
      .maybeSingle();
    if (oppError) {
      console.error("company handoff opportunity read failed", { code: oppError.code ?? null });
      return { message: "The opportunity could not be loaded. Nothing was created. Try again." };
    }
    if (!opp) return { message: "The opportunity was not found or you cannot edit it. Nothing was created." };
    handoffLeadMetadataId = opp.lead_metadata_id ?? null;

    const { data: existing, error: existingError } = await supabase
      .from("companies")
      .select("id, company_name")
      .is("deleted_at", null)
      .ilike("company_name", parsed.data.company_name)
      .limit(1)
      .maybeSingle();
    if (existingError) {
      console.error("company handoff duplicate check failed", { code: existingError.code ?? null });
      return { message: "Existing companies could not be checked. Nothing was created. Try again." };
    }
    if (existing) {
      return {
        message: `A company named "${existing.company_name}" already exists. Use "Link Existing Company" on the opportunity instead of creating a duplicate.`,
      };
    }
  }

  const { data: created, error } = await supabase.from("companies").insert(toPayload(parsed.data)).select("id").single();
  if (error) return mapErr(error);

  if (sourceOpportunityId && created) {
    const opportunityPath = `/admin/sales/opportunities/${sourceOpportunityId}`;
    // The company exists now; returning to the form would invite a duplicate, so each later
    // failure is reported on the opportunity page through a fixed notice instead.
    // N-Q0-1: RLS filters an update it does not allow to zero rows without an error, so the row count is checked too.
    const { data: linkedRows, error: linkError } = await supabase
      .from("sales_opportunities")
      .update({ company_id: created.id, updated_at: new Date().toISOString() })
      .eq("id", sourceOpportunityId)
      .select("id");
    if (linkError || (linkedRows ?? []).length !== 1) {
      console.error("company handoff opportunity link failed", { code: linkError?.code ?? "no_row_updated" });
      revalidatePath("/admin/companies");
      redirect(withNotice(opportunityPath, LINK_FAILED_NOTICE));
    }
    let activityLogged = true;
    if (handoffLeadMetadataId) {
      const { error: activityError } = await supabase.from("sales_activity").insert({
        lead_metadata_id: handoffLeadMetadataId,
        opportunity_id: sourceOpportunityId,
        type: "company_created",
        note: `Company "${parsed.data.company_name}" created and linked`,
        actor_id: profile.id,
      });
      if (activityError) console.error("company_created activity insert failed", { code: activityError.code });
      activityLogged = !activityError;
    }
    revalidatePath(opportunityPath);
    revalidatePath("/admin/companies");
    redirect(activityLogged ? opportunityPath : withNotice(opportunityPath, ACTIVITY_UNSAVED_NOTICE));
  }

  revalidatePath("/admin/companies");
  redirect("/admin/companies");
}

export async function updateCompany(id: string, _prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  await requireRole("admin");
  await requireModuleAccess("companies", "edit");
  const parsed = companySchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("companies").update(toPayload(parsed.data)).eq("id", id);
  if (error) return mapErr(error);
  revalidatePath("/admin/companies");
  revalidatePath(`/admin/companies/${id}`);
  redirect(`/admin/companies/${id}`);
}

export async function softDeleteCompany(id: string) {
  await requireRole("admin");
  await requireModuleAccess("companies", "edit");
  const supabase = await createSupabaseServerClient();
  await supabase.from("companies").update({ deleted_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/admin/companies");
}

export async function restoreCompany(id: string) {
  await requireRole("admin");
  await requireModuleAccess("companies", "edit");
  const supabase = await createSupabaseServerClient();
  await supabase.from("companies").update({ deleted_at: null }).eq("id", id);
  revalidatePath("/admin/companies");
  revalidatePath(`/admin/companies/${id}`);
}
