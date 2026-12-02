"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireModuleCapability } from "../../../../lib/auth/session";
import { assessorSchema, fieldErrors } from "../../../../lib/validation/schemas";
import { recordCrmAudit } from "../../../../lib/audit/crm";

export type AssessorFormState = { errors?: Record<string, string>; message?: string };

function readForm(formData: FormData) {
  const v = (k: string) => String(formData.get(k) ?? "").trim();
  return {
    full_name: v("full_name"),
    ic_passport_no: v("ic_passport_no"),
    phone: v("phone"),
    email: v("email"),
    organization: v("organization"),
    qualification: v("qualification"),
    notes: v("notes"),
    status: (v("status") || "active") as "active" | "inactive",
  };
}

function toPayload(data: any) {
  const out: any = {
    full_name: data.full_name,
    ic_passport_no: data.ic_passport_no || null,
    phone: data.phone || null,
    email: data.email || null,
    organization: data.organization || null,
    qualification: data.qualification || null,
    notes: data.notes || null,
    is_active: data.status === "active",
  };
  return out;
}

function mapErr(error: { code?: string; message: string }): AssessorFormState {
  if (error.code === "23505") {
    if (error.message.includes("assessors_active_email_unique")) {
      return { errors: { email: "An active assessor with this email already exists." } };
    }
    if (error.message.includes("assessors_active_ic_unique")) {
      return { errors: { ic_passport_no: "An active assessor with this IC / Passport already exists." } };
    }
    return { errors: { _form: "Duplicate value." } };
  }
  return { message: error.message };
}

/** Audit summaries are bounded (300); free-text names are clipped so a long name never voids the audit event. */
function clip(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

async function guard() {
  // T1: Admin, or an Editor with Custom access + Assessors Edit (Training Ops Staff).
  // Mirrors the RLS write policies (app.can_manage_assessors = app.can_module('assessors', 'edit')).
  return requireModuleCapability("assessors", "edit");
}

export async function createAssessor(_prev: AssessorFormState, formData: FormData): Promise<AssessorFormState> {
  await guard();
  const parsed = assessorSchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: created, error } = await supabase
    .from("assessors")
    .insert(toPayload(parsed.data))
    .select("id, full_name")
    .single();
  if (error) return mapErr(error);

  // SF-16: the row is already saved (and row-audited by trg_assessors_audit); the event is written with the verified
  // session actor. A failed event is logged without PII by the audit core and does not undo the saved row.
  await recordCrmAudit({ action: "assessor_created", entityType: "assessors", entityId: created.id, summary: `Assessor ${clip(created.full_name)} created`, metadata: { is_active: true } });

  revalidatePath("/admin/assessors");
  redirect("/admin/assessors");
}

export async function updateAssessor(id: string, _prev: AssessorFormState, formData: FormData): Promise<AssessorFormState> {
  await guard();
  const parsed = assessorSchema.safeParse(readForm(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: current } = await supabase.from("assessors").select("id, full_name, is_active").eq("id", id).single();
  if (!current) return { message: "Assessor not found." };

  const { error } = await supabase.from("assessors").update(toPayload(parsed.data)).eq("id", id);
  if (error) return mapErr(error);

  const wasActive = !!current.is_active;
  const nowActive = parsed.data.status === "active";
  let action: "assessor_updated" | "assessor_activated" | "assessor_deactivated" = "assessor_updated";
  if (wasActive !== nowActive) action = nowActive ? "assessor_activated" : "assessor_deactivated";

  await recordCrmAudit({ action, entityType: "assessors", entityId: id, summary: `Assessor ${clip(current.full_name)} ${action.replace("assessor_", "")}`, metadata: { is_active: nowActive } });

  revalidatePath("/admin/assessors");
  revalidatePath(`/admin/assessors/${id}`);
  redirect(`/admin/assessors/${id}`);
}

/** Quick Activate/Deactivate toggle (list + detail). Deactivate is the
 *  approved replacement for hard delete; a deactivated assessor keeps its
 *  historical schedule assignments. */
export async function setAssessorActive(id: string, active: boolean) {
  await guard();
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("assessors").select("id, full_name, is_active").eq("id", id).single();
  if (!row || !!row.is_active === active) return;

  const { error } = await supabase.from("assessors").update({ is_active: active }).eq("id", id);
  if (error) return;

  const action = active ? "assessor_activated" : "assessor_deactivated";
  await recordCrmAudit({ action, entityType: "assessors", entityId: id, summary: `Assessor ${clip(row.full_name)} ${action.replace("assessor_", "")}`, metadata: { is_active: active } });

  revalidatePath("/admin/assessors");
  revalidatePath(`/admin/assessors/${id}`);
}
