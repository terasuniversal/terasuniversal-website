import Link from "next/link";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";
import { requireRole, requireModuleAccess, hasModuleCapability } from "../../../../lib/auth/session";
import { PageHead, Card, Badge, EmptyState, Pagination, ListToolbar, ReadErrorState } from "../../../../components/admin/ui";
import { formatMalaysiaShortDate } from "../../../../lib/date-time";
import type { SponsorshipCommitmentStatus, SponsorshipCommitmentType } from "../../../../lib/supabase/database.types";
import {
  COMMITMENT_STATUS_LABELS,
  COMMITMENT_TYPE_LABELS,
  SPONSOR_KIND_LABELS,
  commitmentKindLabel,
  formatRm,
  isCommitmentExpired,
  readCommitmentList,
  readCommitmentUsage,
} from "../../../../lib/sales/sponsorships";

export const metadata = { title: "Sponsorships — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const STATUSES = Object.keys(COMMITMENT_STATUS_LABELS) as SponsorshipCommitmentStatus[];
const TYPES = Object.keys(COMMITMENT_TYPE_LABELS) as SponsorshipCommitmentType[];

/**
 * SF-UX02 D1: sponsorship commitments (LO / PO / HRD Corp grant). The list and the usage figures come from two
 * read-only definer RPCs (list_sponsorship_commitments, get_sponsorship_commitment_usage); nothing is summed here.
 */
export default async function SponsorshipsPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string; status?: string; type?: string }> }) {
  const profile = await requireRole("editor");
  await requireModuleAccess("sponsorships");
  const canCreate = await hasModuleCapability("sponsorships", "edit", profile);
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status as SponsorshipCommitmentStatus) ? (sp.status as SponsorshipCommitmentStatus) : "";
  const type = TYPES.includes(sp.type as SponsorshipCommitmentType) ? (sp.type as SponsorshipCommitmentType) : "";
  // The RPC strips PostgREST/LIKE structural characters itself; the length cap matches its own.
  const search = (sp.q ?? "").trim().slice(0, 100);
  const requestedPage = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const supabase = await createSupabaseServerClient();

  const { data: listData, error: listError } = await supabase.rpc("list_sponsorship_commitments", {
    p_filter: { search, status, commitment_type: type, limit: PAGE_SIZE, offset: (requestedPage - 1) * PAGE_SIZE },
  });
  if (listError) console.error("sponsorship list read failed", { code: listError.code ?? null });
  const { total, items } = readCommitmentList(listData);
  const ids = items.map((item) => item.id);
  const { data: usageData, error: usageError } = ids.length > 0
    ? await supabase.rpc("get_sponsorship_commitment_usage", { p_commitment_ids: ids })
    : { data: [], error: null };
  if (usageError) console.error("sponsorship usage read failed", { code: usageError.code ?? null });
  const usage = readCommitmentUsage(usageData);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const query: Record<string, string> = {};
  if (search) query.q = search;
  if (status) query.status = status;
  if (type) query.type = type;

  return (
    <>
      <PageHead
        title="Sponsorships"
        subtitle="LO, PO and HRD Corp grant references. A commitment is not a payment: it is never counted as collected or outstanding."
        action={canCreate ? <Link href="/admin/sponsorships/new" className="ta-btn ta-btn-primary">New reference</Link> : undefined}
      />
      <ListToolbar method="get" action="/admin/sponsorships">
        <input name="q" defaultValue={search} placeholder="Search sponsor or reference…" aria-label="Search sponsor or reference" maxLength={100} />
        <select name="status" defaultValue={status} aria-label="Status">
          <option value="">All statuses</option>
          {STATUSES.map((value) => <option key={value} value={value}>{COMMITMENT_STATUS_LABELS[value]}</option>)}
        </select>
        <select name="type" defaultValue={type} aria-label="Type">
          <option value="">All types</option>
          {TYPES.map((value) => <option key={value} value={value}>{COMMITMENT_TYPE_LABELS[value]}</option>)}
        </select>
        <button type="submit" className="ta-btn ta-btn-outline">Filter</button>
      </ListToolbar>

      {listError ? (
        <ReadErrorState message="Sponsorship references could not be loaded. Retry the page; the list is not being treated as empty." />
      ) : items.length === 0 ? (
        <Card><EmptyState message={search || status || type ? "No sponsorship reference matches these filters." : "No sponsorship reference recorded yet."} kind={search || status || type ? "no-results" : "empty"} /></Card>
      ) : (
        <Card>
          {usageError && <div className="ta-alert ta-alert-warning" role="status">Usage figures could not be loaded; the references below are complete.</div>}
          <div className="ta-table-wrap">
            <table className="ta-table">
              <thead><tr><th>Reference</th><th>Sponsor</th><th>Valid until</th><th>Amount limit</th><th>Expected on quotations</th><th>Payments</th><th>Status</th></tr></thead>
              <tbody>
                {items.map((item) => {
                  const row = usage.get(item.id);
                  const expired = item.status === "active" && isCommitmentExpired(item.valid_until);
                  return (
                    <tr key={item.id}>
                      <td data-label="Reference"><Link href={`/admin/sponsorships/${item.id}`}><strong>{commitmentKindLabel(item.commitment_type, item.po_kind)} {item.reference_no}</strong></Link>{item.is_test && <div style={{ fontSize: 11, color: "var(--ta-muted)" }}>Test record</div>}</td>
                      <td data-label="Sponsor">{item.sponsor_name}<div style={{ fontSize: 12, color: "var(--ta-muted)" }}>{SPONSOR_KIND_LABELS[item.sponsor_kind]}</div></td>
                      <td data-label="Valid until">{item.valid_until ? formatMalaysiaShortDate(item.valid_until) : "—"}</td>
                      <td data-label="Amount limit">{formatRm(item.amount_limit)}</td>
                      <td data-label="Expected on quotations">{row ? <>{formatRm(row.expected_total)}<div style={{ fontSize: 12, color: "var(--ta-muted)" }}>{row.linked_quotations} quotation(s)</div></> : "—"}</td>
                      <td data-label="Payments"><span style={{ color: "var(--ta-muted)" }}>No payer data yet</span></td>
                      <td data-label="Status"><Badge status={item.status} label={COMMITMENT_STATUS_LABELS[item.status]} />{expired && <div style={{ fontSize: 12, color: "var(--ta-danger)" }}>Past valid-until date</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="ta-card-pad"><Pagination page={Math.min(requestedPage, pageCount)} pageCount={pageCount} basePath="/admin/sponsorships" query={query} /></div>
        </Card>
      )}
    </>
  );
}
