import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleAccess, isCapabilityRoleEligible } from "../../../../../lib/auth/session";
import { isAdmin } from "../../../../../lib/auth/rbac";
import { PageHead, Card, Badge, EmptyState } from "../../../../../components/admin/ui";
import {
  effectiveInvoiceStatus,
  PAYMENT_PROVIDER_LABELS,
  type InvoiceRow,
  type InvoiceItemRow,
  type InvoicePaymentRow,
  type ReceiptRow,
} from "../../../../../lib/sales/invoices";
import { generateReceiptAction } from "../actions";
import { getToyyibpayCapability } from "../../../../../lib/payments/toyyibpay";
import { InvoiceDraftForm } from "./InvoiceDraftForm";
import { InvoiceActionsPanel } from "./InvoiceActionsPanel";
import { HrdfClaimCard } from "./HrdfClaimCard";
import { InvoiceSponsorshipCard } from "../../sponsorships/InvoiceSponsorshipCard";
import { formatMalaysiaShortDate, formatMalaysiaShortDateTime } from "../../../../../lib/date-time";
import { INVOICE_DUE_DAYS, preparedByName } from "../../../../../lib/sales/document-defaults";
import { loadDocumentDefaults } from "../../../../../lib/sales/document-settings";
import { issuedByName, parsePaymentBlockSnapshot } from "../../../../../lib/documents/payment-block";
import type { HrdfClaim } from "../../../../../lib/supabase/database.types";

export const metadata = { title: "Invoice Detail — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

function fmt(n: number) {
  return `RM ${Number(n).toLocaleString("en-MY", { minimumFractionDigits: 2 })}`;
}
// SF-FT02 W3 B4: dates and times in Malaysia, whatever the server's own timezone.
function fmtDate(d: string | null) {
  return formatMalaysiaShortDate(d);
}
function fmtDateTime(d: string | null) {
  return formatMalaysiaShortDateTime(d);
}

/** SF-FT02 W3 (INV-DET): a failed read must not render as an empty or partial invoice; the detail goes to the server log only. */
function readFailed(step: string, invoiceId: string, error: { code?: string } | null): never {
  console.error("Invoice detail read failed", { step, invoiceId, code: error?.code ?? null });
  throw new Error("The invoice could not be loaded. Reload the page and try again.");
}

function fmtTaxRate(rate: number) {
  return Number(rate).toLocaleString("en-MY", { maximumFractionDigits: 2 });
}
function taxDisplayLabel(label: string | null, rate: number) {
  const base = label?.trim() || "SST";
  return rate > 0 && !/%$/.test(base) ? `${base} (${fmtTaxRate(rate)}%)` : base;
}

/** Row of get_invoice_reconciliation_items (SF-FT02 W1 B2-INV amendment, R-2). Only these five fields exist. */
type ReconciliationItem = { item_type: string; attempt_id: string; occurred_at: string | null; amount: number | string | null; next_action: string };
const RECON_TITLE: Record<string, string> = {
  open_link_on_cancelled: "Payment link still open on a cancelled invoice",
  closure_blocked_pending: "Payment link could not be closed (unfinished ToyyibPay payment)",
  late_success_watch: "Watch: link closed while a payment could still complete",
  provider_payment_unbooked: "ToyyibPay payment not booked automatically",
};
const RECON_TONE: Record<string, string> = {
  provider_payment_unbooked: "ta-alert-error",
  late_success_watch: "ta-alert-info",
};

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole("editor");
  const capabilityEligible = isCapabilityRoleEligible(profile);
  // B2-a: independent module checks, run together. requireModuleAccess still redirects on a denial.
  // canEditInvoices: invoice, payment and receipt actions need Invoices edit. HRDF claims are managed outside the
  // CRM (S1), so no HRDF edit right is consulted here.
  // invoicesAdminGrant: asked only for a capability-eligible profile, as before.
  const [, canEditInvoices, invoicesAdminGrant, canViewSponsorships, sponsorshipsEditGrant] = await Promise.all([
    requireModuleAccess("invoices"),
    hasModuleAccess("invoices", "edit"),
    capabilityEligible ? hasModuleAccess("invoices", "admin") : Promise.resolve(false),
    // SF-UX02 D1: Sponsorships view shows a draft's live links; the M-D1d exemption needs the Admin role + Sponsorships edit.
    hasModuleAccess("sponsorships"),
    capabilityEligible ? hasModuleAccess("sponsorships", "edit") : Promise.resolve(false),
  ]);
  const canManageExemption = capabilityEligible && sponsorshipsEditGrant && isAdmin(profile.role);
  // Same rule as app.can_module('invoices', 'edit'): admin, or an Editor with Custom Module Access, plus Invoices edit.
  const canManage = capabilityEligible && canEditInvoices;
  // SF-FT02 W1 B2-INV (S-A): Invoices Admin = app.can_module('invoices','admin') — admin role, or an Editor with Custom
  // Module Access AND an explicit invoices=admin grant. Only used to show the stale-link action; the action and the
  // database re-check it.
  const canAdminInvoices = capabilityEligible && invoicesAdminGrant;
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  // Phase 2F production-visibility guard. Computed server-side via
  // getToyyibpayCapability() (lib/payments/toyyibpay.ts), which reads only
  // TOYYIBPAY_ENV (a mode string, never NEXT_PUBLIC_*) -- only the derived
  // `enabled`/`isSandbox` booleans cross into the client component's props,
  // never the raw env value and never TOYYIBPAY_USER_SECRET_KEY/
  // TOYYIBPAY_CATEGORY_CODE. A deployment with TOYYIBPAY_ENV unset or set
  // to anything other than "sandbox"/"production" gets no ToyyibPay card at
  // all -- not a disabled one, not a dead-end button, simply absent. The
  // resolver's own hard fail-closed gate (lib/payments/toyyibpay.ts) stays
  // as defense-in-depth regardless of what this flag renders -- this flag
  // is a UX guard, not the actual security boundary.
  const toyyibpayCapability = getToyyibpayCapability();
  const toyyibpayEnabled = toyyibpayCapability.enabled;
  const toyyibpayIsSandbox = toyyibpayCapability.isSandbox;

  const { data: invoice, error: invoiceError } = await supabase.from("invoices").select("*").eq("id", id).maybeSingle();
  if (invoiceError) readFailed("invoice", id, invoiceError);
  if (!invoice) notFound();
  const inv = invoice as InvoiceRow;
  const showTax = inv.sst_applicable === true || (inv.sst_applicable === null && Number(inv.tax_amount) > 0);
  const taxLabel = taxDisplayLabel(inv.tax_label_snapshot, Number(inv.tax_rate));

  // B2-b: these six reads depend only on the invoice id / head row, so they run together. Errors are still checked
  // one by one in the same order as before (quotation, opportunity, items, hrdf_claim, payments), so the first
  // failure label is unchanged and nothing renders partially. Receipts stay after payments (they need payment ids).
  const [
    { data: quotation, error: quotationError },
    { data: opportunityRefRows, error: opportunityError },
    { data: itemRows, error: itemsError },
    { data: claimRow, error: claimError },
    { data: paymentRows, error: paymentsError },
    { data: reconRows, error: reconError },
    { data: replacesRow, error: replacesError },
    { data: replacedByRow, error: replacedByError },
  ] = await Promise.all([
    supabase.from("sales_quotations").select("id, quotation_no").eq("id", inv.quotation_id).maybeSingle(),
    // SF-UX02 Q0: reference fields only, through the definer RPC (no sales_opportunities row access needed).
    supabase.rpc("get_opportunity_refs", { p_ids: [inv.opportunity_id] }),
    supabase.from("invoice_items").select("*").eq("invoice_id", id).order("sort_order"),
    (supabase.from("hrdf_claims") as any).select("*").eq("invoice_id", id).maybeSingle(),
    supabase.from("invoice_payments").select("*").eq("invoice_id", id).order("created_at", { ascending: false }),
    // SF-FT02 W1 B2-INV amendment (R-2, B2-N1): see the reconciliation note below.
    supabase.rpc("get_invoice_reconciliation_items", { p_invoice_id: id }),
    // SF-UX02 C3: the two ends of a void & revise replacement (M-C3a: at most one replacement per original).
    inv.replaces_invoice_id
      ? supabase.from("invoices").select("id, invoice_no").eq("id", inv.replaces_invoice_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("invoices").select("id, invoice_no").eq("replaces_invoice_id", id).maybeSingle(),
  ]);
  if (quotationError) readFailed("quotation", id, quotationError);
  if (opportunityError) readFailed("opportunity", id, opportunityError);
  const opportunity = ((opportunityRefRows ?? []) as { id: string; opportunity_no: string; company_name: string | null }[])[0] ?? null;
  if (itemsError) readFailed("items", id, itemsError);
  const items = (itemRows ?? []) as InvoiceItemRow[];
  if (claimError) readFailed("hrdf_claim", id, claimError);
  if (replacesError) readFailed("replaces", id, replacesError);
  if (replacedByError) readFailed("replaced_by", id, replacedByError);
  const replaces = (replacesRow ?? null) as { id: string; invoice_no: string } | null;
  const replacedBy = (replacedByRow ?? null) as { id: string; invoice_no: string } | null;
  const hrdfClaim = (claimRow ?? null) as HrdfClaim | null;
  if (paymentsError) readFailed("payments", id, paymentsError);
  const payments = (paymentRows ?? []) as InvoicePaymentRow[];
  const successfulPaymentIds = payments.filter((payment) => payment.status === "successful").map((payment) => payment.id);
  const { data: receiptRows, error: receiptsError } = successfulPaymentIds.length > 0
    ? await supabase.from("receipts").select("*").in("invoice_payment_id", successfulPaymentIds)
    : { data: [] as ReceiptRow[], error: null };
  if (receiptsError) readFailed("receipts", id, receiptsError);
  const receiptsByPaymentId = new Map(((receiptRows ?? []) as ReceiptRow[]).map((receipt) => [receipt.invoice_payment_id, receipt]));
  // Most recent row already first (query is ordered desc) -- the ToyyibPay
  // card reflects this persisted state directly rather than re-deriving it,
  // so it shows correctly on first load, not just right after a Generate
  // click. Next.js's revalidatePath (already called by every ToyyibPay
  // Server Action) refreshes this prop automatically once an action
  // completes -- no separate client-side sync logic needed.
  const latestToyyibpayAttempt = payments.find((p) => p.payment_provider === "toyyibpay") ?? null;

  // SF-FT02 W1 B2-INV amendment (R-2, B2-N1): everything on this invoice that needs reconciliation, from the restricted
  // read RPC (same rule as reading the invoice; no audit_logs access is granted - M-S5d). Read-only: nothing here
  // records, refunds or changes a payment. A failed read is shown, never treated as "nothing to reconcile".
  const invoiceCancelled = inv.status === "cancelled";
  const reconItems = ((reconRows ?? []) as ReconciliationItem[]);
  // Super Admin attested close (D-SBX1-5): only the real Super Admin role sees the form; the action and the database re-check it.
  const isSuperAdmin = profile.role === "super_admin" && profile.is_active === true;
  // SF-UX02 C3 (C-6): void & revise needs the Admin role AND Invoices Admin; the action and void_and_revise_invoice() re-check it.
  const canVoidAndRevise = canAdminInvoices && isAdmin(profile.role);
  const attestEvidenceAt = latestToyyibpayAttempt?.status === "pending"
    ? reconItems.find((item) => item.item_type === "closure_blocked_pending" && item.attempt_id === latestToyyibpayAttempt.id)?.occurred_at ?? null
    : null;
  // SF-UX02 B2: the draft form recomputes the due date with the active settings' due days (not a fixed 7).
  const draftDefaults = inv.status === "draft" && canManage ? await loadDocumentDefaults(supabase) : null;
  // D-B2-5: "Issued by" (invoices only) and the settings version of the frozen payment block. Staff never see the account
  // number here; it is printed only on the payable invoice PDF.
  const issuedBy = issuedByName(inv.issued_by_name_snapshot);
  const paymentBlock = parsePaymentBlockSnapshot(inv.payment_block_snapshot);

  return (
    <>
      <PageHead
        title={inv.invoice_no}
        subtitle={[
          inv.quotation_number_snapshot ? `from ${inv.quotation_number_snapshot}` : quotation ? `from ${quotation.quotation_no}` : undefined,
          opportunity ? `${opportunity.opportunity_no} — ${opportunity.company_name ?? "No company on file"}` : undefined,
        ].filter(Boolean).join(" · ")}
        action={
          <div style={{ display: "flex", gap: 8 }}>
            {opportunity && <Link href={`/admin/sales/opportunities/${opportunity.id}`} className="ta-btn ta-btn-outline">← Opportunity</Link>}
            {inv.status !== "draft" && <Link href={`/admin/invoice-pdf/${id}`} target="_blank" className="ta-btn ta-btn-outline">🖨 Print / PDF</Link>}
          </div>
        }
      />

      {/* UX-S1 (D-UX-3): same summary-card language as the opportunity and quotation pages. Display only: every
          figure is a stored invoice column, nothing is recalculated here. */}
      <section className="ta-summary-card" aria-label="Invoice overview">
        <div className="ta-summary-card-grid">
          <div className="ta-summary-card-item"><span>Status</span><strong><Badge status={effectiveInvoiceStatus(inv)} /></strong></div>
          <div className="ta-summary-card-item"><span>Invoice date</span><strong>{fmtDate(inv.invoice_date)}</strong></div>
          <div className="ta-summary-card-item"><span>Due date</span><strong>{fmtDate(inv.due_date)}</strong>{inv.payment_terms && <small>{inv.payment_terms}</small>}</div>
          <div className="ta-summary-card-item"><span>Grand total</span><strong>{fmt(inv.grand_total)}</strong></div>
          <div className="ta-summary-card-item"><span>Amount paid</span><strong>{fmt(inv.amount_paid)}</strong></div>
          <div className="ta-summary-card-item"><span>Balance due</span><strong>{fmt(inv.balance_due)}</strong></div>
          {/* SF-UX02 D-B-14: shown only when the creator name was frozen at creation (B1-M2); older invoices show nothing. */}
          {preparedByName(inv.prepared_by_name_snapshot) && <div className="ta-summary-card-item"><span>Prepared by</span><strong>{preparedByName(inv.prepared_by_name_snapshot)}</strong></div>}
          {issuedBy && <div className="ta-summary-card-item"><span>Issued by</span><strong>{issuedBy}</strong></div>}
          {replaces && <div className="ta-summary-card-item"><span>Replaces</span><strong><Link href={`/admin/invoices/${replaces.id}`}>{replaces.invoice_no}</Link></strong><small>voided for revision</small></div>}
          {replacedBy && <div className="ta-summary-card-item"><span>Replaced by</span><strong><Link href={`/admin/invoices/${replacedBy.id}`}>{replacedBy.invoice_no}</Link></strong></div>}
          {inv.status !== "draft" && inv.payment_block_snapshot != null && (
            <div className="ta-summary-card-item"><span>Payment block</span><strong>{paymentBlock.version === 1 ? `Settings v${paymentBlock.settingsVersionNo}` : paymentBlock.version === 0 ? "Default (no account number)" : "Not shown (check with Finance)"}</strong></div>
          )}
        </div>
      </section>

      <div className="ta-invoice-detail-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {inv.status === "draft" && canManage && (
            <InvoiceDraftForm
              invoiceId={id}
              dueDays={draftDefaults?.invoiceDueDays ?? INVOICE_DUE_DAYS}
              initial={{
                invoice_date: inv.invoice_date,
                due_date: inv.due_date,
                billing_name: inv.billing_name,
                billing_company: inv.billing_company,
                billing_registration_no: inv.billing_registration_no,
                billing_address: inv.billing_address,
                billing_email: inv.billing_email,
                billing_phone: inv.billing_phone,
                notes: inv.notes,
                payment_terms: inv.payment_terms,
              }}
            />
          )}

          <Card title="Bill To">
            <div className="ta-card-pad" style={{ fontSize: 14, lineHeight: 1.6 }}>
              <strong>{inv.billing_name}</strong>
              {inv.billing_company && <div>{inv.billing_company}</div>}
              {inv.billing_registration_no && <div style={{ color: "var(--ta-muted)", fontSize: 12 }}>Reg. No. {inv.billing_registration_no}</div>}
              {inv.billing_address && <div style={{ whiteSpace: "pre-wrap" }}>{inv.billing_address}</div>}
              {inv.billing_email && <div>{inv.billing_email}</div>}
              {inv.billing_phone && <div>{inv.billing_phone}</div>}
            </div>
          </Card>

          {inv.training_service_address_snapshot && (
            <Card title="Training / Service Address">
              <div className="ta-card-pad" style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                {inv.training_service_address_snapshot}
              </div>
            </Card>
          )}

          <Card title="Line Items">
            {items.length > 0 ? (
              <>
              <div className="ta-table-wrap ta-invoice-desktop-table">
                <table className="ta-table">
                  <thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Price</th><th>Discount</th><th>Line Total</th></tr></thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          {item.course_name_snapshot && <div style={{ fontWeight: 600 }}>{item.course_name_snapshot}{item.hrdf_claim ? " (HRDF)" : ""}</div>}
                          <div>{item.description}</div>
                          {item.package_includes_snapshot.length > 0 && (
                            <div style={{ color: "var(--ta-muted)", fontSize: 12 }}>
                              Package Includes: {item.package_includes_snapshot.map((entry) => String(entry.label ?? entry.key ?? "")).filter(Boolean).join(", ")}
                            </div>
                          )}
                        </td>
                        <td>{item.quantity}</td>
                        <td>{item.unit}</td>
                        <td>{fmt(item.unit_price)}</td>
                        <td>{fmt(item.discount)}</td>
                        <td>{fmt(item.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ta-invoice-mobile-items" aria-label="Invoice line items">
                {items.map((item) => (
                  <article className="ta-invoice-mobile-item" key={item.id}>
                    <div className="ta-invoice-mobile-item-title">
                      {item.course_name_snapshot && <strong>{item.course_name_snapshot}{item.hrdf_claim ? " (HRDF)" : ""}</strong>}
                      <span>{item.description}</span>
                      {item.package_includes_snapshot.length > 0 && (
                        <small>Package Includes: {item.package_includes_snapshot.map((entry) => String(entry.label ?? entry.key ?? "")).filter(Boolean).join(", ")}</small>
                      )}
                    </div>
                    <dl className="ta-invoice-mobile-item-values">
                      <div><dt>Qty</dt><dd>{item.quantity}</dd></div>
                      <div><dt>Unit</dt><dd>{item.unit}</dd></div>
                      <div><dt>Unit Price</dt><dd>{fmt(item.unit_price)}</dd></div>
                      <div><dt>Discount</dt><dd>{fmt(item.discount)}</dd></div>
                      <div><dt>Amount</dt><dd><strong>{fmt(item.line_total)}</strong></dd></div>
                    </dl>
                  </article>
                ))}
              </div>
              </>
            ) : (
              <EmptyState message="No line items." />
            )}
            <div className="ta-card-pad" style={{ borderTop: "1px solid var(--ta-line)" }}>
              <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, margin: 0, maxWidth: 320, marginLeft: "auto" }}>
                <dt>Subtotal</dt><dd style={{ margin: 0, textAlign: "right" }}>{fmt(inv.subtotal)}</dd>
                <dt>Discount</dt><dd style={{ margin: 0, textAlign: "right" }}>− {fmt(inv.discount_amount)}</dd>
                {showTax && <><dt>{taxLabel}</dt><dd style={{ margin: 0, textAlign: "right" }}>{fmt(inv.tax_amount)}</dd></>}
                <dt><strong>Grand Total</strong></dt><dd style={{ margin: 0, textAlign: "right" }}><strong>{fmt(inv.grand_total)}</strong></dd>
                <dt>Amount Paid</dt><dd style={{ margin: 0, textAlign: "right" }}>{fmt(inv.amount_paid)}</dd>
                <dt><strong>Balance Due</strong></dt><dd style={{ margin: 0, textAlign: "right" }}><strong>{fmt(inv.balance_due)}</strong></dd>
              </dl>
              {inv.payment_terms && (
                <>
                  <h4 style={{ fontSize: 13, color: "var(--ta-muted)", margin: "16px 0 6px" }}>Payment Terms</h4>
                  <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{inv.payment_terms}</p>
                </>
              )}
            </div>
          </Card>

          <InvoiceSponsorshipCard
            supabase={supabase}
            invoiceId={id}
            invoiceStatus={inv.status}
            quotationId={inv.quotation_id}
            snapshotRaw={inv.sponsorship_snapshot}
            canViewSponsorships={canViewSponsorships}
            canManageExemption={canManageExemption}
          />

          {(reconError || reconItems.length > 0) && (
            <Card title="Payments needing reconciliation">
              <div className="ta-card-pad" style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {reconError && (
                  <div className="ta-alert ta-alert-error" role="alert">
                    The reconciliation list could not be loaded. Do not assume there is nothing to reconcile — reload the page or ask the Owner.
                  </div>
                )}
                {reconItems.map((item, index) => (
                  <div key={`${item.item_type}-${item.attempt_id}-${index}`} className={`ta-alert ${RECON_TONE[item.item_type] ?? "ta-alert-warning"}`} role="status">
                    <strong>{RECON_TITLE[item.item_type] ?? "Needs reconciliation"}</strong>
                    {item.amount !== null && <> · {fmt(Number(item.amount))}</>}
                    {item.occurred_at && <> · {fmtDateTime(item.occurred_at)}</>}
                    <div>{item.next_action}</div>
                  </div>
                ))}
                <div style={{ color: "var(--ta-muted)", fontSize: 12 }}>Never record a second manual payment or a refund from this page for these items; reconcile with the Owner first.</div>
              </div>
            </Card>
          )}

          <Card title="Payment History">
            {payments.length > 0 ? (
              <>
              <div className="ta-table-wrap ta-invoice-desktop-table">
                <table className="ta-table">
                  <thead><tr><th>Paid</th><th>Method</th><th>Amount</th><th>Reference</th><th>Status</th></tr></thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>{fmtDate(p.paid_at)}</td>
                        <td>{PAYMENT_PROVIDER_LABELS[p.payment_provider]}{p.payment_method ? ` — ${p.payment_method}` : ""}</td>
                        <td>{fmt(p.amount)}</td>
                        <td>
                          {p.payment_provider === "toyyibpay" && p.status === "successful"
                            ? (p.provider_transaction_id ?? p.provider_bill_code ?? "—")
                            : (p.payment_reference ?? p.provider_bill_code ?? "—")}
                          {p.payment_provider === "toyyibpay" && p.status === "pending" && invoiceCancelled && (
                            <div style={{ fontSize: 11, color: "var(--ta-muted)" }}>Payment link closed — invoice cancelled; reconciliation required</div>
                          )}
                          {p.payment_provider === "toyyibpay" && p.status === "pending" && p.payment_url && !invoiceCancelled && (
                            <>
                              {" "}
                              <a href={p.payment_url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                                {toyyibpayIsSandbox ? "(open sandbox link ↗)" : "(open payment link ↗)"}
                              </a>
                              <div style={{ fontSize: 11, color: "var(--ta-muted)" }}>Requested {fmtDateTime(p.created_at)}</div>
                            </>
                          )}
                          {p.payment_provider === "toyyibpay" && p.status === "successful" && p.verified_amount !== null && (
                            <div style={{ fontSize: 11, color: "var(--ta-muted)" }}>
                              ✓ Provider-verified RM {Number(p.verified_amount).toLocaleString("en-MY", { minimumFractionDigits: 2 })}
                              {p.callback_received_at ? " · via callback" : " · via return-page verification"}
                            </div>
                          )}
                          {p.status === "successful" && (
                            receiptsByPaymentId.get(p.id)
                              ? <div style={{ marginTop: 6 }}><Link href={`/admin/receipt-pdf/${receiptsByPaymentId.get(p.id)!.id}`} className="ta-btn ta-btn-outline ta-btn-sm">View Receipt</Link></div>
                              : p.payment_source === "hrdf"
                                ? <div style={{ marginTop: 6, color: "var(--ta-muted)", fontSize: 12 }}>HRDF receipt unavailable in Receipt V1.</div>
                                : canManage && <form action={generateReceiptAction} style={{ marginTop: 6 }}><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="invoice_id" value={id} /><button type="submit" className="ta-btn ta-btn-outline ta-btn-sm">Generate Receipt</button></form>
                          )}
                        </td>
                        <td><Badge status={p.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ta-invoice-mobile-payments" aria-label="Payment history">
                {payments.map((p) => (
                  <article className="ta-invoice-mobile-payment" key={p.id}>
                    <div><span>Paid</span><strong>{fmtDate(p.paid_at)}</strong></div>
                    <div><span>Method</span><strong>{PAYMENT_PROVIDER_LABELS[p.payment_provider]}</strong>{p.payment_method && <small>{p.payment_method}</small>}</div>
                    <div><span>Amount</span><strong>{fmt(p.amount)}</strong></div>
                    <div><span>Reference</span><strong>{p.payment_provider === "toyyibpay" && p.status === "successful" ? (p.provider_transaction_id ?? p.provider_bill_code ?? "—") : (p.payment_reference ?? p.provider_bill_code ?? "—")}</strong></div>
                    <div><span>Status</span><Badge status={p.status} /></div>
                  </article>
                ))}
              </div>
              </>
            ) : (
              <EmptyState icon="💳" message="No payments recorded yet." />
            )}
          </Card>

          <HrdfClaimCard applicable={items.some((item) => item.hrdf_claim === true)} claim={hrdfClaim} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <InvoiceActionsPanel
            invoiceId={id}
            status={inv.status}
            balanceDue={Number(inv.balance_due)}
            amountPaid={Number(inv.amount_paid)}
            canManage={canManage}
            canAdminInvoices={canAdminInvoices}
            canVoidAndRevise={canVoidAndRevise}
            toyyibpayEnabled={toyyibpayEnabled}
            toyyibpayIsSandbox={toyyibpayIsSandbox}
            latestToyyibpayAttempt={latestToyyibpayAttempt}
            invoiceNo={inv.invoice_no}
            cancellationReason={inv.cancellation_reason ?? null}
            initialPaymentKey={crypto.randomUUID()}
            currentUserId={profile.id}
            isSuperAdmin={isSuperAdmin}
            attestEvidenceAt={attestEvidenceAt}
          />
        </div>
      </div>
    </>
  );
}
