"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireRole, requireModuleAccess } from "../../../../lib/auth/session";
import { companySchema, fieldErrors } from "../../../../lib/validation/schemas";
import { COMPANY_DUPLICATE_MESSAGE, LINK_FAILED_NOTICE, LINK_NOTICES, companyLinkNotice } from "../../../../lib/sales/activity-notice";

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
  await requireRole("admin");
  // Unconditional, same as every other companies route and matching
  // schedules/actions.ts's identical Sales-handoff precedent — see
  // new/page.tsx's comment for why the earlier presence-only exemption on
  // source_opportunity_id was removed rather than hardened.
  await requireModuleAccess("companies", "edit");
  const parsed = companySchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createSupabaseServerClient();
  const sourceOpportunityId = String(formData.get(HANDOFF_FIELD) ?? "").trim() || null;

  if (sourceOpportunityId) {
    // The handoff path also links the new company onto the opportunity, which is an Opportunities write.
    await requireModuleAccess("sales_opportunities", "edit");
    // SF-UX02 ONB-1: create + link + company_created timeline entry run in ONE transaction inside
    // public.create_company_and_link_opportunity, so a failed link can never leave an orphan company. Duplicate
    // detection (normalised name, registration number) happens there under the shared q1c name lock; every refusal
    // means nothing was created, so the outcome is returned to this form.
    const { data, error } = await supabase.rpc("create_company_and_link_opportunity", {
      p_opportunity_id: sourceOpportunityId,
      p_company: toPayload(parsed.data),
    });
    if (error) {
      if (error.message === "onb1_duplicate_name" || error.message === "onb1_duplicate_regno") {
        return { message: COMPANY_DUPLICATE_MESSAGE };
      }
      const notice = companyLinkNotice(error);
      // N-Q0-1: log the code only; database text never reaches the page.
      if (notice === LINK_FAILED_NOTICE) console.error("company handoff create failed", { code: error.code ?? null });
      return { message: LINK_NOTICES[notice].message };
    }
    if ((data as { status?: unknown } | null)?.status !== "created_linked") {
      console.error("company handoff create failed", { code: "unexpected_status" });
      return { message: LINK_NOTICES[LINK_FAILED_NOTICE].message };
    }
    const opportunityPath = `/admin/sales/opportunities/${sourceOpportunityId}`;
    revalidatePath(opportunityPath);
    revalidatePath("/admin/companies");
    redirect(opportunityPath);
  }

  // Standalone create is unchanged by ONB-1.
  const { error } = await supabase.from("companies").insert(toPayload(parsed.data)).select("id").single();
  if (error) return mapErr(error);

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
