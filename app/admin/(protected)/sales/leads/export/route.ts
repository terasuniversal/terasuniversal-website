import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../../../../lib/supabase/server";
import { recordCrmAudit } from "../../../../../../lib/audit/crm";
import { AUDIT_UNAVAILABLE_EXPORT } from "../../../../../../lib/audit/training-audit-core";
import { getCurrentProfile, hasModuleAccess } from "../../../../../../lib/auth/session";
import { isEditor } from "../../../../../../lib/auth/rbac";
import { SOURCE_LABELS, sanitizeSearchTerm, type SalesLeadInboxRow } from "../../../../../../lib/sales/crm";
import { formatMalaysiaDateTime, malaysiaTodayIso } from "../../../../../../lib/date-time";
import { csvCell } from "../../../../../../lib/csv";
import { mytDateFilterBounds } from "../../../../../../lib/sales/reports";

/**
 * Exports the current filtered Lead Inbox as CSV. Read access = editor and
 * above, matching sales_lead_metadata's own RLS floor. Internal notes are
 * never included — this exports only the same columns already visible in
 * the inbox table, per the task's explicit "do not export internal notes
 * by default."
 */
const COLUMNS: [string, (r: SalesLeadInboxRow, staffNames: Map<string, string>) => string][] = [
  ["Source", (r) => SOURCE_LABELS[r.lead_source]],
  ["Contact", (r) => r.contact_name ?? ""],
  ["Company", (r) => r.company ?? ""],
  ["Email", (r) => r.email ?? ""],
  ["Phone", (r) => r.phone ?? ""],
  ["Status", (r) => r.status.replace(/_/g, " ")],
  ["Assigned To", (r, names) => (r.assigned_to ? names.get(r.assigned_to) ?? "" : "Unassigned")],
  ["Follow-up", (r) => (r.follow_up_at ? formatMalaysiaDateTime(r.follow_up_at) : "")],
  ["Created At", (r) => formatMalaysiaDateTime(r.created_at)],
];

export async function GET(request: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile || !profile.is_active || !isEditor(profile.role)) return new NextResponse("Forbidden", { status: 403 });
  if (!(await hasModuleAccess("sales_leads"))) return new NextResponse("Forbidden", { status: 403 });

  const p = request.nextUrl.searchParams;
  const supabase = await createSupabaseServerClient();

  const { data: staffRows } = await supabase.from("profiles").select("id, full_name");
  const staffNames = new Map(((staffRows ?? []) as { id: string; full_name: string }[]).map((s) => [s.id, s.full_name]));

  let query = supabase.from("v_sales_lead_inbox").select("*").eq("is_test", false).order("created_at", { ascending: false }).limit(5000);
  if (p.get("q")) {
    const term = sanitizeSearchTerm(p.get("q")!);
    if (term) query = query.or(`contact_name.ilike.%${term}%,company.ilike.%${term}%,email.ilike.%${term}%,subject.ilike.%${term}%`);
  }
  if (p.get("status") === "archived") query = query.eq("status", "archived");
  else if (p.get("status")) query = query.eq("status", p.get("status")!);
  else query = query.neq("status", "archived");
  if (p.get("source")) query = query.eq("lead_source", p.get("source")!);
  if (p.get("assigned")) query = p.get("assigned") === "unassigned" ? query.is("assigned_to", null) : query.eq("assigned_to", p.get("assigned")!);
  const createdBounds = mytDateFilterBounds(p.get("from"), p.get("to"));
  if (createdBounds.gte) query = query.gte("created_at", createdBounds.gte);
  if (createdBounds.lt) query = query.lt("created_at", createdBounds.lt);

  const { data, error } = await query;
  if (error) return new NextResponse(error.message, { status: 500 });
  const rows = (data ?? []) as SalesLeadInboxRow[];

  // SF-16: audited before any data leaves the server; no audit record, no export. Filter values are not logged.
  const audit = await recordCrmAudit({ action: "export", entityType: "sales_leads", summary: `Exported ${rows.length} sales leads (CSV)`, metadata: { rows: rows.length, format: "csv" } });
  if (!audit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });

  const csv = [
    COLUMNS.map(([label]) => label).join(","),
    ...rows.map((r) => COLUMNS.map(([label, get]) => csvCell(get(r, staffNames), { phone: label === "Phone" })).join(",")),
  ].join("\n");

  const stamp = malaysiaTodayIso(); // SF-FT02 W3 B4: the file is named for the Malaysia day it was exported
  return new NextResponse("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-leads-${stamp}.csv"`,
    },
  });
}
