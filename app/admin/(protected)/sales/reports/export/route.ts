import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { recordCrmAudit } from "../../../../../../lib/audit/crm";
import { AUDIT_UNAVAILABLE_EXPORT } from "../../../../../../lib/audit/training-audit-core";
import { getCurrentProfile, hasModuleAccess } from "../../../../../../lib/auth/session";
import { isEditor } from "../../../../../../lib/auth/rbac";
import { resolveReportDateRange, REPORT_RANGE_KEYS, type ReportRangeKey } from "../../../../../../lib/sales/reports";
import { malaysiaTodayIso } from "../../../../../../lib/date-time";

/**
 * Exports the Monthly Trend summary for the selected date range as CSV.
 * Read access = editor+, matching the report page's own RLS floor.
 * Only aggregate counts/values — no internal notes, no participant PII, no
 * activity text (Task 13's explicit exclusions).
 *
 * Historical event totals include archived real records, matching the page.
 * The current qualification estimate excludes archived lead/opportunity
 * state, also matching the page.
 */
interface MonthlyTrendRow {
  month: string;
  leads: number;
  qualified: number;
  opportunities: number;
  quotations_sent: number;
  won: number;
  lost: number;
  accepted_value: number | string;
}

export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.is_active || !isEditor(profile.role)) return new NextResponse("Forbidden", { status: 403 });
  if (!(await hasModuleAccess("sales_reports"))) return new NextResponse("Forbidden", { status: 403 });

  const p = request.nextUrl.searchParams;
  const rangeKey: ReportRangeKey = (REPORT_RANGE_KEYS as readonly string[]).includes(p.get("range") ?? "") ? (p.get("range") as ReportRangeKey) : "this_month";
  const range = resolveReportDateRange(rangeKey, { from: p.get("from") ?? undefined, to: p.get("to") ?? undefined });

  // SF-UX02 Q0: the same get_sales_report_metrics RPC as the report page, so the two cannot diverge and the export
  // needs no row access to leads, opportunities or quotations. Test/demo chains (is_test=true) are excluded there.
  const supabase = await createSupabaseServerClient();
  const { data: metricsRaw, error: metricsError } = await supabase.rpc("get_sales_report_metrics", { p_start: range.startUtc, p_end: range.endUtc });
  if (metricsError || !metricsRaw) return new NextResponse("Sales report export unavailable", { status: 500 });
  const trend = ((metricsRaw as { monthly_trend?: MonthlyTrendRow[] | null }).monthly_trend ?? []) as MonthlyTrendRow[];
  const rows = trend.map((m) => ({
    month: m.month,
    leads: m.leads,
    qualified: m.qualified,
    opportunities: m.opportunities,
    quotationsSent: m.quotations_sent,
    won: m.won,
    lost: m.lost,
    acceptedQuotationValue: Number(m.accepted_value),
  }));

  // SF-17: the session log_event call could never succeed (authenticated has no EXECUTE), so this fail-closed export
  // always returned 500. Audited through the server-only entry point before the CSV is sent; no audit, no export.
  const audit = await recordCrmAudit({ action: "export", entityType: "sales_reports", summary: `Exported Sales Reports monthly summary (${range.startDateLabel} to ${range.endDateLabel})`, metadata: { rows: rows.length, format: "csv", range: rangeKey } });
  if (!audit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });

  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["Month (Malaysia time)", "Leads Created", "Qualified Now (Estimate, Lead Creation Month)", "Opportunities Created", "Quotations Sent", "Won Events", "Lost Events", "Accepted Quotation Value"];
  const csv = [
    header.map(esc).join(","),
    ...rows.map((r) => [r.month, r.leads, r.qualified, r.opportunities, r.quotationsSent, r.won, r.lost, r.acceptedQuotationValue.toFixed(2)].map(esc).join(",")),
  ].join("\n");

  const stamp = malaysiaTodayIso(); // SF-FT02 W3 B4: the file is named for the Malaysia day it was exported
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-reports-${stamp}.csv"`,
    },
  });
}
