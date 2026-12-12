import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleAccess, isCapabilityRoleEligible } from "../../../../../../lib/auth/session";
import { isSuperAdmin } from "../../../../../../lib/auth/rbac";
import { PageHead, Card, Badge, EmptyState, ReadErrorState } from "../../../../../../components/admin/ui";
import { FollowUpBadge } from "../../../../../../components/admin/sales/FollowUpBadge";
import { PRIORITY_LABELS, SOURCE_LABELS, followUpState, type SalesLeadInboxRow, type SalesActivityRow } from "../../../../../../lib/sales/crm";
import { LeadActionsPanel } from "./LeadActionsPanel";
import { LeadActivityTimeline } from "./LeadActivityTimeline";
import { formatMalaysiaDateTime } from "../../../../../../lib/date-time";
import { ageLabel, daysSinceActivityLabel, qualificationLabel, temperatureLabel, QUALIFICATION_REASON_LABELS, DISQUALIFICATION_REASON_LABELS } from "../../../../../../lib/sales/qualification";
import { checkLeadRegistrationEligibility } from "../registration-schedules";
import { setLeadAttribution } from "../actions";
import { LeadContactEditSheet } from "./LeadContactEditSheet";
import { PotentialDuplicateNotice } from "./PotentialDuplicateNotice";
import { findPotentialDuplicateLeads } from "../../../../../../lib/sales/duplicate-lead";
import { isContactEditableSource, originalContactFromSource, readLeadContactSnapshot } from "../../../../../../lib/sales/lead-contact";
import { LEAD_ATTRIBUTION_SOURCE_LABELS, LEAD_ATTRIBUTION_SOURCES, type LeadAttributionRow } from "../../../../../../lib/marketing/crm";
import type { MarketingContact } from "../../../../../../lib/supabase/database.types";

export const metadata = { title: "Lead Detail — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

interface EnquirySource {
  name: string; company: string | null; email: string; phone: string;
  enquiry_type: string; subject: string; message: string; source_page: string; created_at: string;
}
interface ProposalSource {
  company_name: string; contact_person: string; job_title: string | null; email: string; phone: string;
  industry: string; category: string; programme: string | null; participants: number | null;
  location: string | null; preferred_month: string | null; budget: string | null; objectives: string; notes: string | null; created_at: string;
}
interface InternalSource {
  contact_name: string; company_name: string | null; email: string | null; phone: string | null;
  course_interest: string | null; notes: string | null; created_at: string;
  // SF-UX02 M-Q1a: 'finance_intake' for leads created by the Finance quotation intake (R532-2). Absent before M-Q1a.
  intake_channel?: string | null;
}

function MarketingContactSourceDetail({ source }: { source: MarketingContact }) {
  return (
    <Card title="Original submission">
      <div className="ta-card-pad">
        <dl className="ta-kv">
          <Detail label="Contact number" value={source.contact_number} />
          <Detail label="Source" value={source.source.replace(/_/g, " ")} />
          <Detail label="Lifecycle status" value={source.status.replace(/_/g, " ")} />
          <Detail label="Consent" value={source.consent_status.replace(/_/g, " ")} />
          <Detail label="Created" value={formatMalaysiaDateTime(source.created_at)} />
        </dl>
      </div>
    </Card>
  );
}

function InternalSourceDetail({ source }: { source: InternalSource }) {
  return (
    <Card title="Internal CRM entry">
      <div className="ta-card-pad">
        <dl className="ta-kv">
          <Detail label="Course / Interest" value={source.course_interest} />
          <Detail label="Created" value={formatMalaysiaDateTime(source.created_at)} />
        </dl>
        {source.notes && <><h4 className="ta-subhead">Notes</h4><p className="ta-pre-wrap">{source.notes}</p></>}
      </div>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: any }) {
  return (
    <div style={{ display: "contents" }}>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

export default async function LeadDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ attributionError?: string; attributionSaved?: string }> }) {
  const profile =   await requireRole("editor");
  // B2-a: three independent module checks, run together. requireModuleAccess still redirects on a denial.
  // canEdit: view access shows the lead read-only; every change on this page needs Leads edit.
  // canAddTask: adding a task opens /admin/sales/tasks/new, which requires Tasks edit; hide the link otherwise.
  const [, canEdit, canAddTask] = await Promise.all([
    requireModuleAccess("sales_leads"),
    hasModuleAccess("sales_leads", "edit"),
    hasModuleAccess("sales_tasks", "edit"),
  ]);
  const canManage = isCapabilityRoleEligible(profile) && canEdit; // mirrors app.can_module('sales_leads', 'edit')
  const superAdmin = isSuperAdmin(profile.role);
  const { id } = await params;
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();

  // The contact correction is read BEFORE the lead, as two separate awaited reads (never Promise.all):
  // the edit form's values and version then cannot pair stale values with a newer version.
  const { lead, overlayFailed, snapshot: contactSnapshot } = await readLeadContactSnapshot<SalesLeadInboxRow>({
    overlay: () => supabase.from("sales_lead_contact_overrides").select("version, contact_name, company, email, phone").eq("lead_metadata_id", id).maybeSingle(),
    lead: () => supabase.from("v_sales_lead_inbox").select("*").eq("lead_metadata_id", id).maybeSingle(),
  });
  if (lead.error) return <><PageHead title="Lead detail" /><ReadErrorState message="Lead details could not be loaded. Retry the page." /></>;
  if (!lead.data) notFound();
  const row = lead.data;

  const [sourceResult, activityResult, attributionResult, campaignsResult, profilesResult, opportunityResult, moduleAccessResult, nextActionResult, qualificationResult] = await Promise.all([
    row.lead_source === "enquiry"
      ? supabase.from("enquiries").select("*").eq("id", row.source_id).maybeSingle()
      : row.lead_source === "proposal_request"
        ? supabase.from("proposal_requests").select("*").eq("id", row.source_id).maybeSingle()
        : row.lead_source === "marketing_contact"
          ? supabase.from("marketing_contacts").select("*").eq("id", row.source_id).maybeSingle()
          : row.lead_source === "internal"
            ? supabase.from("sales_internal_lead_sources").select("*").eq("id", row.source_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
    supabase.from("sales_activity").select("*").eq("lead_metadata_id", id).order("created_at", { ascending: true }),
    supabase.from("sales_lead_attributions").select("*, marketing_campaigns(name)").eq("lead_metadata_id", id).maybeSingle(),
    supabase.from("marketing_campaigns").select("id, name, status").neq("status", "archived").order("name"),
    // B2-g: one RLS-bound profiles read (not row-limited) serves both the active staff picker and the actor names,
    // so a failure of it now marks both as unavailable.
    supabase.from("profiles").select("id, full_name, is_active").order("full_name"),
    supabase.from("sales_opportunities").select("id, opportunity_no").eq("lead_metadata_id", id).maybeSingle(),
    supabase.rpc("get_my_module_access"),
    supabase
      .from("sales_tasks")
      .select("id, title, status, priority, due_at")
      .eq("lead_metadata_id", id)
      .is("deleted_at", null)
      .not("status", "in", "(completed,cancelled)")
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase.from("sales_lead_metadata").select("qualification_status, temperature, qualification_reason, disqualification_reason, qualification_changed_at, qualification_changed_by, created_at").eq("id", id).maybeSingle(),
  ]);

  const source = sourceResult.data as EnquirySource | ProposalSource | MarketingContact | InternalSource | null;
  const activityRows = (activityResult.data ?? []) as Array<{ created_at: string; [key: string]: unknown }>;
  const attributionError = attributionResult.error;
  const campaignsError = campaignsResult.error;
  const attribution = attributionResult.data as (LeadAttributionRow & { marketing_campaigns?: { name: string } | null }) | null;
  const campaignOptions = (campaignsResult.data ?? []) as { id: string; name: string; status: string }[];
  const profileRows = (profilesResult.data ?? []) as { id: string; full_name: string; is_active: boolean | null }[];
  // Same rows and order as the former active-only query (ordered by full_name, then is_active = true).
  const staff = profileRows.filter((p) => p.is_active === true).map(({ id: profileId, full_name }) => ({ id: profileId, full_name }));
  const actorNames = new Map(profileRows.map((p) => [p.id, p.full_name]));
  const staffResult = { error: profilesResult.error };
  const existingOpportunity = opportunityResult.data;
  const nextAction = nextActionResult.data as { id: string; title: string; status: string; priority: string; due_at: string | null } | null;
  const qualification = qualificationResult.data as { qualification_status: string; temperature: string | null; qualification_reason: string | null; disqualification_reason: string | null; qualification_changed_at: string | null; qualification_changed_by: string | null; created_at: string } | null;
  const lastActivityAt = (activityRows ?? []).reduce<string | null>((latest, activity) => !latest || activity.created_at > latest ? activity.created_at : latest, null);

  const moduleAccess = moduleAccessResult.data;
  // Registration writes to all three modules, so it is offered only with edit on each (matches requireRegistrationAccess).
  const editModules = Array.isArray(moduleAccess)
    ? moduleAccess.filter((m: { access_level?: string }) => m.access_level === "edit" || m.access_level === "admin").map((m: { module_key: string }) => m.module_key)
    : [];
  const canRegister = editModules.includes("sales_leads") && editModules.includes("participants") && editModules.includes("schedules");
  const registrationEligibility = checkLeadRegistrationEligibility({ status: row.status, is_test: row.is_test });

  // Contact correction is offered only when the database capability exists (the overlay table is
  // readable), the lead source supports it and this user holds module-level "edit". Anything else
  // hides the action; the RPC enforces the same checks independently.
  const contactEditable = isContactEditableSource(row.lead_source);
  // B2-a: the same has_module_access_level(sales_leads, edit) answer as canEdit above, so it is not asked twice.
  const contactEdit = contactEditable && !overlayFailed && canEdit ? contactSnapshot : null;
  const contactVersion = contactEdit?.version ?? null;
  const originalContact = contactVersion !== null && source ? originalContactFromSource(row.lead_source, source) : null;
  // S-05: advisory duplicate check through this user's RLS-bound client (v_sales_lead_inbox is security_invoker).
  const duplicates = await findPotentialDuplicateLeads(supabase, { leadId: row.lead_metadata_id, email: row.email, phone: row.phone });

  return (
    <>
      <PageHead
        title={row.contact_name ?? "Lead"}
        subtitle={`${SOURCE_LABELS[row.lead_source]} — ${row.company ?? "No company given"}`}
        action={opportunityResult.error ? undefined : existingOpportunity
          ? <Link href={`/admin/sales/opportunities/${existingOpportunity.id}`} className="ta-btn ta-btn-primary">View Opportunity</Link>
          : canManage ? <Link href="#lead-primary-action" className="ta-btn ta-btn-primary">Convert to Opportunity</Link> : undefined}
        secondaryAction={<Link href="/admin/sales/leads" className="ta-btn ta-btn-outline">← Back to Leads</Link>}
      />

      <div className="ta-lead-meta">
        <Badge status={row.status} />
        {row.is_test && <span className="ta-badge-pill" style={{ background: "#f4f5f7", color: "#667085" }}>Test/Demo</span>}
        {row.lead_source === "internal" && !sourceResult.error && (source as InternalSource | null)?.intake_channel === "finance_intake" && <span className="ta-badge-pill ta-badge-muted" title="Created by Finance from the New Quotation flow">Finance intake</span>}
        <FollowUpBadge state={followUpState(row.follow_up_at, row.status)} />
        <span className="ta-lead-meta-time">
          Created {formatMalaysiaDateTime(row.created_at)}
        </span>
        {row.lost_reason && <span className="ta-lead-meta-time">Lost reason: {row.lost_reason.replace(/_/g, " ")}</span>}
      </div>

      <PotentialDuplicateNotice matches={duplicates.matches} failed={duplicates.failed} />

      <div className="ta-lead-detail-grid">
        <div className="ta-lead-detail-main">
          <Card title="Contact">
            <div className="ta-card-pad">
              <dl className="ta-kv">
                <Detail label="Name" value={row.contact_name} />
                <Detail label="Company" value={row.company} />
                <Detail label="Email" value={row.email ? <a href={`mailto:${row.email}`}>{row.email}</a> : null} />
                <Detail label="Phone" value={row.phone} />
              </dl>
              {contactVersion !== null && <p className="ta-muted-sub">Contact details corrected. The original submission is kept below.</p>}
              {contactEdit && (
                <LeadContactEditSheet
                  leadMetadataId={id}
                  expectedVersion={contactEdit.version}
                  initial={contactEdit.initial}
                  original={originalContact}
                />
              )}
              {row.lead_source === "marketing_contact" && (
                <p className="ta-muted-sub">
                  Contact details for marketing leads are managed in <Link href={`/admin/marketing/contacts/${row.source_id}/edit`}>the Marketing contact record</Link>.
                </p>
              )}
            </div>
          </Card>

          <Card title="Marketing attribution">
            {(attributionError || campaignsError) && <div className="ta-alert ta-alert-error">Unable to load marketing attribution options. Please try again.</div>}
            {sp.attributionError && <div className="ta-alert ta-alert-error" role="alert">{sp.attributionError}</div>}
            {sp.attributionSaved && <div className="ta-alert ta-alert-success" role="status">Marketing attribution saved.</div>}
            <form action={setLeadAttribution.bind(null, id)} className="ta-form-pad">
              <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <div className="ta-field-row">
                <label className="ta-field">Source<select name="source" defaultValue={attribution?.source ?? ""}><option value="">Manual / No attribution</option>{LEAD_ATTRIBUTION_SOURCES.map((source) => <option key={source} value={source}>{LEAD_ATTRIBUTION_SOURCE_LABELS[source]}</option>)}</select></label>
                <label className="ta-field">Campaign<select name="campaign_id" defaultValue={attribution?.campaign_id ?? ""}><option value="">No campaign</option>{campaignOptions.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select></label>
              </div>
              <div className="ta-field-row">
                {(["utm_source", "utm_medium", "utm_campaign"] as const).map((field) => <label key={field} className="ta-field">{field.replace("utm_", "UTM ")}<input name={field} defaultValue={attribution?.[field] ?? ""} maxLength={160} /></label>)}
              </div>
              <div className="ta-field-row">
                {(["utm_content", "utm_term"] as const).map((field) => <label key={field} className="ta-field">{field.replace("utm_", "UTM ")}<input name={field} defaultValue={attribution?.[field] ?? ""} maxLength={160} /></label>)}
              </div>
              <label className="ta-field">Notes<textarea name="notes" rows={2} defaultValue={attribution?.notes ?? ""} /></label>
              <div>{canEdit && <button type="submit" className="ta-btn ta-btn-outline ta-btn-sm">Save attribution</button>}{attribution?.marketing_campaigns?.name && <span className="ta-muted-sub" style={{ marginLeft: canEdit ? 10 : 0 }}>Currently linked to {attribution.marketing_campaigns.name}</span>}</div>
              </fieldset>
            </form>
          </Card>

          {sourceResult.error ? (
            <ReadErrorState title="Original submission unavailable" message="The source record could not be loaded. Retry to view the original enquiry or proposal context." />
          ) : row.lead_source === "enquiry" && source ? (
            <EnquiryDetail source={source as EnquirySource} />
          ) : row.lead_source === "proposal_request" && source ? (
            <ProposalDetail source={source as ProposalSource} />
          ) : row.lead_source === "marketing_contact" && source ? (
            <MarketingContactSourceDetail source={source as MarketingContact} />
          ) : row.lead_source === "internal" && source ? (
            <InternalSourceDetail source={source as InternalSource} />
          ) : (
            <Card title="Original submission">
              <EmptyState message="The original submission record could not be found — it may have been removed." />
            </Card>
          )}

          {activityResult.error ? <ReadErrorState title="Activity history unavailable" message="Lead activity could not be loaded. Retry the page to see notes and history." /> : profilesResult.error ? <ReadErrorState title="Activity names unavailable" message="Activity loaded, but actor names could not be resolved." /> : <LeadActivityTimeline activities={(activityRows ?? []) as unknown as SalesActivityRow[]} actorNames={actorNames} />}
        </div>

        <div className="ta-lead-detail-side">
          <div className="ta-lead-actions-first">
            {opportunityResult.error || qualificationResult.error || staffResult.error ? <ReadErrorState title="Lead actions unavailable" message="The opportunity, qualification, or staff context could not be loaded. Retry before making changes." /> : <LeadActionsPanel
              leadMetadataId={row.lead_metadata_id}
              status={row.status}
              assignedTo={row.assigned_to}
              followUpAt={row.follow_up_at}
              priority={row.priority}
              staff={staff}
              canManage={canManage}
              canEdit={canEdit}
              existingOpportunity={existingOpportunity ?? null}
              defaultOpportunityTitle={row.subject ?? undefined}
              isSuperAdmin={superAdmin}
              isTest={row.is_test}
              qualificationStatus={qualification?.qualification_status ?? "pending"}
              temperature={qualification?.temperature ?? null}
              qualificationReason={qualification?.qualification_reason ?? null}
              disqualificationReason={qualification?.disqualification_reason ?? null}
            />}
          </div>
          {moduleAccessResult.error && <ReadErrorState title="Registration access unavailable" message="Registration permissions could not be confirmed. Retry the page." />}
          {canRegister && (
            <Card title="Registration">
              <div className="ta-card-pad ta-stack">
                {registrationEligibility.eligible ? (
                  // S1: registration directly from a lead is unavailable (its database functions are not deployed).
                  // Participants are registered through Training Operations instead.
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <p style={{ margin: 0, fontSize: 13, color: "var(--ta-muted)" }}>
                      Register participants through Training Operations: create the participant (with the company), then assign them to the schedule.
                    </p>
                    <Link href="/admin/participants/new" className="ta-btn ta-btn-outline ta-btn-sm">
                      New Participant
                    </Link>
                    <Link href="/admin/schedules" className="ta-btn ta-btn-outline ta-btn-sm">
                      Training Schedules
                    </Link>
                  </div>
                ) : (
                  <p className="ta-alert ta-alert-error" style={{ margin: 0, fontSize: 13 }} role="alert">
                    {registrationEligibility.reason}
                  </p>
                )}
              </div>
            </Card>
          )}

          <Card title="Next Action">
            <div className="ta-card-pad ta-stack">
              {nextActionResult.error ? <ReadErrorState title="Next action unavailable" message="Active tasks could not be loaded. Retry the page." /> : nextAction ? (
                <>
                  <strong>{nextAction.title}</strong>
                  <span className="ta-muted-sub">
                    {nextAction.due_at ? `Due ${formatMalaysiaDateTime(nextAction.due_at)}` : "No due date"} · {nextAction.status.replace(/_/g, " ")}
                  </span>
                  <Link href={`/admin/sales/tasks/${nextAction.id}`} className="ta-btn ta-btn-outline ta-btn-sm">View / update task</Link>
                </>
              ) : (
                <>
                  <span className="ta-muted-sub">No active next action.</span>
                  {canAddTask && <Link href={`/admin/sales/tasks/new?leadId=${id}`} className="ta-btn ta-btn-outline ta-btn-sm">Add task</Link>}
                </>
              )}
            </div>
          </Card>

          <Card title="Sales Qualification">
            <div className="ta-card-pad">
              {qualificationResult.error ? <ReadErrorState title="Qualification unavailable" message="Qualification details could not be loaded. Retry the page." /> : <dl className="ta-kv">
                <Detail label="Qualification" value={qualificationLabel(qualification?.qualification_status)} />
                <Detail label="Reason" value={qualification?.qualification_status === "qualified" ? QUALIFICATION_REASON_LABELS[qualification.qualification_reason as keyof typeof QUALIFICATION_REASON_LABELS] : DISQUALIFICATION_REASON_LABELS[qualification?.disqualification_reason as keyof typeof DISQUALIFICATION_REASON_LABELS]} />
                <Detail label="Temperature" value={temperatureLabel(qualification?.temperature)} />
                <Detail label="Priority" value={PRIORITY_LABELS[row.priority]} />
                <Detail label="Lead age" value={ageLabel(qualification?.created_at ?? row.created_at)} />
                <Detail label="Last activity" value={daysSinceActivityLabel(lastActivityAt)} />
              </dl>}
            </div>
          </Card>

        </div>
      </div>
    </>
  );
}

function EnquiryDetail({ source }: { source: EnquirySource }) {
  return (
    <Card title="Original Enquiry">
      <div className="ta-card-pad">
        <dl className="ta-kv">
          <Detail label="Enquiry Type" value={source.enquiry_type} />
          <Detail label="Subject" value={source.subject} />
          <Detail label="Submitted From" value={source.source_page === "homepage" ? "Homepage contact form" : "Contact page"} />
        </dl>
        <h4 className="ta-subhead">Message</h4>
        <p className="ta-pre-wrap">{source.message}</p>
      </div>
    </Card>
  );
}

function ProposalDetail({ source }: { source: ProposalSource }) {
  return (
    <Card title="Original Proposal Request">
      <div className="ta-card-pad">
        <dl className="ta-kv">
          <Detail label="Job Title" value={source.job_title} />
          <Detail label="Industry" value={source.industry} />
          <Detail label="Training Category" value={source.category} />
          <Detail label="Specific Programme" value={source.programme} />
          <Detail label="Participants" value={source.participants} />
          <Detail label="Location" value={source.location} />
          <Detail label="Preferred Month" value={source.preferred_month} />
          <Detail label="Budget" value={source.budget} />
        </dl>
        <h4 className="ta-subhead">Training Objectives</h4>
        <p className="ta-pre-wrap">{source.objectives}</p>
        {source.notes && (
          <>
            <h4 className="ta-subhead">Additional Notes</h4>
            <p className="ta-pre-wrap">{source.notes}</p>
          </>
        )}
      </div>
    </Card>
  );
}
