import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleAccess, hasModuleCapability, isCapabilityRoleEligible } from "../../../../../../lib/auth/session";
import { PageHead, Card, Badge, EmptyState, ReadErrorState } from "../../../../../../components/admin/ui";
import { dueDateState, revisionLabel, type SalesActivityRow, type SalesQuotationRow, type SalesQuotationItemRow, type SalesTaskRow } from "../../../../../../lib/sales/crm";
import { formatMalaysiaDate, formatMalaysiaDateTime } from "../../../../../../lib/date-time";
import { preparedByName } from "../../../../../../lib/sales/document-defaults";
import { invoiceStatusLabel, paymentVisibilityLabel, pickNextQuotationTask, QUOTATION_EXPIRY_LABELS, quotationExpiryState } from "../../../../../../lib/sales/quotation-workflow";
import { getQuotationInvoiceSummaries } from "../../../../../../lib/sales/invoice-summary";
import { LeadActivityTimeline } from "../../leads/[id]/LeadActivityTimeline";
import { QuotationItemsEditor } from "../QuotationItemsEditor";
import { QuotationActionsPanel } from "./QuotationActionsPanel";
import { updateQuotationDraft } from "../actions";
import { loadCourseCommercialOptions, normalizePackageIncludeItems } from "../../../../../../lib/sales/course-commercial";
import { QuotationSponsorshipPanel } from "../../../sponsorships/QuotationSponsorshipPanel";

export const metadata = { title: "Quotation Detail — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole("editor");
  await requireModuleAccess("sales_quotations");
  // Quotation changes need Quotations edit; creating the invoice writes to Invoices, so it needs that module's edit.
  const [canEditQuotations, canEditInvoices, canViewOpportunities, canViewSponsorships, canEditSponsorships] = await Promise.all([
    hasModuleAccess("sales_quotations", "edit"),
    hasModuleAccess("invoices", "edit"),
    // Links to the opportunity are only rendered when the user can open it (UAT F-U6).
    hasModuleAccess("sales_opportunities"),
    // SF-UX02 D1 (A-1): the sponsorship panel needs Sponsorships view; linking needs its edit capability.
    hasModuleAccess("sponsorships"),
    hasModuleCapability("sponsorships", "edit", profile),
  ]);
  // Same rule as app.can_module: admin, or an Editor with Custom Module Access, plus the module's Edit grant.
  const capable = isCapabilityRoleEligible(profile);
  const canManage = capable && canEditQuotations;
  const canCreateInvoice = capable && canEditInvoices;
  // Name the exact missing requirement instead of a generic message (UAT F-U9/F-U13): staff with
  // Quotations edit but no Invoices edit must not be told that quotation edit access is missing.
  const statusDeniedReason = !capable
    ? "Status changes require Custom Module Access with Quotations Edit."
    : "You have view-only access to Quotations. Status changes require Edit access.";
  const invoiceDeniedReason = !capable
    ? "Creating an invoice requires Custom Module Access with Invoices Edit."
    : "Creating an invoice requires Invoices Edit access.";
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  const { data: quotation, error: quotationReadError } = await supabase.from("sales_quotations").select("*").eq("id", id).maybeSingle();
  if (quotationReadError) return <><PageHead title="Quotation detail" /><ReadErrorState message="Quotation details could not be loaded. Retry the page." /></>;
  if (!quotation) notFound();
  const q = quotation as SalesQuotationRow;

  // B2-b: everything below depends only on the quotation id / head row, so it runs together. The real chains stay
  // in order inside their own step: opportunity -> company, activity -> actor names, head -> revision chain.
  // Each section keeps its own error, exactly as before.
  // SF-UX02 Q0: reference fields and the contact fallback come from two definer RPCs, never a sales_opportunities
  // read. The fallback returns an opportunity contact value only where this quotation's own snapshot field is NULL,
  // which is exactly when the ?? chains below reach it.
  const loadOpportunityAndCompany = async () => {
    const [refsResult, fallbackResult] = await Promise.all([
      supabase.rpc("get_opportunity_refs", { p_ids: [q.opportunity_id] }),
      supabase.rpc("get_quotation_customer_fallback", { p_quotation_id: q.id }),
    ]);
    const opportunityReadError = refsResult.error ?? fallbackResult.error;
    const ref = ((refsResult.data ?? []) as { id: string; opportunity_no: string; company_name: string | null; company_id: string | null }[])[0] ?? null;
    const fallback = ((fallbackResult.data ?? []) as { contact_name: string | null; email: string | null; phone: string | null }[])[0] ?? null;
    const opportunity = ref
      ? { ...ref, contact_person: fallback?.contact_name ?? null, contact_email: fallback?.email ?? null, contact_phone: fallback?.phone ?? null }
      : null;
    const { data: company, error: companyReadError } = opportunity?.company_id
      ? await supabase.from("companies").select("company_name, registration_no, email, phone, person_in_charge, pic_email, pic_phone, billing_address, address").eq("id", opportunity.company_id).maybeSingle()
      : { data: null, error: null };
    return { opportunity, opportunityReadError, company, companyReadError };
  };
  const loadActivityAndActors = async () => {
    const { data: activityRows, error: activityReadError } = await supabase.from("sales_activity").select("*").eq("quotation_id", id).order("created_at", { ascending: true });
    const actorIds = Array.from(new Set(((activityRows ?? []) as SalesActivityRow[]).map((activity) => activity.actor_id).filter(Boolean))) as string[];
    const { data: actorRows, error: actorReadError } = actorIds.length > 0 ? await supabase.from("profiles").select("id, full_name").in("id", actorIds) : { data: [], error: null };
    return { activityRows, activityReadError, actorRows, actorReadError };
  };
  const loadChain = async () => {
    if (!q.quotation_no) return { chainRows: null, chainError: null };
    const { data: chainRows, error: chainError } = await supabase
      .from("sales_quotations")
      .select("id, revision_no, status, total, created_at, sent_at, accepted_at, rejected_at, superseded_at")
      .eq("quotation_no", q.quotation_no)
      .order("revision_no", { ascending: true });
    return { chainRows, chainError };
  };
  const [
    { opportunity, opportunityReadError, company, companyReadError },
    { data: itemRows, error: itemReadError },
    courseOptions,
    { data: invoiceSummaries, error: invoiceReadError },
    { data: taskRows, error: taskReadError },
    { activityRows, activityReadError, actorRows, actorReadError },
    chainResult,
  ] = await Promise.all([
    loadOpportunityAndCompany(),
    supabase.from("sales_quotation_items").select("*").eq("quotation_id", id).order("sort_order"),
    loadCourseCommercialOptions(supabase),
    // Summary RPC, not the finance tables: Quotations users get only this quotation's invoice summary (M-S5b).
    // invoice_id is null unless the user can open Invoices, so invoice links render only for them.
    getQuotationInvoiceSummaries(supabase, [id]),
    supabase.from("sales_tasks").select("*").eq("quotation_id", id).is("deleted_at", null).not("status", "in", "(completed,cancelled)"),
    loadActivityAndActors(),
    loadChain(),
  ]);
  const customer = {
    company: q.customer_company_name ?? company?.company_name ?? opportunity?.company_name,
    contact: q.customer_contact_name ?? company?.person_in_charge ?? opportunity?.contact_person,
    registration: q.customer_registration_no ?? company?.registration_no,
    email: q.customer_email ?? company?.email ?? company?.pic_email ?? opportunity?.contact_email,
    phone: q.customer_phone ?? company?.phone ?? company?.pic_phone ?? opportunity?.contact_phone,
  };
  const items = (itemRows ?? []) as SalesQuotationItemRow[];
  const existingInvoice = invoiceSummaries[0] ?? null;
  const nextTask = pickNextQuotationTask((taskRows ?? []) as SalesTaskRow[]);
  const expiry = quotationExpiryState(q.valid_until);
  const nextTaskState = nextTask ? dueDateState(nextTask.due_at) : "none";
  const actorNames = new Map(((actorRows ?? []) as { id: string; full_name: string }[]).map((actor) => [actor.id, actor.full_name]));

  const chain: { id: string; revision_no: number; status: string; total: number; created_at: string; sent_at: string | null; accepted_at: string | null; rejected_at: string | null; superseded_at: string | null }[] = chainResult.chainRows ?? [];
  const chainReadError: unknown = chainResult.chainError;
  // SF-UX02 C3: a quotation voided with its invoice for revision may be revised once; a later revision in the chain ends that.
  // A failed chain read hides the action (the database refuses a second revision anyway: quotation_revision_exists).
  const voidedForRevision = q.status === "cancelled" && Boolean(q.void_and_revise_invoice_id);
  const canReviseAfterVoid = voidedForRevision && !chainReadError && !chain.some((row) => row.revision_no > q.revision_no);

  const primaryAction = q.status === "draft" && canManage && !itemReadError
    ? <Link href="#quotation-editor" className="ta-btn ta-btn-primary">Edit draft</Link>
    : q.status === "sent" && canManage && expiry === "expired"
      ? <Link href="#quotation-primary-action" className="ta-btn ta-btn-primary">Create revision</Link>
    : q.status === "sent" && canManage
      ? <Link href="#quotation-primary-action" className="ta-btn ta-btn-primary">Review sent actions</Link>
      : q.status === "accepted" && invoiceReadError
        ? undefined
        : q.status === "accepted" && existingInvoice?.invoice_id
          ? <Link href={`/admin/invoices/${existingInvoice.invoice_id}`} className="ta-btn ta-btn-primary">View invoice</Link>
        : q.status === "accepted" && existingInvoice
          ? undefined
          : q.status === "accepted" && canCreateInvoice
            ? <Link href="#quotation-primary-action" className="ta-btn ta-btn-primary">Create invoice</Link>
            : (q.status === "rejected" || q.status === "expired") && canManage
              ? <Link href="#quotation-primary-action" className="ta-btn ta-btn-primary">Create revision</Link>
              : undefined;

  return (
    <>
      <PageHead
        title={`${q.quotation_no} (${revisionLabel(q.revision_no)})`}
        subtitle={opportunity ? `${opportunity.opportunity_no} — ${opportunity.company_name ?? "No company on file"}` : undefined}
        action={primaryAction}
        secondaryAction={opportunity && canViewOpportunities
          ? <Link href={`/admin/sales/opportunities/${opportunity.id}`} className="ta-btn ta-btn-outline">← Back to Opportunity</Link>
          : <Link href="/admin/sales/quotations" className="ta-btn ta-btn-outline">← Back to Quotations</Link>}
      />
      {q.status === "draft" && expiry === "expired" && (
        <div className="ta-alert ta-alert-error" role="status">
          This draft&apos;s validity date ({formatMalaysiaDate(q.valid_until)}) has already passed — a revision keeps the original date. Update the validity date before sending; an expired quotation cannot be accepted.
        </div>
      )}
      {(opportunityReadError || companyReadError) && <ReadErrorState title="Customer relationship unavailable" message="The related opportunity or company details could not be fully loaded. Retry the page to refresh the relationship context." />}

      <div className="ta-lead-meta">
        <Badge status={q.status} />
        <span className="ta-lead-meta-time">
          Issued {formatMalaysiaDate(q.issue_date)}
        </span>
        <span className="ta-lead-meta-time">{QUOTATION_EXPIRY_LABELS[expiry]}</span>
        {q.rejection_reason && <span className="ta-lead-meta-time">Rejected — {q.rejection_reason}</span>}
        {q.cancellation_reason && <span className="ta-lead-meta-time">Cancelled — {q.cancellation_reason}</span>}
      </div>

      <section className="ta-quotation-summary" aria-label="Quotation overview">
        <div className="ta-quotation-summary-primary">
          <div><span>Status</span><strong><Badge status={q.status} /></strong></div>
          <div><span>Revision</span><strong>{revisionLabel(q.revision_no)}{q.superseded_at ? " · Superseded" : ""}</strong></div>
          <div><span>Customer</span><strong>{customer.company ?? "Customer not recorded"}</strong><small>{customer.contact ?? "Contact not recorded"}</small></div>
          <div><span>Related Opportunity</span><strong>{opportunity ? (canViewOpportunities ? <Link href={`/admin/sales/opportunities/${opportunity.id}`}>{opportunity.opportunity_no} →</Link> : opportunity.opportunity_no) : "Opportunity not available"}</strong></div>
          <div><span>Total</span><strong>RM {Number(q.total).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</strong></div>
          <div><span>Issue / Validity</span><strong>{formatMalaysiaDate(q.issue_date)} · {q.valid_until ? formatMalaysiaDate(q.valid_until) : "No expiry"}</strong><small>{QUOTATION_EXPIRY_LABELS[expiry]}</small></div>
          {/* SF-UX02 D-B-14: shown only when the creator name was frozen at creation (B1-M2); older quotations show nothing. */}
          {preparedByName(q.prepared_by_name_snapshot) && <div><span>Prepared by</span><strong>{preparedByName(q.prepared_by_name_snapshot)}</strong></div>}
        </div>
        <div className="ta-quotation-summary-history" aria-label="Quotation lifecycle dates">
          {q.sent_at && <span>Sent {formatMalaysiaDateTime(q.sent_at)}</span>}
          {q.accepted_at && <span>Accepted {formatMalaysiaDateTime(q.accepted_at)}</span>}
          {q.rejected_at && <span>Rejected {formatMalaysiaDateTime(q.rejected_at)}</span>}
          {q.cancelled_at && <span>Cancelled {formatMalaysiaDateTime(q.cancelled_at)}</span>}
          {q.rejection_reason && <span>Rejection reason: {q.rejection_reason}</span>}
          {q.cancellation_reason && <span>Cancellation reason: {q.cancellation_reason}</span>}
          {/* SF-UX02 M-C1: the voiding user; their name is already loaded with the activity actors (the void writes one row). */}
          {q.cancelled_by && <span>Voided by: {actorNames.get(q.cancelled_by) ?? "Staff member"}</span>}
        </div>
      </section>

      {chainReadError ? <ReadErrorState title="Revision history unavailable" message="Quotation revisions could not be loaded. Retry the page; history is not being treated as empty." /> : chain.length > 1 && (
        <Card title="Revision History">
          <div className="ta-card-pad" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div className="ta-table-wrap" style={{ width: "100%" }}><table className="ta-table"><thead><tr><th>Revision</th><th>Status</th><th>Total</th><th>Created</th><th>Sent</th><th></th></tr></thead><tbody>{chain.map((c) => <tr key={c.id} style={c.id === id ? { background: "rgba(11,58,99,.06)" } : undefined}><td><Link href={`/admin/sales/quotations/${c.id}`}><strong>{revisionLabel(c.revision_no)}</strong></Link></td><td><Badge status={c.status} /></td><td>RM {Number(c.total).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</td><td>{formatMalaysiaDate(c.created_at)}</td><td>{c.sent_at ? formatMalaysiaDate(c.sent_at) : "—"}</td><td>{c.id === id ? <span style={{ color: "var(--ta-muted)", fontSize: 12 }}>Current</span> : <Link href={`/admin/sales/quotations/${c.id}`} className="ta-btn ta-btn-outline ta-btn-sm">View</Link>}</td></tr>)}</tbody></table></div>
          </div>
        </Card>
      )}

      <div className="ta-lead-detail-grid" style={{ marginTop: 16 }}>
        <div>
          {itemReadError ? <ReadErrorState title="Line items unavailable" message="Quotation line items could not be loaded. Editing is paused so a failed read cannot appear as an empty draft." /> : q.status === "draft" && canManage ? (
            <div id="quotation-editor"><QuotationItemsEditor
              action={updateQuotationDraft.bind(null, id)}
              initialHeader={{ valid_until: q.valid_until, currency: q.currency, discount: Number(q.discount), sst_applicable: q.sst_applicable, sst_rate: Number(q.sst_rate), terms: q.terms, notes: q.notes, customer_company_name: q.customer_company_name ?? customer.company, customer_contact_name: q.customer_contact_name ?? customer.contact, customer_registration_no: q.customer_registration_no ?? customer.registration, customer_email: q.customer_email ?? customer.email, customer_phone: q.customer_phone ?? customer.phone, billing_address: q.billing_address ?? company?.billing_address ?? company?.address, training_service_address: q.training_service_address }}
              initialItems={items.map((i) => ({ description: i.description, quantity: String(i.quantity), unit: i.unit, unit_price: String(i.unit_price), discount: String(i.discount), course_id: i.course_id ?? "", course_name_snapshot: i.course_name_snapshot ?? "", hrdf_claim: i.hrdf_claim ?? false, package_includes_snapshot: normalizePackageIncludeItems(i.package_includes_snapshot) }))}
              courseOptions={courseOptions}
              submitLabel="Save Changes"
              expectedUpdatedAt={q.updated_at}
            /></div>
          ) : (
          <Card title="Line Items">
              {items.length > 0 ? (
                <div className="ta-table-wrap ta-quotation-editor-table">
                                  <table className="ta-table">
                    <thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Price</th><th>Discount</th><th>Line Total</th></tr></thead>
                    <tbody>
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td data-label="Description">
                            {item.course_name_snapshot && <div style={{ fontWeight: 600, marginBottom: 4 }}>Course: {item.course_name_snapshot}{item.hrdf_claim ? " (HRDF)" : ""}</div>}
                            <div style={{ whiteSpace: "pre-wrap" }}>{item.description}</div>
                            {item.package_includes_snapshot.length > 0 && <div style={{ marginTop: 6, fontSize: 12, color: "var(--ta-muted)" }}><strong>Package Includes:</strong> {normalizePackageIncludeItems(item.package_includes_snapshot).map((entry) => entry.label).join(", ")}</div>}
                          </td>
                          <td data-label="Quantity">{item.quantity}</td>
                          <td data-label="Unit">{item.unit}</td>
                          <td data-label="Unit price">RM {Number(item.unit_price).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</td>
                          <td data-label="Discount">RM {Number(item.discount).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</td>
                          <td data-label="Line total">RM {Number(item.line_total).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState message="No line items." />
              )}
              <div className="ta-card-pad" style={{ borderTop: "1px solid var(--ta-line)" }}>
                <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, margin: 0, maxWidth: 320, marginLeft: "auto" }}>
                  <dt>Subtotal</dt><dd style={{ margin: 0, textAlign: "right" }}>RM {Number(q.subtotal).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</dd>
                  <dt>Discount</dt><dd style={{ margin: 0, textAlign: "right" }}>− RM {Number(q.discount).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</dd>
                  <dt>Tax {q.sst_applicable ? `(SST ${q.sst_rate}%)` : "(not applicable)"}</dt><dd style={{ margin: 0, textAlign: "right" }}>RM {Number(q.tax).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</dd>
                  <dt><strong>Grand Total</strong></dt><dd style={{ margin: 0, textAlign: "right" }}><strong>RM {Number(q.total).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</strong></dd>
                </dl>
                {q.terms && (
                  <>
                    <h4 style={{ fontSize: 13, color: "var(--ta-muted)", margin: "16px 0 6px" }}>Terms</h4>
                    <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{q.terms}</p>
                  </>
                )}
                {q.notes && <><h4 style={{ fontSize: 13, color: "var(--ta-muted)", margin: "16px 0 6px" }}>Notes</h4><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{q.notes}</p></>}
              </div>
            </Card>
          )}
          {!(q.status === "draft" && canManage) && <Card title="Customer Details">
            <div className="ta-card-pad" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
              {[["Company", customer.company], ["Attention", customer.contact], ["Registration No.", customer.registration], ["Email", customer.email], ["Phone", customer.phone]].map(([label, value]) => <div key={label}><div style={{ color: "var(--ta-muted)", fontSize: 12 }}>{label}</div><div style={{ overflowWrap: "anywhere" }}>{value || "—"}</div></div>)}
              <div style={{ gridColumn: "1 / -1" }}><div style={{ color: "var(--ta-muted)", fontSize: 12 }}>Billing Address</div><div style={{ whiteSpace: "pre-wrap" }}>{q.billing_address ?? "—"}</div></div>
              <div style={{ gridColumn: "1 / -1" }}><div style={{ color: "var(--ta-muted)", fontSize: 12 }}>Training / Service Address</div><div style={{ whiteSpace: "pre-wrap" }}>{q.training_service_address ?? "—"}</div></div>
            </div>
          </Card>}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div id="quotation-primary-action" className="ta-quotation-primary-action"><QuotationActionsPanel quotationId={id} quotationNo={q.quotation_no ?? ""} wasAccepted={Boolean(q.accepted_at)} voidedForRevision={voidedForRevision} canReviseAfterVoid={canReviseAfterVoid} status={q.status} canManage={(q.status === "accepted" ? canCreateInvoice : canManage) && !(q.status === "accepted" && invoiceReadError)} canCreateInvoice={canCreateInvoice} hasExistingInvoice={Boolean(existingInvoice)} existingInvoiceId={existingInvoice?.invoice_id ?? null} isExpired={expiry === "expired"} revisionRequestId={crypto.randomUUID()} deniedReason={q.status === "accepted" ? (invoiceReadError ? "Invoice status could not be loaded. Refresh the page to try again." : invoiceDeniedReason) : statusDeniedReason} /></div>
          {canViewSponsorships && (
            <QuotationSponsorshipPanel
              supabase={supabase}
              quotationId={id}
              quotationStatus={q.status}
              quotationTotal={Number(q.total)}
              isTest={Boolean(q.is_test)}
              voidedForRevision={voidedForRevision}
              invoiceStatus={existingInvoice?.status ?? null}
              invoiceStateKnown={!invoiceReadError}
              canEdit={canEditSponsorships}
            />
          )}
          <Card title="Quotation Documents">
            <div className="ta-card-pad" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link href={`/admin/quotation-pdf/${id}`} className="ta-btn ta-btn-outline ta-btn-sm" target="_blank">Print / PDF</Link></div>
          </Card>
          <Card title="Next Action">
            <div className="ta-card-pad">{taskReadError ? <ReadErrorState title="Next action unavailable" message="Quotation tasks could not be loaded. Retry the page." /> : nextTask ? <><strong>{nextTask.title}</strong><div style={{ color: nextTaskState === "overdue" ? "var(--ta-danger)" : "var(--ta-muted)", fontSize: 13, marginTop: 4 }}>{nextTask.due_at ? formatMalaysiaDateTime(nextTask.due_at) : "No due date"} · {nextTaskState === "none" ? "Not scheduled" : nextTaskState}</div><div style={{ fontSize: 12, marginTop: 4 }}>Status: {nextTask.status.replace(/_/g, " ")}</div></> : <span style={{ color: "var(--ta-muted)" }}>No active quotation task.</span>}</div>
          </Card>
          {invoiceReadError ? <ReadErrorState title="Invoice context unavailable" message="Invoice state could not be loaded. Invoice actions are paused until the related record can be checked." /> : existingInvoice && <Card title="Invoice & Payment Summary"><div className="ta-card-pad" style={{ display: "grid", gap: 7, fontSize: 13 }}><div><strong>{existingInvoice.invoice_no}</strong> · <Badge status={existingInvoice.status} /></div><div>Total: RM {Number(existingInvoice.grand_total).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</div><div>Paid: RM {Number(existingInvoice.amount_paid).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</div><div>Balance due: RM {Number(existingInvoice.balance_due).toLocaleString("en-MY", { minimumFractionDigits: 2 })}</div><div>Payment: {paymentVisibilityLabel(existingInvoice.status, existingInvoice.payment_states.map((payment) => payment.status))}</div><div>Issue date: {formatMalaysiaDate(existingInvoice.invoice_date)} · Due: {formatMalaysiaDate(existingInvoice.due_date)}</div>{existingInvoice.invoice_id && <Link href={`/admin/invoices/${existingInvoice.invoice_id}`} className="ta-btn ta-btn-outline ta-btn-sm" style={{ justifySelf: "start" }}>View Invoice</Link>}</div></Card>}

        </div>
      </div>
      <div style={{ marginTop: 20 }}>{activityReadError ? <ReadErrorState title="Activity history unavailable" message="Quotation activity could not be loaded. Retry the page." /> : actorReadError ? <ReadErrorState title="Activity names unavailable" message="Activity loaded, but actor names could not be resolved." /> : <LeadActivityTimeline activities={(activityRows ?? []) as SalesActivityRow[]} actorNames={actorNames} />}</div>
    </>
  );
}
