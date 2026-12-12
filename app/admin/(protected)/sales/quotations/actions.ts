"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireModuleCapability } from "../../../../../lib/auth/session";
import {
  quotationHeaderSchema,
  quotationRejectSchema,
  quotationRequestSchema,
  quotationDraftVersionSchema,
  voidQuotationSchema,
  financeQuotationIntakeSchema,
  fieldErrors,
  type QuotationHeaderInput,
} from "../../../../../lib/validation/schemas";
import type { Database, Json } from "../../../../../lib/supabase/database.types";
import { canonicalizePackageSnapshot, commercialName, type CourseCommercialProfileData, type PackageIncludeSnapshot } from "../../../../../lib/sales/course-commercial";
import { runQuotationRevision } from "../../../../../lib/sales/quotation-revision";
import { runQuotationAccept, quotationRpcErrorMessage } from "../../../../../lib/sales/quotation-workflow";
import type { VoidDialogState } from "../../../../../components/admin/VoidDocumentDialog";
import { buildIlikeOrFilter } from "../../../../../lib/search";

export type SalesActionState = {
  message?: string;
  errors?: Record<string, string>;
  /** Finance intake only: the open opportunity that blocked it (number from the RPC DETAIL, id when quotable). */
  duplicate?: { opportunity_no: string; opportunity_id: string | null };
};

function revalidateQuotation(id: string, opportunityId?: string | null) {
  revalidatePath(`/admin/sales/quotations/${id}`);
  revalidatePath("/admin/sales/quotations");
  if (opportunityId) revalidatePath(`/admin/sales/opportunities/${opportunityId}`);
  revalidatePath("/admin/sales");
}

function parseItemsField(raw: FormDataEntryValue | null): unknown[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseHeaderForm(formData: FormData) {
  return quotationHeaderSchema.safeParse({
    customer_company_name: formData.get("customer_company_name") ?? "",
    customer_contact_name: formData.get("customer_contact_name") ?? "",
    customer_registration_no: formData.get("customer_registration_no") ?? "",
    customer_email: formData.get("customer_email") ?? "",
    customer_phone: formData.get("customer_phone") ?? "",
    billing_address: formData.get("billing_address") ?? "",
    training_service_address: formData.get("training_service_address") ?? "",
    valid_until: formData.get("valid_until") ?? "",
    currency: formData.get("currency") || "MYR",
    discount: formData.get("discount") || 0,
    sst_applicable: formData.get("sst_applicable") === "on",
    sst_rate: formData.get("sst_rate") || 0,
    terms: formData.get("terms") ?? "",
    notes: formData.get("notes") ?? "",
    items: parseItemsField(formData.get("items")),
  });
}

const CUSTOMER_FIELDS = [
  "customer_company_name",
  "customer_contact_name",
  "customer_registration_no",
  "customer_email",
  "customer_phone",
  "billing_address",
  "training_service_address",
] as const;

// The header the RPCs take. A customer field is sent only when the form submitted it: on create, an absent field gets
// the company/opportunity prefill inside create_quotation_with_items, exactly as createQuotation did before W2.
// Subtotal, tax and total are not sent; the database computes them from the items.
function quotationHeaderPayload(d: QuotationHeaderInput, submitted: (name: string) => boolean): Json {
  const header: { [key: string]: Json } = {
    valid_until: d.valid_until || null,
    currency: d.currency,
    discount: d.discount,
    sst_applicable: d.sst_applicable,
    sst_rate: d.sst_rate,
    terms: d.terms || null,
    notes: d.notes || null,
  };
  for (const field of CUSTOMER_FIELDS) if (submitted(field)) header[field] = d[field] || null;
  return header;
}

type PreparedItem = Omit<QuotationHeaderInput["items"][number], "course_id" | "package_includes_snapshot"> & {
  course_id: string | null;
  course_name_snapshot: string | null;
  hrdf_claim: boolean;
  package_includes_snapshot: PackageIncludeSnapshot[];
};

function quotationItemsPayload(rows: PreparedItem[]): Json {
  return rows.map((item) => ({
    description: item.description,
    quantity: item.quantity,
    unit: item.unit,
    unit_price: item.unit_price,
    discount: item.discount,
    course_id: item.course_id,
    course_name_snapshot: item.course_name_snapshot,
    hrdf_claim: item.hrdf_claim,
    package_includes_snapshot: item.package_includes_snapshot.map((entry) => ({ key: entry.key, label: entry.label })),
  }));
}

async function prepareQuotationItems(supabase: any, items: QuotationHeaderInput["items"]): Promise<{ rows: PreparedItem[] } | { error: string }> {
  const courseIds = [...new Set(items.map((item) => item.course_id).filter((id): id is string => Boolean(id)))];
  const profilesByCourse = new Map<string, CourseCommercialProfileData>();
  if (courseIds.length > 0) {
    const { data, error } = await supabase
      .from("course_commercial_profiles")
      .select("id, course_id, standard_display_name, hrdf_display_name, hrdf_claimable, quotation_description, package_includes, accommodation_included_default, accommodation_description_default, meals_included_default, meals_description_default")
      .in("course_id", courseIds);
    if (error) {
      console.error("quotation course profile read failed", { code: error.code });
      return { error: "Course details could not be loaded. Try again." };
    }
    for (const profile of (data ?? []) as CourseCommercialProfileData[]) profilesByCourse.set(profile.course_id, profile);
  }

  const rows: PreparedItem[] = [];
  for (const item of items) {
    const courseId = item.course_id || null;
    if (!courseId) {
      if (item.hrdf_claim) return { error: "HRDF Claim requires a configured course profile." };
      if (item.package_includes_snapshot.length > 0) return { error: "Package Includes requires a configured course profile." };
      rows.push({ ...item, course_id: null, course_name_snapshot: null, hrdf_claim: false, package_includes_snapshot: [] });
      continue;
    }

    const profile = profilesByCourse.get(courseId);
    if (!profile) return { error: "The selected course has no commercial profile configured." };
    if (item.hrdf_claim && (!profile.hrdf_claimable || !profile.hrdf_display_name?.trim())) {
      return { error: `HRDF Claim is not configured for ${profile.standard_display_name}.` };
    }
    const packageSnapshot = canonicalizePackageSnapshot(item.package_includes_snapshot as PackageIncludeSnapshot[], profile);
    if ("error" in packageSnapshot) return { error: packageSnapshot.error };
    rows.push({
      ...item,
      course_id: courseId,
      course_name_snapshot: commercialName(profile, item.hrdf_claim),
      hrdf_claim: item.hrdf_claim,
      package_includes_snapshot: packageSnapshot,
    });
  }
  return { rows };
}

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/**
 * SF-UX02 Q1 QC-2: create_quotation_with_items accepts archived and test opportunities and moves them to quotation.
 * A user who can read the opportunity row (Sales) keeps that behaviour unchanged. A user who cannot (Finance) may only
 * quote what the picker offers, checked on the server by is_quotable_opportunity; otherwise nothing is written.
 */
async function quotableForCaller(supabase: ServerClient, opportunityId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data: visible, error: readError } = await supabase.from("sales_opportunities").select("id").eq("id", opportunityId).maybeSingle();
  if (readError) return { ok: false, message: "The opportunity could not be loaded. Reload the page and try again." };
  if (visible) return { ok: true };
  const { data: quotable, error } = await supabase.rpc("is_quotable_opportunity", { p_opportunity_id: opportunityId });
  if (error) {
    console.error("is_quotable_opportunity failed", { code: error.code ?? null });
    return { ok: false, message: quotationRpcErrorMessage(error) };
  }
  return quotable === true ? { ok: true } : { ok: false, message: quotationRpcErrorMessage({ message: "opportunity_not_quotable" }) };
}

/**
 * Task 8: create a quotation (revision 0) from an Opportunity. SF-FT02 W2-M1: one call to
 * create_quotation_with_items(), which writes the header, the items, the opportunity stage, the timeline entry and
 * the audit event in one transaction (no partial quotation). The form's request id makes a resubmit return the same
 * quotation instead of a duplicate.
 */
export async function createQuotation(
  opportunityId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const parsed = parseHeaderForm(formData);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const request = quotationRequestSchema.safeParse({ request_id: formData.get("request_id") ?? "" });
  if (!request.success) return { message: request.error.issues[0]?.message };
  const d = parsed.data;

  const supabase = await createSupabaseServerClient();
  const eligibility = await quotableForCaller(supabase, opportunityId);
  if (!eligibility.ok) return { message: eligibility.message };
  const preparedItems = await prepareQuotationItems(supabase, d.items);
  if ("error" in preparedItems) return { message: preparedItems.error };

  const { data: quotationId, error } = await supabase.rpc("create_quotation_with_items", {
    p_opportunity_id: opportunityId,
    p_header: quotationHeaderPayload(d, (name) => formData.has(name)),
    p_items: quotationItemsPayload(preparedItems.rows),
    p_request_id: request.data.request_id,
  });
  if (error || !quotationId) {
    console.error("create_quotation_with_items failed", { code: error?.code ?? null });
    return { message: quotationRpcErrorMessage(error) };
  }

  revalidateQuotation(quotationId, opportunityId);
  redirect(`/admin/sales/quotations/${quotationId}`);
}

/**
 * Edits are only allowed while status='draft'. SF-FT02 W2-M1: replace_quotation_draft() replaces the header and ALL
 * items in one transaction and refuses a non-draft (quotation_not_draft) or a draft changed since the editor rendered
 * it (quotation_stale).
 */
export async function updateQuotationDraft(
  quotationId: string,
  _prev: SalesActionState,
  formData: FormData
): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const parsed = parseHeaderForm(formData);
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const version = quotationDraftVersionSchema.safeParse({ expected_updated_at: formData.get("expected_updated_at") ?? "" });
  if (!version.success) return { message: version.error.issues[0]?.message };
  const d = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: existing, error: readError } = await supabase.from("sales_quotations").select("opportunity_id").eq("id", quotationId).maybeSingle();
  if (readError) return { message: "The quotation could not be loaded. Reload the page and try again." };
  if (!existing) return { message: "Quotation not found." };
  const preparedItems = await prepareQuotationItems(supabase, d.items);
  if ("error" in preparedItems) return { message: preparedItems.error };

  const { error } = await supabase.rpc("replace_quotation_draft", {
    p_quotation_id: quotationId,
    p_header: quotationHeaderPayload(d, () => true),
    p_items: quotationItemsPayload(preparedItems.rows),
    p_expected_updated_at: version.data.expected_updated_at,
  });
  if (error) {
    console.error("replace_quotation_draft failed", { code: error.code ?? null });
    return { message: quotationRpcErrorMessage(error) };
  }

  revalidateQuotation(quotationId, (existing as { opportunity_id: string | null }).opportunity_id);
  return {};
}

/**
 * Task 10: "Send Quotation" is a manual status transition only — no email is actually dispatched. SF-FT02 W2-M1:
 * mark_quotation_sent() moves a draft to sent with its timeline entry and audit event in one transaction, and only
 * when the items add up to the subtotal (A-1). A second call finds it already sent and is refused.
 */
export async function markQuotationSent(quotationId: string, _prev: SalesActionState, _formData: FormData): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const supabase = await createSupabaseServerClient();
  const { data: existing, error: readError } = await supabase.from("sales_quotations").select("opportunity_id").eq("id", quotationId).maybeSingle();
  if (readError) return { message: "The quotation could not be loaded. Reload the page and try again." };
  if (!existing) return { message: "Quotation not found." };

  const { error } = await supabase.rpc("mark_quotation_sent", { p_quotation_id: quotationId });
  if (error) {
    console.error("mark_quotation_sent failed", { code: error.code ?? null });
    return { message: quotationRpcErrorMessage(error) };
  }

  revalidateQuotation(quotationId, (existing as { opportunity_id: string | null }).opportunity_id);
  return {};
}

/** Task 11: accepted flow — delegates the whole won cascade to accept_quotation(). */
export async function acceptQuotationAction(quotationId: string, _prev: SalesActionState, _formData: FormData): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const supabase = await createSupabaseServerClient();
  // Fail closed: a failed read, a missing row or an expired quotation never reaches the RPC.
  const result = await runQuotationAccept(supabase, quotationId);
  if (!result.ok) return { message: result.message };

  revalidateQuotation(quotationId, result.opportunityId ?? undefined);
  revalidatePath("/admin/sales/leads");
  return {};
}

/** Task 9: rejection — does not auto-cascade the opportunity/lead (see migration comments). */
export async function rejectQuotationAction(quotationId: string, _prev: SalesActionState, formData: FormData): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const parsed = quotationRejectSchema.safeParse({ reason: formData.get("reason") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: existing } = await supabase.from("sales_quotations").select("opportunity_id").eq("id", quotationId).maybeSingle();
  const { error } = await supabase.rpc("reject_quotation", { p_quotation_id: quotationId, p_reason: parsed.data.reason });
  if (error) return { message: error.message };

  revalidateQuotation(quotationId, existing?.opportunity_id);
  return {};
}

/**
 * SF-UX02 Phase C M-C1: void a SENT quotation (sent -> cancelled). void_quotation() is the only writer and enforces
 * the module grant, the 10..500 reason and the transition; the typed-back number is the D-C-8 confirmation.
 */
export async function voidQuotationAction(quotationId: string, _prev: VoidDialogState, formData: FormData): Promise<VoidDialogState> {
  await requireModuleCapability("sales_quotations", "edit");
  const parsed = voidQuotationSchema.safeParse({ reason: formData.get("reason") ?? "", confirm_number: formData.get("confirm_number") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createSupabaseServerClient();
  const { data: existing, error: readError } = await supabase.from("sales_quotations").select("opportunity_id, quotation_no").eq("id", quotationId).maybeSingle();
  if (readError) return { message: "The quotation could not be loaded. Reload the page and try again." };
  if (!existing) return { message: "Quotation not found." };
  const row = existing as { opportunity_id: string | null; quotation_no: string | null };
  if (!row.quotation_no || parsed.data.confirm_number.toUpperCase() !== row.quotation_no.trim().toUpperCase()) {
    return { errors: { confirm_number: "The number does not match this quotation." } };
  }

  const { error } = await supabase.rpc("void_quotation", { p_quotation_id: quotationId, p_reason: parsed.data.reason });
  if (error) {
    console.error("void_quotation failed", { code: error.code ?? null });
    return { message: quotationRpcErrorMessage(error) };
  }

  revalidateQuotation(quotationId, row.opportunity_id);
  return { done: true };
}

/**
 * Task 9: revisions. The prior quotation is marked superseded (never overwritten/deleted — its historical data stays
 * fully auditable); the new draft keeps the SAME quotation_no with the next revision_no and a copy of the items and
 * every stored snapshot. SF-FT02 W2-M1: all of it is one create_quotation_revision() transaction (see
 * lib/sales/quotation-revision.ts); the form's request id makes a resubmit return the same revision.
 */
export async function createRevision(quotationId: string, _prev: SalesActionState, formData: FormData): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const request = quotationRequestSchema.safeParse({ request_id: formData.get("request_id") ?? "" });
  if (!request.success) return { message: request.error.issues[0]?.message };
  const supabase = await createSupabaseServerClient();

  const result = await runQuotationRevision(supabase, { quotationId, requestId: request.data.request_id });
  if (!result.ok) return { message: result.message };

  revalidateQuotation(result.revisionId, result.opportunityId);
  redirect(`/admin/sales/quotations/${result.revisionId}`);
}

// Only these header keys go to create_finance_quotation_intake; the customer fields come from p_customer (T-14).
function intakeHeaderPayload(d: QuotationHeaderInput): Json {
  return {
    valid_until: d.valid_until || null,
    currency: d.currency,
    discount: d.discount,
    sst_applicable: d.sst_applicable,
    sst_rate: d.sst_rate,
    terms: d.terms || null,
    notes: d.notes || null,
    training_service_address: d.training_service_address || null,
  };
}

/**
 * SF-UX02 Q1: Finance (or anyone with sales_quotations edit) creates a quotation for a NEW customer. One call to
 * create_finance_quotation_intake, which creates the lead (marked finance_intake), the opportunity and the draft
 * quotation in one audited transaction. A duplicate open opportunity is refused unless a reason is given; the user can
 * then quote that opportunity instead. The request id makes a resubmit return the same quotation.
 */
export async function createFinanceQuotationIntake(_prev: SalesActionState, formData: FormData): Promise<SalesActionState> {
  await requireModuleCapability("sales_quotations", "edit");
  const customer = financeQuotationIntakeSchema.safeParse({
    company_id: formData.get("company_id") ?? "",
    company_name: formData.get("company_name") ?? "",
    contact_name: formData.get("contact_name") ?? "",
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
    billing_address: formData.get("billing_address") ?? "",
    title: formData.get("title") ?? "",
    override_reason: formData.get("override_reason") ?? "",
  });
  const parsed = parseHeaderForm(formData);
  if (!customer.success || !parsed.success) {
    return { errors: { ...(customer.success ? {} : fieldErrors(customer.error)), ...(parsed.success ? {} : fieldErrors(parsed.error)) } };
  }
  const request = quotationRequestSchema.safeParse({ request_id: formData.get("request_id") ?? "" });
  if (!request.success) return { message: request.error.issues[0]?.message };
  const c = customer.data;

  const supabase = await createSupabaseServerClient();
  const preparedItems = await prepareQuotationItems(supabase, parsed.data.items);
  if ("error" in preparedItems) return { message: preparedItems.error };

  const pCustomer: { [key: string]: Json } = { contact_name: c.contact_name };
  if (c.company_id) pCustomer.company_id = c.company_id;
  else pCustomer.company_name = c.company_name ?? "";
  if (c.email) pCustomer.email = c.email;
  if (c.phone) pCustomer.phone = c.phone;
  if (c.billing_address) pCustomer.billing_address = c.billing_address;

  const { data, error } = await supabase.rpc("create_finance_quotation_intake", {
    p_customer: pCustomer,
    p_title: c.title,
    p_header: intakeHeaderPayload(parsed.data),
    p_items: quotationItemsPayload(preparedItems.rows),
    p_request_id: request.data.request_id,
    p_override_reason: c.override_reason || null,
  });
  if (error || !data?.quotation_id) {
    console.error("create_finance_quotation_intake failed", { code: error?.code ?? null });
    if (error?.message === "open_opportunity_exists") {
      const opportunityNo = typeof error.details === "string" ? error.details.trim() : "";
      return {
        message: quotationRpcErrorMessage(error),
        duplicate: { opportunity_no: opportunityNo, opportunity_id: opportunityNo ? await quotableIdByNumber(supabase, opportunityNo) : null },
      };
    }
    return { message: quotationRpcErrorMessage(error) };
  }

  revalidateQuotation(data.quotation_id, data.opportunity_id);
  redirect(`/admin/sales/quotations/${data.quotation_id}`);
}

// The duplicate's id, if it is one the caller may quote (same gate and predicate as the picker). null otherwise.
async function quotableIdByNumber(supabase: ServerClient, opportunityNo: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("list_quotable_opportunities", { p_search: opportunityNo, p_limit: 5, p_offset: 0 });
  if (error) return null;
  return ((data ?? []) as QuotableRpcRow[]).find((row) => row.opportunity_no === opportunityNo)?.id ?? null;
}

// The server client is not yet typed against Database (CLAUDE.md §4 backlog), so rows are typed from its declaration.
type QuotableRpcRow = Database["public"]["Functions"]["list_quotable_opportunities"]["Returns"][number];

export type QuotableOpportunityOption = { id: string; opportunity_no: string; company_name: string | null; title: string | null; programme: string | null };

/** SF-UX02 Q1: the "existing customer" picker. Reads through list_quotable_opportunities (no contact columns, B-1). */
export async function searchQuotableOpportunities(term: string): Promise<{ rows: QuotableOpportunityOption[] } | { error: string }> {
  await requireModuleCapability("sales_quotations", "edit");
  const search = typeof term === "string" ? term.trim().slice(0, 100) : "";
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_quotable_opportunities", { p_search: search || null, p_limit: 50, p_offset: 0 });
  if (error) {
    console.error("list_quotable_opportunities failed", { code: error.code ?? null });
    return { error: "Opportunities could not be loaded. Try again." };
  }
  return { rows: ((data ?? []) as QuotableRpcRow[]).map(({ id, opportunity_no, company_name, title, programme }) => ({ id, opportunity_no, company_name, title, programme })) };
}

export type IntakeCompanyOption = { id: string; company_name: string; registration_no: string | null };

/** SF-UX02 Q1: existing-company search for the new-customer form. Name and registration number only (QC-4). */
export async function searchIntakeCompanies(term: string): Promise<{ rows: IntakeCompanyOption[] } | { error: string }> {
  await requireModuleCapability("sales_quotations", "edit");
  const filter = buildIlikeOrFilter(["company_name", "registration_no"], typeof term === "string" ? term : "");
  if (filter.kind === "empty") return { rows: [] };
  if (filter.kind === "invalid") return { error: filter.message };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("companies")
    .select("id, company_name, registration_no")
    .is("deleted_at", null)
    .or(filter.filter)
    .order("company_name", { ascending: true })
    .limit(20);
  if (error) {
    console.error("intake company search failed", { code: error.code ?? null });
    return { error: "Companies could not be searched. Try again." };
  }
  return { rows: (data ?? []) as IntakeCompanyOption[] };
}