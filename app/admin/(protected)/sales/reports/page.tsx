import Link from "next/link";
import { createSupabaseServerClient } from "../../../../../lib/supabase/server";
import { requireRole, requireModuleAccess } from "../../../../../lib/auth/session";
import { PageHead, Card, StatCard, EmptyState } from "../../../../../components/admin/ui";
import {
  SOURCE_LABELS,
  LOST_REASON_LABELS,
  LOST_REASONS,
  OPPORTUNITY_STAGE_ORDER,
  OPPORTUNITY_STAGE_LABELS,
  type SalesLeadSourceKind,
  type SalesOpportunityStage,
  type SalesCrmLostReason,
} from "../../../../../lib/sales/crm";
import {
  resolveReportDateRange,
  conversionRate,
  monthKeyLabel,
  REPORT_RANGE_KEYS,
  REPORT_RANGE_LABELS,
  type ReportRangeKey,
} from "../../../../../lib/sales/reports";

export const metadata = { title: "Sales Reports — TERAS UNIVERSAL Admin" };
export const dynamic = "force-dynamic";

/**
 * Sales CRM Phase 4C — real Sales Reports & Analytics, replacing the
 * SalesPlaceholder demo stub. SF-UX02 Q0: every number below now comes from
 * the get_sales_report_metrics RPC (M-Q0a), which runs the same aggregation
 * in the database so this page needs no direct row reads; the map below still
 * describes that aggregation. Originally every number was computed from live
 * sales_lead_metadata / sales_opportunities / sales_quotations /
 * sales_tasks rows fetched in a small, fixed set of batched queries (no
 * N+1, no per-row queries) and aggregated in memory — data volumes on this
 * CRM are small enough that this is simpler and safer than adding a new
 * view/RPC (Task 14: only add one if justified; it isn't here).
 *
 * DATA SOURCE / TIMESTAMP MAP (Task 19 — documented explicitly, never
 * silently chosen):
 *   Lead              <- sales_lead_metadata, filtered by created_at
 *   Qualified         <- sales_lead_metadata, filtered by created_at, then
 *                        evaluated as current state: active lead status in
 *                        (qualified, proposal_sent, negotiation, won, lost)
 *                        or at least one non-archived Opportunity. Archived
 *                        leads and leads with only archived Opportunities do
 *                        not count. No qualified_at timestamp exists, so
 *                        this is not a reconstructed historical funnel.
 *   Opportunity       <- sales_opportunities, filtered by created_at
 *   Quotation Sent     <- sales_quotations, filtered by sent_at (not
 *                        created_at — a drafted-but-never-sent quotation
 *                        must never count here), distinct opportunity_id
 *                        (a revised-and-resent quotation thread counts its
 *                        opportunity once)
 *   Won               <- sales_opportunities where stage = 'won', filtered
 *                        by won_at
 *   Lost              <- sales_opportunities where stage = 'lost',
 *                        filtered by lost_at
 *   Accepted Quotation Value <- sales_quotations where status = 'accepted',
 *                        filtered by accepted_at, SUM(total). Never
 *                        opportunities.estimated_value, never a draft or
 *                        proposal figure. An opportunity can have at most
 *                        one accepted quotation in practice (accept_quotation()'s
 *                        own guard blocks accepting a second quotation once
 *                        the opportunity is already won/lost — verified
 *                        live, 0 opportunities with >1 accepted quotation
 *                        at audit time), so summing accepted quotations
 *                        directly is not a double-counting risk. It is not
 *                        a revenue metric.
 *   Opportunity Stage  <- sales_opportunities, filtered by created_at;
 *                        'archived' is excluded (an administratively
 *                        hidden/dead record, not a live pipeline stage).
 *   Owner Summary      <- archived Leads are excluded from lead-level
 *                        workload/follow-ups; archived Opportunities and
 *                        their tasks are excluded from opportunity workload.
 *                        An archived Opportunity does not hide a still-active
 *                        Lead-level follow-up. Won events / accepted
 *                        quotation value keep archived REAL records.
 *
 * Archive rule: archived != test/demo. is_test=true chains are excluded
 * from every metric. An archived REAL chain keeps its legitimate historical
 * Won/lost/accepted quotation-value standing in event metrics, top
 * programmes, monthly trend and CSV. Current qualification excludes archived
 * Leads and archived-only Opportunity chains; lead-level follow-ups exclude
 * archived Leads only. This intentionally differs from the historical
 * ed9daf1 commit ("exclude archived sales chains from reports"), which
 * removed archived real Won and accepted quotation history — a business-rule
 * conflict with the official TERAS rule that archiving must not erase a real
 * record from historical Sales reporting.
 *
 * Deduplication (Task 2): sales_lead_metadata has a real
 * unique(lead_source, source_id) constraint (one row per source lead) and
 * sales_opportunities has unique(lead_metadata_id) (at most one
 * opportunity per lead) — every count below is a plain COUNT/GROUP BY over
 * already-deduplicated rows, not a join that could multiply them.
 *
 * Soft-deletes: sales_lead_metadata/sales_opportunities/sales_quotations
 * have no deleted_at column (none exists live) — nothing to filter.
 * sales_tasks does; every task query below filters deleted_at is null.
 */

const LEAD_SOURCES: SalesLeadSourceKind[] = ["enquiry", "proposal_request", "marketing_contact", "internal"];
const REPORTABLE_STAGES: SalesOpportunityStage[] = OPPORTUNITY_STAGE_ORDER.filter((s) => s !== "archived");

function Bar({ label, value, max, suffix }: { label: string; value: number; max: number; suffix?: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="ta-report-bar-row">
      <span>{label}</span>
      <span className="ta-report-bar-track">
        <span className="ta-report-bar-fill" style={{ width: `${pct}%` }} />
      </span>
      <span style={{ textAlign: "right" }}>
        {value}
        {suffix ?? ""}
      </span>
    </div>
  );
}

interface SalesReportMetrics {
  funnel: { lead_count: number; qualified_count: number; opportunity_count: number; quotation_sent_opp_count: number; won_count: number; lost_count: number };
  lead_sources: { source: SalesLeadSourceKind; total: number; qualified: number; opportunities: number; won: number }[];
  stage_counts: Record<string, number>;
  quotations: { sent_count: number; accepted_among_sent: number; rejected_among_sent: number; accepted_count: number; accepted_value: number | string; created_status_counts: Record<string, number> };
  lost_reason_counts: Record<string, number>;
  top_programmes: { programme: string; count: number; value: number | string; participants: number }[];
  monthly_trend: { month: string; leads: number; qualified: number; opportunities: number; quotations_sent: number; won: number; lost: number; accepted_value: number | string }[];
  owner_rows: { owner_key: string; name: string; leads: number; opportunities: number; follow_ups: number; tasks_due: number; won: number; accepted_value: number | string }[];
}

function money(n: number) {
  return `RM ${n.toLocaleString("en-MY", { minimumFractionDigits: 2 })}`;
}

function ReportUnavailable() {
  return <div className="ta-sales-reports"><PageHead title="Sales Reports" subtitle="Report data is unavailable." /><div className="ta-alert ta-alert-error" role="alert">Sales reports could not be loaded. Please try again.</div></div>;
}

export default async function SalesReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  await requireRole("editor");
  await requireModuleAccess("sales_reports");
  const sp = await searchParams;
  const rangeKey: ReportRangeKey = (REPORT_RANGE_KEYS as readonly string[]).includes(sp.range ?? "") ? (sp.range as ReportRangeKey) : "this_month";
  const range = resolveReportDateRange(rangeKey, { from: sp.from, to: sp.to });

  const supabase = await createSupabaseServerClient();

  // SF-UX02 Q0: every metric comes from get_sales_report_metrics (M-Q0a), the same source as the CSV export, so a
  // Sales Reports user needs no row access to leads, opportunities or quotations. The RPC mirrors the former in-page
  // aggregation exactly (parity-checked on the local fixture) and returns counts, sums, month keys, programme text and
  // staff display names only. Ratios and labels stay here.
  const { data: metricsRaw, error: metricsError } = await supabase.rpc("get_sales_report_metrics", { p_start: range.startUtc, p_end: range.endUtc });
  if (metricsError || !metricsRaw) return <ReportUnavailable />;
  const metrics = metricsRaw as unknown as SalesReportMetrics;

  // ==================================================================
  // Task 2/3 — Period activity and directional ratios
  // ==================================================================
  const leadCount = metrics.funnel.lead_count;
  const qualifiedCount = metrics.funnel.qualified_count;
  const opportunityCount = metrics.funnel.opportunity_count;
  const quotationSentOppCount = metrics.funnel.quotation_sent_opp_count;
  const wonCount = metrics.funnel.won_count;
  const lostCount = metrics.funnel.lost_count;

  const funnel = [
    { label: "Leads Created", value: leadCount },
    { label: "Opportunities Created", value: opportunityCount },
    { label: "Quotations Sent", value: quotationSentOppCount },
    { label: "Won Events", value: wonCount },
  ];
  const funnelMax = Math.max(1, leadCount);

  const conversions = [
    { label: "Lead cohort qualified now (estimate)", value: conversionRate(qualifiedCount, leadCount) },
    { label: "Period Opportunities / Qualified-Now Estimate", value: conversionRate(opportunityCount, qualifiedCount) },
    { label: "Period Quotations Sent / Opportunities Created", value: conversionRate(quotationSentOppCount, opportunityCount) },
    { label: "Period Won Events / Quotations Sent", value: conversionRate(wonCount, quotationSentOppCount) },
    { label: "Period Won Events / Leads Created", value: conversionRate(wonCount, leadCount) },
  ];

  // ==================================================================
  // Task 4 — Lead source
  // ==================================================================
  const sourceRowsBySource = new Map(metrics.lead_sources.map((r) => [r.source, r]));
  const leadSourceRows = LEAD_SOURCES.map((source) => {
    const r = sourceRowsBySource.get(source);
    return { source, label: SOURCE_LABELS[source], total: r?.total ?? 0, qualified: r?.qualified ?? 0, opportunities: r?.opportunities ?? 0, won: r?.won ?? 0 };
  });

  // ==================================================================
  // Task 5 — Opportunity stage distribution
  // ==================================================================
  const stageRows = REPORTABLE_STAGES.map((stage) => ({
    stage,
    label: OPPORTUNITY_STAGE_LABELS[stage],
    count: metrics.stage_counts[stage] ?? 0,
  }));
  const stageMax = Math.max(1, ...stageRows.map((r) => r.count));

  // ==================================================================
  // Task 6 — Quotation performance
  // ==================================================================
  const qp = metrics.quotations;
  const sentCount = qp.sent_count;
  const acceptedAmongSent = qp.accepted_among_sent;
  const rejectedAmongSent = qp.rejected_among_sent;
  // sales_quotations.status is NOT NULL, so the per-status counts add up to every quotation created in the range.
  const quotationsCreatedCount = Object.values(qp.created_status_counts).reduce((sum, n) => sum + n, 0);
  const acceptedValue = Number(qp.accepted_value);
  const avgAcceptedValue = qp.accepted_count > 0 ? acceptedValue / qp.accepted_count : null;
  const quotationStatusRows = ["draft", "sent", "accepted", "rejected", "expired", "superseded", "cancelled"].map((status) => ({
    status,
    count: qp.created_status_counts[status] ?? 0,
  }));

  // ==================================================================
  // Task 7 — Won / Lost
  // ==================================================================
  const winRate = conversionRate(wonCount, wonCount + lostCount);
  const lostReasonRows: { reason: SalesCrmLostReason; label: string; count: number }[] = LOST_REASONS.map((reason) => ({
    reason,
    label: LOST_REASON_LABELS[reason],
    count: metrics.lost_reason_counts[reason] ?? 0,
  })).filter((r) => r.count > 0);

  // ==================================================================
  // Task 9 — Top programmes (won opportunities only, exact programme text)
  // ==================================================================
  const topProgrammes = metrics.top_programmes.slice(0, 10).map((p) => ({ programme: p.programme, count: p.count, value: Number(p.value), participants: p.participants }));

  // ==================================================================
  // Task 10 — Monthly trend
  // ==================================================================
  const monthlyTrend = (metrics.monthly_trend ?? []).map((m) => ({
    month: m.month,
    label: monthKeyLabel(m.month),
    leads: m.leads,
    qualified: m.qualified,
    opportunities: m.opportunities,
    quotationsSent: m.quotations_sent,
    won: m.won,
    lost: m.lost,
    acceptedQuotationValue: Number(m.accepted_value),
  }));

  // ==================================================================
  // Task 11 — Owner summary (operational visibility, not a scoring/ranking). Rows with no activity are already
  // dropped by the RPC; staff rows come first in name order, then unassigned/unavailable/inactive owners.
  // ==================================================================
  const ownerRows = metrics.owner_rows.map((r) => ({
    ownerKey: r.owner_key,
    name: r.name,
    leads: r.leads,
    opportunities: r.opportunities,
    followUps: r.follow_ups,
    tasksDue: r.tasks_due,
    won: r.won,
    acceptedQuotationValue: Number(r.accepted_value),
  }));
  const rangeQs = (extra: Record<string, string> = {}) => new URLSearchParams({ range: rangeKey, ...(rangeKey === "custom" ? { from: sp.from ?? "", to: sp.to ?? "" } : {}), ...extra }).toString();

  return (
    <div className="ta-sales ta-sales-reports">
      <PageHead
        title="Sales Reports"
        subtitle={`${range.startDateLabel} to ${range.endDateLabel} (Malaysia time) — real records only.`}
        action={
          <a href={`/admin/sales/reports/export?${rangeQs()}`} className="ta-btn ta-btn-outline">
            ⬇ Export Monthly CSV
          </a>
        }
      />

      <div className="ta-sales-report-intro">
        <strong>Period events and current state</strong>
        <p>Leads and opportunities use creation dates; sent, won, lost and accepted quotations use their event dates. Qualification is a lower confidence current-state estimate for leads created in the selected period because no qualification timestamp exists.</p>
      </div>

      <form className="ta-toolbar" style={{ flexWrap: "wrap", marginBottom: 18 }}>
        {REPORT_RANGE_KEYS.map((k) => (
          <Link key={k} href={`/admin/sales/reports?${rangeQs({ range: k })}`} className={`ta-btn ta-btn-sm ${rangeKey === k ? "ta-btn-primary" : "ta-btn-outline"}`}>
            {REPORT_RANGE_LABELS[k]}
          </Link>
        ))}
        {rangeKey === "custom" && (
          <>
            <label className="ta-filter-date-group">
              From
              <input type="date" name="from" defaultValue={sp.from ?? ""} className="ta-filter-date" />
            </label>
            <label className="ta-filter-date-group">
              To
              <input type="date" name="to" defaultValue={sp.to ?? ""} className="ta-filter-date" />
            </label>
            <input type="hidden" name="range" value="custom" />
            <button type="submit" className="ta-btn ta-btn-outline ta-btn-sm">Apply</button>
          </>
        )}
        {rangeKey !== "custom" && (
          <Link href={`/admin/sales/reports?${rangeQs({ range: "custom" })}`} className="ta-btn ta-btn-outline ta-btn-sm">
            Custom Range…
          </Link>
        )}
      </form>

      <div className="ta-sales-report-kpis">
        <StatCard label="Leads Created" value={leadCount} icon="🧲" />
        <StatCard label="Opportunities Created" value={opportunityCount} icon="📊" />
        <StatCard label="Won Events" value={wonCount} icon="🏆" />
        <StatCard label="Accepted Quotation Value" value={money(acceptedValue)} icon="💰" />
      </div>

      <Card title="Period Activity">
        <div className="ta-card-pad">
          <p className="ta-sales-report-note">These rows use different event dates and may represent different cohorts. Qualification estimates appear in the detail below.</p>
          {funnel.map((f) => (
            <Bar key={f.label} label={f.label} value={f.value} max={funnelMax} />
          ))}
        </div>
      </Card>

      <div className="ta-grid cols-2" style={{ marginTop: 20, alignItems: "start", gap: 20 }}>
        <Card title="Directional Ratios">
          <div className="ta-card-pad">
            <p className="ta-sales-report-note">Different events can involve different cohorts. Qualification ratios are current-state estimates, not historical conversion rates.</p>
            <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 10px", margin: 0 }}>
              {conversions.map((c) => (
                <div key={c.label} style={{ display: "contents" }}>
                  <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>{c.label}</dt>
                  <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{c.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <Card title="Won / Lost">
          <div className="ta-card-pad">
            <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px 10px", margin: 0, marginBottom: lostReasonRows.length ? 14 : 0 }}>
              <div style={{ display: "contents" }}>
                <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>Won</dt>
                <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{wonCount}</dd>
              </div>
              <div style={{ display: "contents" }}>
                <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>Lost</dt>
                <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{lostCount}</dd>
              </div>
              <div style={{ display: "contents" }}>
                <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>Win Rate</dt>
                <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{winRate}</dd>
              </div>
            </dl>
            {lostReasonRows.length > 0 ? (
              lostReasonRows.map((r) => <Bar key={r.reason} label={r.label} value={r.count} max={Math.max(1, ...lostReasonRows.map((x) => x.count))} />)
            ) : (
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--ta-muted)" }}>No lost opportunities in this range.</p>
            )}
          </div>
        </Card>
      </div>

      <div className="ta-grid cols-2" style={{ marginTop: 20, alignItems: "start", gap: 20 }}>
        <Card title="Lead Source — Created in Period">
          <div className="ta-card-pad">
            <p className="ta-sales-report-note">Qualified now is a current-state estimate for this lead cohort.</p>
            {leadSourceRows.every((r) => r.total === 0) ? (
              <EmptyState icon="🧲" message="No leads in this range." />
            ) : (
              <div className="ta-table-wrap">
                <table className="ta-table">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>Total</th>
                      <th>Qualified Now (Estimate)</th>
                      <th>Opportunities</th>
                      <th>Won</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leadSourceRows.map((r) => (
                      <tr key={r.source}>
                        <td>{r.label}</td>
                        <td>{r.total}</td>
                        <td>{r.qualified}</td>
                        <td>{r.opportunities}</td>
                        <td>{r.won}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>

        <Card title="Current Stage — Opportunities Created in Period">
          <div className="ta-card-pad">
            {stageRows.every((r) => r.count === 0) ? (
              <EmptyState icon="📊" message="No opportunities in this range." />
            ) : (
              stageRows.map((r) => <Bar key={r.stage} label={r.label} value={r.count} max={stageMax} />)
            )}
            <p style={{ margin: "8px 0 0", fontSize: 11.5, color: "var(--ta-muted)" }}>Archived opportunities are excluded.</p>
          </div>
        </Card>
      </div>

      <Card title="Quotation Performance">
        <div className="ta-card-pad">
          <div className="ta-grid cols-4" style={{ marginBottom: 14 }}>
            <StatCard label="Created" value={quotationsCreatedCount} icon="📄" />
            <StatCard label="Sent" value={sentCount} icon="📨" />
            <StatCard label="Acceptance Rate" value={conversionRate(acceptedAmongSent, sentCount)} icon="✅" />
            <StatCard label="Rejection Rate" value={conversionRate(rejectedAmongSent, sentCount)} icon="🚫" />
          </div>
          <p style={{ fontSize: 12.5, color: "var(--ta-muted)", margin: "0 0 10px" }}>
            Acceptance/rejection rates are measured against quotations <strong>sent</strong> in this range (never against drafts).
          </p>
          <div className="ta-table-wrap">
            <table className="ta-table">
              <thead>
                <tr><th>Status</th><th>Count (created in range)</th></tr>
              </thead>
              <tbody>
                {quotationStatusRows.map((r) => (
                  <tr key={r.status}><td style={{ textTransform: "capitalize" }}>{r.status}</td><td>{r.count}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <div className="ta-grid cols-2" style={{ marginTop: 20, alignItems: "start", gap: 20 }}>
        <Card title="Accepted Quotation Value">
          <div className="ta-card-pad">
            <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "8px 10px", margin: 0 }}>
              <div style={{ display: "contents" }}>
                <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>Accepted Quotation Value</dt>
                <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{money(acceptedValue)}</dd>
              </div>
              <div style={{ display: "contents" }}>
                <dt style={{ color: "var(--ta-muted)", fontSize: 13 }}>Average Accepted Quotation Value</dt>
                <dd style={{ margin: 0, fontWeight: 700, fontSize: 13 }}>{avgAcceptedValue != null ? money(avgAcceptedValue) : "N/A"}</dd>
              </div>
            </dl>
            <p style={{ margin: "10px 0 0", fontSize: 11.5, color: "var(--ta-muted)" }}>
              Sourced only from accepted quotations accepted in this period — never draft/proposal figures or opportunity estimates; it is not revenue.
            </p>
          </div>
        </Card>

        <Card title="Top Programmes">
          <div className="ta-card-pad">
            {topProgrammes.length === 0 ? (
              <EmptyState icon="🏅" message="No won opportunities in this range." />
            ) : (
              <div className="ta-table-wrap">
                <table className="ta-table">
                  <thead>
                    <tr><th>Programme</th><th>Won</th><th>Accepted Quotation Value</th><th>Participants</th></tr>
                  </thead>
                  <tbody>
                    {topProgrammes.map((p) => (
                      <tr key={p.programme}>
                        <td>{p.programme}</td>
                        <td>{p.count}</td>
                        <td>{money(p.value)}</td>
                        <td>{p.participants || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card title="Monthly Events and Current Qualification Estimate">
        <div className="ta-card-pad">
          <p className="ta-sales-report-note">Qualified now is a current-state estimate grouped by lead creation month; it does not show when qualification happened.</p>
          {monthlyTrend.length === 0 ? (
            <EmptyState icon="📅" message="No months in this range." />
          ) : (
            <div className="ta-table-wrap">
              <table className="ta-table">
                <thead>
                  <tr>
                    <th>Month</th><th>Leads Created</th><th>Qualified Now (Estimate)</th><th>Opportunities Created</th><th>Quotations Sent</th><th>Won Events</th><th>Lost Events</th><th>Accepted Quotation Value</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyTrend.map((m) => (
                    <tr key={m.month}>
                      <td>{m.label}</td>
                      <td>{m.leads}</td>
                      <td>{m.qualified}</td>
                      <td>{m.opportunities}</td>
                      <td>{m.quotationsSent}</td>
                      <td>{m.won}</td>
                      <td>{m.lost}</td>
                      <td>{money(m.acceptedQuotationValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <Card title="Owner Summary">
        <div className="ta-card-pad">
          <p style={{ margin: "0 0 10px", fontSize: 11.5, color: "var(--ta-muted)" }}>
            Operational visibility only; this is not a staff ranking. Leads, opportunities and follow-ups are current-state workload for records created in the period. Tasks are due in the period; won and accepted quotation values are period events.
          </p>
          {ownerRows.length === 0 ? (
            <EmptyState icon="👤" message="No assigned activity in this range." />
          ) : (
            <div className="ta-table-wrap">
              <table className="ta-table">
                <thead>
                  <tr><th>Owner</th><th>Leads (Current)</th><th>Opportunities (Current)</th><th>Follow-ups (Current)</th><th>Tasks Due (Period)</th><th>Won (Period)</th><th>Accepted Quotation Value (Period)</th></tr>
                </thead>
                <tbody>
                  {ownerRows.map((r) => (
                    <tr key={r.ownerKey}>
                      <td>{r.name}</td>
                      <td>{r.leads}</td>
                      <td>{r.opportunities}</td>
                      <td>{r.followUps}</td>
                      <td>{r.tasksDue}</td>
                      <td>{r.won}</td>
                      <td>{money(r.acceptedQuotationValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
