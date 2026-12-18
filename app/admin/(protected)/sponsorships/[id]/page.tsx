import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleAccess, hasModuleCapability } from "../../../../../lib/auth/session";
import { isAdmin } from "../../../../../lib/auth/rbac";
import { PageHead, Card, Badge, EmptyState, ReadErrorState } from "../../../../../components/admin/ui";
import { formatMalaysiaShortDate, formatMalaysiaShortDateTime } from "../../../../../lib/date-time";
import type { SponsorshipCommitment, SponsorshipCommitmentQuotation } from "../../../../../lib/supabase/database.types";
import {
  COMMITMENT_STATUS_LABELS,
  PO_KIND_LABELS,
  SPONSOR_KIND_LABELS,
  commitmentKindLabel,
  formatRm,
  isCommitmentExpired,
  readCommitmentUsage,
} from "../../../../../lib/sales/sponsorships";
import { cancelSponsorshipCommitment, closeSponsorshipCommitment, updateSponsorshipCommitment, updateSponsorshipNotes } from "../actions";
import { SponsorshipCommitmentForm, SponsorshipNotesForm, SponsorshipReasonForm } from "../SponsorshipForms";

export const metadata = { title: "Sponsorship Reference — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

const COMMITMENT_COLUMNS = "id, commitment_type, po_kind, sponsor_kind, sponsor_company_id, sponsor_name, sponsor_registration_no, reference_no, issued_date, valid_until, amount_limit, currency, status, notes, cancellation_reason, cancelled_by, cancelled_at, is_test, created_by, created_at, updated_by, updated_at";

type QuotationRef = { id: string; quotation_no: string; revision_no: number; status: string };

export default async function SponsorshipDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await requireRole("editor");
  await requireModuleAccess("sponsorships");
  const [canEdit, canViewQuotations] = await Promise.all([
    hasModuleCapability("sponsorships", "edit", profile),
    hasModuleAccess("sales_quotations"),
  ]);
  // D-PD-8: cancelling needs the Admin role as well; cancel_sponsorship_commitment re-checks both.
  const canCancel = canEdit && isAdmin(profile.role);
  const { id } = await params;
  const supabase = await createSupabaseServerClient();

  const { data: row, error: readError } = await supabase.from("sponsorship_commitments").select(COMMITMENT_COLUMNS).eq("id", id).maybeSingle();
  if (readError) {
    console.error("sponsorship read failed", { code: readError.code ?? null });
    return <><PageHead title="Sponsorship reference" /><ReadErrorState message="This sponsorship reference could not be loaded. Retry the page." /></>;
  }
  if (!row) notFound();
  const c = row as Omit<SponsorshipCommitment, "reference_norm" | "sponsor_name_norm">;

  const loadLinks = async () => {
    const { data: linkRows, error: linkError } = await supabase
      .from("sponsorship_commitment_quotations")
      .select("commitment_id, quotation_id, expected_amount, linked_by, linked_at")
      .eq("commitment_id", id)
      .order("linked_at", { ascending: true });
    const links = (linkRows ?? []) as SponsorshipCommitmentQuotation[];
    const quotationIds = links.map((link) => link.quotation_id);
    // Quotation numbers need Quotations view (RLS); without it the links show without a number.
    const { data: quotationRows, error: quotationError } = canViewQuotations && quotationIds.length > 0
      ? await supabase.from("sales_quotations").select("id, quotation_no, revision_no, status").in("id", quotationIds)
      : { data: [], error: null };
    return { links, linkError, quotations: new Map(((quotationRows ?? []) as QuotationRef[]).map((q) => [q.id, q])), quotationError };
  };
  const [{ links, linkError, quotations, quotationError }, { data: usageData, error: usageError }, { data: companyRow }] = await Promise.all([
    loadLinks(),
    supabase.rpc("get_sponsorship_commitment_usage", { p_commitment_ids: [id], p_include_test: c.is_test }),
    c.sponsor_company_id
      ? supabase.from("companies").select("company_name").eq("id", c.sponsor_company_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (linkError) console.error("sponsorship links read failed", { code: linkError.code ?? null });
  if (quotationError) console.error("sponsorship quotation refs read failed", { code: quotationError.code ?? null });
  if (usageError) console.error("sponsorship usage read failed", { code: usageError.code ?? null });
  const usage = readCommitmentUsage(usageData).get(id) ?? null;
  const companyName = (companyRow as { company_name?: string } | null)?.company_name ?? null;
  const expired = c.status === "active" && isCommitmentExpired(c.valid_until);
  const kind = commitmentKindLabel(c.commitment_type, c.po_kind);

  return (
    <>
      <PageHead
        title={`${kind} ${c.reference_no}`}
        subtitle={`${c.sponsor_name} · ${SPONSOR_KIND_LABELS[c.sponsor_kind]}${c.is_test ? " · Test record" : ""}`}
        secondaryAction={<Link href="/admin/sponsorships" className="ta-btn ta-btn-outline">← Back to Sponsorships</Link>}
      />
      <section className="ta-summary-card" aria-label="Sponsorship reference overview">
        <div className="ta-summary-card-grid">
          <div className="ta-summary-card-item"><span>Status</span><strong><Badge status={c.status} label={COMMITMENT_STATUS_LABELS[c.status]} /></strong>{expired && <small>Past its valid-until date</small>}</div>
          <div className="ta-summary-card-item"><span>Type</span><strong>{kind}</strong>{c.po_kind && <small>{PO_KIND_LABELS[c.po_kind]}</small>}</div>
          <div className="ta-summary-card-item"><span>Sponsor</span><strong>{c.sponsor_name}</strong>{c.sponsor_registration_no && <small>Reg. No. {c.sponsor_registration_no}</small>}</div>
          <div className="ta-summary-card-item"><span>Company link</span><strong>{c.sponsor_company_id ? (companyName ?? "Linked company") : "None (name only)"}</strong></div>
          <div className="ta-summary-card-item"><span>Issued / Valid until</span><strong>{c.issued_date ? formatMalaysiaShortDate(c.issued_date) : "—"} · {c.valid_until ? formatMalaysiaShortDate(c.valid_until) : "—"}</strong></div>
          <div className="ta-summary-card-item"><span>Amount limit</span><strong>{formatRm(c.amount_limit)}</strong><small>Information only</small></div>
          <div className="ta-summary-card-item"><span>Expected on quotations</span><strong>{usage ? formatRm(usage.expected_total) : "—"}</strong>{usage && <small>{usage.linked_quotations} live quotation(s)</small>}</div>
          <div className="ta-summary-card-item"><span>Payments</span><strong>No payer data yet</strong><small>Recorded from Release 2</small></div>
        </div>
      </section>
      {usageError && <div className="ta-alert ta-alert-warning" role="status">Usage figures could not be loaded. The reference itself is shown in full.</div>}
      {c.status === "cancelled" && (
        <div className="ta-alert ta-alert-info" role="status">Cancelled {c.cancelled_at ? formatMalaysiaShortDateTime(c.cancelled_at) : ""}{c.cancellation_reason ? ` — ${c.cancellation_reason}` : ""}. Invoices already issued with this reference keep it unchanged.</div>
      )}

      <div className="ta-lead-detail-grid" style={{ marginTop: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Card title="Linked quotations">
            {linkError ? (
              <ReadErrorState message="Linked quotations could not be loaded. Retry the page." />
            ) : links.length === 0 ? (
              <EmptyState message="Not linked to any quotation. Link it from the quotation page." />
            ) : (
              <div className="ta-table-wrap">
                <table className="ta-table">
                  <thead><tr><th>Quotation</th><th>Status</th><th>Expected share</th><th>Linked</th></tr></thead>
                  <tbody>
                    {links.map((link) => {
                      const q = quotations.get(link.quotation_id);
                      return (
                        <tr key={link.quotation_id}>
                          <td data-label="Quotation">{q ? <Link href={`/admin/sales/quotations/${q.id}`}>{q.quotation_no} (R{q.revision_no})</Link> : <span style={{ color: "var(--ta-muted)" }}>Quotation (needs Quotations access)</span>}</td>
                          <td data-label="Status">{q ? <Badge status={q.status} /> : "—"}</td>
                          <td data-label="Expected share">{formatRm(link.expected_amount)}</td>
                          <td data-label="Linked">{formatMalaysiaShortDate(link.linked_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          {c.status === "active" && canEdit && (
            <Card title="Edit reference">
              <div className="ta-card-pad">
                <p style={{ margin: "0 0 10px", fontSize: 13, color: "var(--ta-muted)" }}>Once an invoice that uses this reference has been issued, these details are frozen; only the notes and valid-until date (next card) can still change.</p>
                <SponsorshipCommitmentForm
                  action={updateSponsorshipCommitment.bind(null, id)}
                  submitLabel="Save changes"
                  initial={{
                    commitment_type: c.commitment_type,
                    po_kind: c.po_kind ?? "",
                    sponsor_kind: c.sponsor_kind,
                    sponsor_company_id: c.sponsor_company_id ?? "",
                    sponsor_company_label: companyName ?? "",
                    sponsor_name: c.sponsor_name,
                    sponsor_registration_no: c.sponsor_registration_no ?? "",
                    reference_no: c.reference_no,
                    issued_date: c.issued_date ?? "",
                    valid_until: c.valid_until ?? "",
                    amount_limit: c.amount_limit === null ? "" : Number(c.amount_limit).toFixed(2),
                    notes: c.notes ?? "",
                  }}
                />
              </div>
            </Card>
          )}
          {c.status !== "active" && c.notes && <Card title="Notes"><div className="ta-card-pad" style={{ whiteSpace: "pre-wrap" }}>{c.notes}</div></Card>}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {c.status === "active" && canEdit && (
            <Card title="Notes and validity">
              <div className="ta-card-pad"><SponsorshipNotesForm action={updateSponsorshipNotes.bind(null, id)} initial={{ valid_until: c.valid_until ?? "", notes: c.notes ?? "" }} /></div>
            </Card>
          )}
          {c.status === "active" && canEdit && (
            <Card title="Close">
              <div className="ta-card-pad">
                <SponsorshipReasonForm action={closeSponsorshipCommitment.bind(null, id)} label="Reason (optional)" buttonLabel="Close reference" required={false} hint="For example, the sponsor has paid in full. Closing has no money effect." />
              </div>
            </Card>
          )}
          {(c.status === "active" || c.status === "closed") && canCancel && (
            <Card title="Cancel">
              <div className="ta-card-pad">
                <SponsorshipReasonForm action={cancelSponsorshipCommitment.bind(null, id)} label="Cancellation reason" buttonLabel="Cancel reference" required danger hint="Admin only. Issued invoices keep the reference they were printed with." />
              </div>
            </Card>
          )}
          {!canEdit && <div className="ta-alert ta-alert-info" role="status">You have view-only access to Sponsorships.</div>}
          <Card title="Record">
            <div className="ta-card-pad" style={{ display: "grid", gap: 6, fontSize: 13 }}>
              <div>Created {formatMalaysiaShortDateTime(c.created_at)}</div>
              <div>Last updated {formatMalaysiaShortDateTime(c.updated_at)}</div>
              <div>Currency {c.currency}</div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
