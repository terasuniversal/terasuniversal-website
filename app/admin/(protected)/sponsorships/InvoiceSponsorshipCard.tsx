import Link from "next/link";
import type { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { Card, ReadErrorState } from "../../../../components/admin/ui";
import { formatMalaysiaShortDate, formatMalaysiaShortDateTime } from "../../../../lib/date-time";
import type { InvoiceOperationalExemption } from "../../../../lib/supabase/database.types";
import {
  SPONSOR_KIND_LABELS,
  commitmentKindLabel,
  formatRm,
  parseSponsorshipSnapshot,
  readCommitmentList,
} from "../../../../lib/sales/sponsorships";
import { grantOperationalExemption, revokeOperationalExemption } from "./actions";
import { OperationalExemptionForm, SponsorshipReasonForm } from "./SponsorshipForms";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

const EXEMPTION_COLUMNS = "id, invoice_id, exemption_kind, reason, reference_no, commitment_id, granted_by, granted_at, revoked_by, revoked_at, revoke_reason";

/**
 * SF-UX02 D1 on the invoice page. Issued invoices show invoices.sponsorship_snapshot (frozen at issue, never re-read
 * from the live commitments); a draft shows the quotation's current links to Sponsorships viewers. The M-D1d
 * attend-before-payment exemption is shown to every invoice viewer (RLS: Sponsorships or Invoices view); grant and
 * revoke need the Admin role with Sponsorships edit, which the RPCs re-check. Nothing here changes an amount.
 */
export async function InvoiceSponsorshipCard({
  supabase,
  invoiceId,
  invoiceStatus,
  quotationId,
  snapshotRaw,
  canViewSponsorships,
  canManageExemption,
}: {
  supabase: ServerClient;
  invoiceId: string;
  invoiceStatus: string;
  quotationId: string;
  snapshotRaw: unknown;
  canViewSponsorships: boolean;
  canManageExemption: boolean;
}) {
  const isDraft = invoiceStatus === "draft";
  const eligibleForExemption = invoiceStatus === "issued" || invoiceStatus === "partially_paid";
  // Live links: the draft preview, and the optional commitment for a new exemption.
  const needLinks = canViewSponsorships && (isDraft || (canManageExemption && eligibleForExemption));
  const [{ data: linkData, error: linkError }, { data: exemptionRow, error: exemptionError }] = await Promise.all([
    needLinks
      ? supabase.rpc("list_sponsorship_commitments", { p_filter: { quotation_id: quotationId, include_test: true, limit: 100 } })
      : Promise.resolve({ data: null, error: null }),
    supabase.from("invoice_operational_exemptions").select(EXEMPTION_COLUMNS).eq("invoice_id", invoiceId).is("revoked_at", null).maybeSingle(),
  ]);
  if (linkError) console.error("invoice sponsorship links read failed", { code: linkError.code ?? null });
  if (exemptionError) console.error("invoice exemption read failed", { code: exemptionError.code ?? null });
  const links = readCommitmentList(linkData).items;
  const exemption = (exemptionRow ?? null) as InvoiceOperationalExemption | null;
  const snapshot = parseSponsorshipSnapshot(snapshotRaw);
  const exemptionCandidates = links
    .filter((item) => item.status !== "cancelled")
    .map((item) => ({ id: item.id, label: `${commitmentKindLabel(item.commitment_type, item.po_kind)} ${item.reference_no} — ${item.sponsor_name}` }));

  // Nothing to show: a draft for someone without Sponsorships view, with no exemption possible on a draft.
  if (isDraft && !canViewSponsorships) return null;

  return (
    <Card title="Sponsorship references">
      <div className="ta-card-pad" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 13 }}>
        {isDraft ? (
          linkError ? (
            <ReadErrorState title="Sponsorship references unavailable" message="Linked references could not be loaded. Retry the page." />
          ) : links.length === 0 ? (
            <p style={{ margin: 0, color: "var(--ta-muted)" }}>No sponsorship reference is linked to this invoice&apos;s quotation.</p>
          ) : (
            <>
              <p style={{ margin: 0, color: "var(--ta-muted)" }}>Linked on the quotation now. These are frozen onto the invoice when it is issued.</p>
              <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
                {links.map((item) => (
                  <li key={item.id}>
                    <Link href={`/admin/sponsorships/${item.id}`}>{commitmentKindLabel(item.commitment_type, item.po_kind)} {item.reference_no}</Link> — {item.sponsor_name}
                    {item.status === "cancelled" && <span style={{ color: "var(--ta-muted)" }}> (cancelled: not printed)</span>}
                  </li>
                ))}
              </ul>
            </>
          )
        ) : snapshot.version === 1 ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {snapshot.commitments.map((commitment, index) => (
              <li key={`${commitment.type}-${commitment.referenceNo}-${index}`} style={{ border: "1px solid var(--ta-line)", borderRadius: 9, padding: "8px 12px" }}>
                <strong>{commitmentKindLabel(commitment.type, commitment.poKind)} {commitment.referenceNo}</strong>
                <div>{commitment.sponsorName} · {SPONSOR_KIND_LABELS[commitment.sponsorKind]}{commitment.sponsorRegistrationNo ? ` · Reg. No. ${commitment.sponsorRegistrationNo}` : ""}</div>
                <div style={{ color: "var(--ta-muted)" }}>
                  {commitment.issuedDate ? `Issued ${formatMalaysiaShortDate(commitment.issuedDate)} · ` : ""}
                  {commitment.validUntil ? `Valid until ${formatMalaysiaShortDate(commitment.validUntil)} · ` : ""}
                  Expected share {formatRm(commitment.expectedAmount)} (not printed)
                </div>
              </li>
            ))}
          </ul>
        ) : snapshot.version === 0 ? (
          <p style={{ margin: 0, color: "var(--ta-muted)" }}>No sponsorship reference was linked when this invoice was issued.</p>
        ) : snapshot.version === "none" ? (
          <p style={{ margin: 0, color: "var(--ta-muted)" }}>No sponsorship record on this invoice (issued before sponsorship tracking, or never issued).</p>
        ) : (
          <div className="ta-alert ta-alert-warning" role="status">Sponsorship details on this invoice could not be read and are not printed. Check with Finance.</div>
        )}

        <div style={{ borderTop: "1px solid var(--ta-line)", paddingTop: 10 }}>
          <div style={{ fontWeight: 700, color: "var(--ta-navy)", marginBottom: 6 }}>Attend before payment</div>
          {exemptionError ? (
            <ReadErrorState title="Exemption status unavailable" message="Whether this invoice has an exemption could not be checked. Do not assume it has none; retry the page." />
          ) : exemption ? (
            <>
              <div className="ta-alert ta-alert-info" role="status">
                Exemption active since {formatMalaysiaShortDateTime(exemption.granted_at)} · Ref. {exemption.reference_no}
                <div>{exemption.reason}</div>
                <div style={{ fontSize: 12 }}>The invoice amounts and status are unchanged; the balance is still due.</div>
              </div>
              {canManageExemption && (
                <details style={{ marginTop: 6 }}>
                  <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Revoke exemption</summary>
                  <SponsorshipReasonForm action={revokeOperationalExemption.bind(null, invoiceId, exemption.id)} label="Reason" buttonLabel="Revoke exemption" required danger />
                </details>
              )}
            </>
          ) : (
            <>
              <p style={{ margin: 0, color: "var(--ta-muted)" }}>No exemption. Participants follow the normal payment rule.</p>
              {canManageExemption && eligibleForExemption && (
                <details style={{ marginTop: 6 }}>
                  <summary style={{ cursor: "pointer", fontSize: 12.5 }}>Grant exemption (Admin)</summary>
                  <OperationalExemptionForm action={grantOperationalExemption.bind(null, invoiceId)} candidates={exemptionCandidates} />
                </details>
              )}
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
