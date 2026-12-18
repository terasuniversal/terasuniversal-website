import Link from "next/link";
import type { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { Card, ReadErrorState } from "../../../../components/admin/ui";
import { commitmentKindLabel, formatRm, readCommitmentList } from "../../../../lib/sales/sponsorships";
import { linkSponsorshipToQuotation, unlinkSponsorshipFromQuotation } from "./actions";
import { SponsorshipLinkForm, SponsorshipReasonForm } from "./SponsorshipForms";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

const LINKABLE_STATUSES = new Set(["draft", "sent", "accepted"]);

/**
 * SF-UX02 D1 (A-1) "Sponsorship references" on the quotation page: a separate step after the quotation exists. The
 * page renders it only for Sponsorships view; the buttons need Sponsorships edit. The draft/invoice state shown here
 * only decides which buttons appear: link_/unlink_commitment_* re-check it under row locks and refuse with
 * invoice_already_issued or invoice_created_concurrently.
 */
export async function QuotationSponsorshipPanel({
  supabase,
  quotationId,
  quotationStatus,
  quotationTotal,
  isTest,
  voidedForRevision,
  invoiceStatus,
  invoiceStateKnown,
  canEdit,
}: {
  supabase: ServerClient;
  quotationId: string;
  quotationStatus: string;
  quotationTotal: number;
  isTest: boolean;
  voidedForRevision: boolean;
  /** null: no invoice yet. */
  invoiceStatus: string | null;
  /** false when the invoice summary could not be read: links and unlinks are then paused. */
  invoiceStateKnown: boolean;
  canEdit: boolean;
}) {
  const linkable = invoiceStateKnown && LINKABLE_STATUSES.has(quotationStatus) && (invoiceStatus === null || invoiceStatus === "draft");
  const loadCandidates = async () => {
    if (!(canEdit && linkable)) return { data: null, error: null };
    return supabase.rpc("list_sponsorship_commitments", { p_filter: { status: "active", include_test: isTest, limit: 100 } });
  };
  const [{ data: linkedData, error: linkedError }, { data: candidateData, error: candidateError }] = await Promise.all([
    supabase.rpc("list_sponsorship_commitments", { p_filter: { quotation_id: quotationId, include_test: isTest, limit: 100 } }),
    loadCandidates(),
  ]);
  if (linkedError) console.error("quotation sponsorship read failed", { code: linkedError.code ?? null });
  if (candidateError) console.error("sponsorship candidates read failed", { code: candidateError.code ?? null });
  const linked = readCommitmentList(linkedData).items;
  const linkedIds = new Set(linked.map((item) => item.id));
  // A test commitment never links to a live quotation (commitment_test_mismatch); filtering here only spares a refusal.
  const candidates = readCommitmentList(candidateData).items
    .filter((item) => !linkedIds.has(item.id) && item.is_test === isTest)
    .map((item) => ({ id: item.id, label: `${commitmentKindLabel(item.commitment_type, item.po_kind)} ${item.reference_no} — ${item.sponsor_name}` }));

  return (
    <Card title="Sponsorship references">
      <div className="ta-card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {linkedError ? (
          <ReadErrorState title="Sponsorship references unavailable" message="Linked references could not be loaded. Retry the page." />
        ) : linked.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "var(--ta-muted)" }}>No LO, PO or HRD Corp grant is linked to this quotation.</p>
        ) : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
            {linked.map((item) => (
              <li key={item.id} style={{ border: "1px solid var(--ta-line)", borderRadius: 9, padding: "9px 12px", fontSize: 13 }}>
                <div><Link href={`/admin/sponsorships/${item.id}`}><strong>{commitmentKindLabel(item.commitment_type, item.po_kind)} {item.reference_no}</strong></Link></div>
                <div>{item.sponsor_name}</div>
                <div style={{ color: "var(--ta-muted)" }}>Expected share {formatRm(item.link_expected_amount)}{item.status !== "active" ? ` · ${item.status}` : ""}</div>
                {canEdit && linkable && (
                  <details style={{ marginTop: 6 }}>
                    <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Unlink</summary>
                    <SponsorshipReasonForm action={unlinkSponsorshipFromQuotation.bind(null, quotationId, item.id)} label="Reason (optional)" buttonLabel="Unlink reference" required={false} />
                  </details>
                )}
                {canEdit && voidedForRevision && (
                  <details style={{ marginTop: 6 }}>
                    <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Release for the revised quotation</summary>
                    <SponsorshipReasonForm
                      action={unlinkSponsorshipFromQuotation.bind(null, quotationId, item.id)}
                      label="Reason"
                      buttonLabel="Release reference"
                      required
                      hint="Releases the reference from this voided quotation so the revision can be issued without it. The voided invoice keeps what it printed."
                    />
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        {!invoiceStateKnown && <p style={{ margin: 0, fontSize: 13, color: "var(--ta-muted)" }}>Invoice state could not be loaded, so linking is paused. Refresh the page.</p>}
        {invoiceStateKnown && invoiceStatus !== null && invoiceStatus !== "draft" && LINKABLE_STATUSES.has(quotationStatus) && (
          <p style={{ margin: 0, fontSize: 13, color: "var(--ta-muted)" }}>The invoice has been issued, so these references are frozen on it. Use Void &amp; revise if a reference must change.</p>
        )}
        {canEdit && linkable && (candidateError ? (
          <ReadErrorState title="References unavailable" message="Active sponsorship references could not be loaded. Retry the page." />
        ) : (
          <SponsorshipLinkForm
            action={linkSponsorshipToQuotation.bind(null, quotationId)}
            candidates={candidates}
            linkedExpectedAmounts={linked.map((item) => Number(item.link_expected_amount ?? 0))}
            quotationTotal={quotationTotal}
          />
        ))}
      </div>
    </Card>
  );
}
