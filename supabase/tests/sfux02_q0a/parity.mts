// SF-UX02 Q0 M-Q0a parity harness (Q0-T6). Local Docker fixture only.
// One rolled-back psql session: seed (10_seed.sql) -> M-Q0a -> dump the raw rows the Sales Reports page reads -> call
// get_sales_report_metrics for each range as Sales Staff (SS), Finance TARGET_B (FT) and Reports-only (RO).
// The "old computation" is the page/export logic at 46486032: the shared helpers are imported from lib/ unchanged,
// and the inline page code (app/admin/(protected)/sales/reports/page.tsx:145-428, export/route.ts:34-80) is mirrored
// line for line below over an in-memory emulation of the same PostgREST filters. Prints 'CHECK PASS|FAIL ...'.
// Usage: node --experimental-strip-types --import ./supabase/tests/sfux02_q0a/register.mjs supabase/tests/sfux02_q0a/parity.mts <container>
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  resolveReportDateRange, buildMonthlyTrend, isTaskInArchivedReportChain, buildAcceptedQuotationOwnerSummary,
  resolveReportArchiveState, type ReportDateRange,
} from "../../../lib/sales/reports.ts";
import { qualifiedNowLeadIds } from "../../../lib/sales/active-state.ts";
import { LOST_REASONS, OPPORTUNITY_STAGE_ORDER } from "../../../lib/sales/crm.ts";

const container = process.argv[2] ?? "q0adev";
const T = "supabase/tests/sfux02_q0a";
const MIG = process.env.Q0A_MIG ?? "supabase/migrations/20261211090000_sfux02_q0a_finance_read_rpcs.sql";  // Q0A_MIG: mutation runs only

const ranges: { label: string; range: ReportDateRange }[] = [
  { label: "this_month@2026-11-20", range: resolveReportDateRange("this_month", undefined, new Date("2026-11-20T04:00:00Z")) },
  { label: "last_month@2026-11-20", range: resolveReportDateRange("last_month", undefined, new Date("2026-11-20T04:00:00Z")) },
  { label: "this_quarter@2026-11-20", range: resolveReportDateRange("this_quarter", undefined, new Date("2026-11-20T04:00:00Z")) },
  { label: "this_year@2026-11-20", range: resolveReportDateRange("this_year", undefined, new Date("2026-11-20T04:00:00Z")) },
  { label: "this_month@2026-12-31T16:30Z(=Jan MYT)", range: resolveReportDateRange("this_month", undefined, new Date("2026-12-31T16:30:00Z")) },
  { label: "last_month@2026-12-31T16:30Z", range: resolveReportDateRange("last_month", undefined, new Date("2026-12-31T16:30:00Z")) },
  { label: "custom 2026-09-15..2026-11-15", range: resolveReportDateRange("custom", { from: "2026-09-15", to: "2026-11-15" }) },
  { label: "custom 2026-10-31..2026-10-31", range: resolveReportDateRange("custom", { from: "2026-10-31", to: "2026-10-31" }) },
  { label: "custom 2026-01-01..2026-12-31", range: resolveReportDateRange("custom", { from: "2026-01-01", to: "2026-12-31" }) },
  { label: "custom empty 2025-01-01..2025-01-31", range: resolveReportDateRange("custom", { from: "2025-01-01", to: "2025-01-31" }) },
];

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
// Q0B_MIG: also apply M-Q0b, so parity is shown under the narrowed policies (GO-A).
const MIG_B = process.env.Q0B_MIG;
let sql = "begin;\n" + readFileSync(`${T}/10_seed.sql`, "utf8") + "\n" + readFileSync(MIG, "utf8") + "\n" + (MIG_B ? readFileSync(MIG_B, "utf8") + "\n" : "");
const dumps: Record<string, string> = {
  leads: "select id, created_at, status, lead_source, assigned_to, follow_up_at, is_test from public.sales_lead_metadata",
  opps: "select id, created_at, stage, lead_metadata_id, assigned_to, won_at, lost_at, lost_reason, programme, is_test from public.sales_opportunities",
  quotations: "select id, opportunity_id, status, created_at, sent_at, accepted_at, total, is_test from public.sales_quotations",
  tasks: "select id, status, due_at, assigned_to, lead_metadata_id, opportunity_id, quotation_id, deleted_at from public.sales_tasks",
  profiles: "select id, full_name, is_active from public.profiles",
  staffOrder: "select id, full_name from public.profiles where is_active = true order by full_name",
  schedules: "select id, source_opportunity_id from public.course_schedules",
  participants: "select schedule_id, deleted_at, registration_status from public.schedule_participants",
};
for (const [name, q] of Object.entries(dumps)) sql += `select 'DUMP|${name}|' || coalesce(jsonb_agg(to_jsonb(t))::text, '[]') from (${q}) t;\n`;
for (const [i, r] of ranges.entries()) {
  for (const who of ["SS", "FT", "RO"]) {
    sql += `select 'RPC|${i}|${who}|' || q0t.val(${lit(who)}, ${lit(`select public.get_sales_report_metrics(${lit(r.range.startUtc)}, ${lit(r.range.endUtc)})::text`)});\n`;
  }
}
sql += "rollback;\n";

const res = spawnSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-h", "localhost", "-X", "-At", "-q", "-v", "ON_ERROR_STOP=1"],
  { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
if (res.status !== 0) { console.log("CHECK FAIL harness psql exit " + res.status + " " + (res.stderr ?? "").split("\n").find((l) => l.includes("ERROR"))); process.exit(1); }

const tables: Record<string, any[]> = {};
const rpc: Record<string, any> = {};
for (const line of res.stdout.split("\n")) {
  if (line.startsWith("DUMP|")) { const [, name, json] = line.split(/\|(.*)/s)[1].match(/^([^|]+)\|(.*)$/s)!; tables[name] = JSON.parse(json); }
  if (line.startsWith("RPC|")) {
    const m = line.match(/^RPC\|(\d+)\|(\w+)\|(.*)$/s)!;
    rpc[`${m[1]}|${m[2]}`] = m[3].startsWith("val:") ? JSON.parse(m[3].slice(4)) : { error: m[3] };
  }
}

let pass = 0, fail = 0;
const check = (label: string, ok: boolean, detail = "") => {
  ok ? pass++ : fail++;
  console.log(`CHECK ${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
};
const ms = (v: string | null | undefined) => (v == null ? NaN : new Date(v).getTime());
const inRange = (v: string | null | undefined, r: ReportDateRange) => v != null && ms(v) >= ms(r.startUtc) && ms(v) < ms(r.endUtc);
const money = (a: number, b: number) => Math.abs(Number(a) - Number(b)) < 0.005;

const LEAD_SOURCES = ["enquiry", "proposal_request", "marketing_contact", "internal"];
const REPORTABLE_STAGES = OPPORTUNITY_STAGE_ORDER.filter((s) => s !== "archived");

function oldPage(range: ReportDateRange) {
  // page.tsx:145-187 — the nine batched queries, emulated.
  const leads = tables.leads.filter((l) => l.is_test === false && inRange(l.created_at, range));
  const opps = tables.opps.filter((o) => o.is_test === false && inRange(o.created_at, range));
  const quotationsCreated = tables.quotations.filter((q) => q.is_test === false && inRange(q.created_at, range));
  const quotationsSent = tables.quotations.filter((q) => q.is_test === false && q.sent_at != null && inRange(q.sent_at, range));
  const accepted = tables.quotations.filter((q) => q.is_test === false && q.status === "accepted" && q.accepted_at != null && inRange(q.accepted_at, range));
  const won = tables.opps.filter((o) => o.is_test === false && o.stage === "won" && o.won_at != null && inRange(o.won_at, range));
  const lost = tables.opps.filter((o) => o.is_test === false && o.stage === "lost" && o.lost_at != null && inRange(o.lost_at, range));
  const tasksDue = tables.tasks.filter((t) => t.deleted_at == null && t.due_at != null && inRange(t.due_at, range) && t.status != null && !["completed", "cancelled"].includes(t.status));
  const staff = tables.staffOrder as { id: string; full_name: string }[];
  // :219-227
  const acceptedOpportunityIds = Array.from(new Set(accepted.map((q) => q.opportunity_id).filter(Boolean)));
  const profileById = new Map(tables.profiles.map((p) => [p.id, p]));
  const acceptedOpportunityOwnersRaw = tables.opps.filter((o) => acceptedOpportunityIds.includes(o.id))
    .map((o) => ({ id: o.id, assigned_to: o.assigned_to, owner: o.assigned_to && profileById.has(o.assigned_to) ? { full_name: profileById.get(o.assigned_to).full_name } : null }));
  const acceptedQuotationOwnerSummary = buildAcceptedQuotationOwnerSummary(accepted, acceptedOpportunityOwnersRaw);
  // :236-241
  const leadIds = leads.map((l) => l.id);
  const leadsWithOppRaw = tables.opps.filter((o) => o.is_test === false && leadIds.includes(o.lead_metadata_id)).map((o) => ({ id: o.id, stage: o.stage, lead_metadata_id: o.lead_metadata_id }));
  const qualifiedLeadIds = qualifiedNowLeadIds(leads, leadsWithOppRaw);
  // :254-289
  const workloadOppIds = new Set<string>([...opps.map((o) => o.id), ...tasksDue.map((t) => t.opportunity_id).filter(Boolean)]);
  const taskQuotationIds = tasksDue.filter((t) => t.quotation_id && !t.opportunity_id).map((t) => t.quotation_id);
  const taskQuotationRowsRaw = tables.quotations.filter((q) => q.is_test === false && taskQuotationIds.includes(q.id)).map((q) => ({ id: q.id, opportunity_id: q.opportunity_id }));
  const taskQuotationToOpp = new Map<string, string>(taskQuotationRowsRaw.map((q) => [q.id, q.opportunity_id]));
  for (const oppId of taskQuotationToOpp.values()) if (oppId) workloadOppIds.add(oppId);
  const outOfRangeOppIds = [...workloadOppIds].filter((id) => !opps.some((o) => o.id === id));
  const outOfRangeOppRowsRaw = tables.opps.filter((o) => o.is_test === false && outOfRangeOppIds.includes(o.id)).map((o) => ({ id: o.id, stage: o.stage, lead_metadata_id: o.lead_metadata_id }));
  const workloadLeadIds = new Set<string>([...leads.map((l) => l.id), ...tasksDue.map((t) => t.lead_metadata_id).filter(Boolean), ...outOfRangeOppRowsRaw.map((o) => o.lead_metadata_id).filter(Boolean)]);
  const outOfRangeLeadIds = [...workloadLeadIds].filter((id) => !leads.some((l) => l.id === id));
  const outOfRangeLeadRowsRaw = tables.leads.filter((l) => l.is_test === false && outOfRangeLeadIds.includes(l.id)).map((l) => ({ id: l.id, status: l.status }));
  const { excludedLeadIds, excludedOppIds } = resolveReportArchiveState(leads, opps, [...leads, ...outOfRangeLeadRowsRaw], [...opps, ...leadsWithOppRaw, ...outOfRangeOppRowsRaw]);
  const taskInArchivedChain = (t: any) => isTaskInArchivedReportChain(t, { excludedLeadIds, excludedOppIds }, taskQuotationToOpp);
  const activeWorkloadLeads = leads.filter((l) => !excludedLeadIds.has(l.id));
  const activeWorkloadOpps = opps.filter((o) => !excludedOppIds.has(o.id));
  const activeWorkloadTasks = tasksDue.filter((t) => !taskInArchivedChain(t));
  // :292-307
  const wonOppIds = won.map((o) => o.id);
  const schedulesForWon = tables.schedules.filter((s) => wonOppIds.includes(s.source_opportunity_id));
  const scheduleIds = schedulesForWon.map((s) => s.id);
  const enrolledRows = tables.participants.filter((p) => scheduleIds.includes(p.schedule_id) && p.deleted_at == null && p.registration_status != null && p.registration_status !== "cancelled");
  const scheduleToOpp = new Map<string, string>(schedulesForWon.map((s) => [s.id, s.source_opportunity_id]));
  const participantsByOpp = new Map<string, number>();
  for (const row of enrolledRows) { const oppId = scheduleToOpp.get(row.schedule_id); if (oppId) participantsByOpp.set(oppId, (participantsByOpp.get(oppId) ?? 0) + 1); }
  // :312-381
  const funnel = { lead_count: leads.length, qualified_count: qualifiedLeadIds.size, opportunity_count: opps.length,
    quotation_sent_opp_count: new Set(quotationsSent.map((q) => q.opportunity_id)).size, won_count: won.length, lost_count: lost.length };
  const leadSources = LEAD_SOURCES.map((source) => {
    const sourceLeads = leads.filter((l) => l.lead_source === source);
    const sourceLeadIds = new Set(sourceLeads.map((l) => l.id));
    return { source, total: sourceLeads.length, qualified: sourceLeads.filter((l) => qualifiedLeadIds.has(l.id)).length,
      opportunities: opps.filter((o) => sourceLeadIds.has(o.lead_metadata_id)).length, won: won.filter((o) => sourceLeadIds.has(o.lead_metadata_id)).length };
  });
  const stageRows = REPORTABLE_STAGES.map((stage) => ({ stage, count: opps.filter((o) => o.stage === stage).length }));
  const quotationPerf = { sent_count: quotationsSent.length, accepted_among_sent: quotationsSent.filter((q) => q.status === "accepted").length,
    rejected_among_sent: quotationsSent.filter((q) => q.status === "rejected").length, accepted_count: accepted.length,
    accepted_value: accepted.reduce((sum, q) => sum + Number(q.total), 0) };
  const quotationStatusRows = ["draft", "sent", "accepted", "rejected", "expired", "superseded", "cancelled"].map((status) => ({ status, count: quotationsCreated.filter((q) => q.status === status).length }));
  const lostReasonRows = LOST_REASONS.map((reason) => ({ reason, count: lost.filter((o) => o.lost_reason === reason).length })).filter((r) => r.count > 0);
  // :387-401
  const acceptedByOpp = new Map<string, number>();
  for (const q of accepted) acceptedByOpp.set(q.opportunity_id, (acceptedByOpp.get(q.opportunity_id) ?? 0) + Number(q.total));
  const programmeMap = new Map<string, { count: number; value: number; participants: number }>();
  for (const o of won) {
    const key = o.programme?.trim() || "(No programme recorded)";
    const entry = programmeMap.get(key) ?? { count: 0, value: 0, participants: 0 };
    entry.count += 1; entry.value += acceptedByOpp.get(o.id) ?? 0; entry.participants += participantsByOpp.get(o.id) ?? 0;
    programmeMap.set(key, entry);
  }
  const topProgrammes = Array.from(programmeMap.entries()).map(([programme, v]) => ({ programme, ...v })).sort((a, b) => b.value - a.value).slice(0, 10);
  // :406
  const monthlyTrend = buildMonthlyTrend({ range, leads, qualifiedLeadIds, opps, quotationsSent, won, lost, accepted });
  // :411-428
  const acceptedByOwnerId = new Map<string, number>();
  for (const row of acceptedQuotationOwnerSummary) if (row.ownerId) acceptedByOwnerId.set(row.ownerId, row.acceptedQuotationValue);
  const activeOwnerIds = new Set(staff.map((s) => s.id));
  const ownerRows = [
    ...staff.map((s) => ({ ownerKey: s.id, name: s.full_name,
      leads: activeWorkloadLeads.filter((l) => l.assigned_to === s.id).length,
      opportunities: activeWorkloadOpps.filter((o) => o.assigned_to === s.id).length,
      followUps: activeWorkloadLeads.filter((l) => l.assigned_to === s.id && l.follow_up_at && !["won", "lost", "archived"].includes(l.status)).length,
      tasksDue: activeWorkloadTasks.filter((t) => t.assigned_to === s.id).length,
      won: won.filter((o) => o.assigned_to === s.id).length,
      acceptedQuotationValue: acceptedByOwnerId.get(s.id) ?? 0, extra: false })),
    ...acceptedQuotationOwnerSummary.filter((row) => !row.ownerId || !activeOwnerIds.has(row.ownerId))
      .map((row) => ({ ownerKey: row.key, name: row.name, leads: 0, opportunities: 0, followUps: 0, tasksDue: 0, won: 0, acceptedQuotationValue: row.acceptedQuotationValue, extra: true })),
  ].filter((r) => r.leads > 0 || r.opportunities > 0 || r.followUps > 0 || r.tasksDue > 0 || r.won > 0 || r.acceptedQuotationValue > 0);
  return { funnel, leadSources, stageRows, quotationPerf, quotationStatusRows, lostReasonRows, programmeMap, topProgrammes, monthlyTrend, ownerRows };
}

function oldExport(range: ReportDateRange) {
  // export/route.ts:34-80 (its own narrower column lists, same filters)
  const leads = tables.leads.filter((l) => l.is_test === false && inRange(l.created_at, range)).map((l) => ({ id: l.id, created_at: l.created_at, status: l.status }));
  const opps = tables.opps.filter((o) => o.is_test === false && inRange(o.created_at, range)).map((o) => ({ id: o.id, created_at: o.created_at, stage: o.stage, lead_metadata_id: o.lead_metadata_id }));
  const quotationsSent = tables.quotations.filter((q) => q.is_test === false && q.sent_at != null && inRange(q.sent_at, range)).map((q) => ({ opportunity_id: q.opportunity_id, sent_at: q.sent_at }));
  const won = tables.opps.filter((o) => o.is_test === false && o.stage === "won" && o.won_at != null && inRange(o.won_at, range)).map((o) => ({ id: o.id, won_at: o.won_at }));
  const lost = tables.opps.filter((o) => o.is_test === false && o.stage === "lost" && o.lost_at != null && inRange(o.lost_at, range)).map((o) => ({ id: o.id, lost_at: o.lost_at }));
  const accepted = tables.quotations.filter((q) => q.is_test === false && q.status === "accepted" && q.accepted_at != null && inRange(q.accepted_at, range)).map((q) => ({ opportunity_id: q.opportunity_id, total: q.total, accepted_at: q.accepted_at }));
  const leadIds = leads.map((l) => l.id);
  const leadsWithOppRaw = tables.opps.filter((o) => o.is_test === false && leadIds.includes(o.lead_metadata_id)).map((o) => ({ id: o.id, stage: o.stage, lead_metadata_id: o.lead_metadata_id }));
  const qualifiedLeadIds = qualifiedNowLeadIds(leads, leadsWithOppRaw);
  return buildMonthlyTrend({ range, leads, qualifiedLeadIds, opps, quotationsSent, won, lost, accepted });
}

console.log(`fixture rows: leads ${tables.leads.length}, opps ${tables.opps.length}, quotations ${tables.quotations.length}, tasks ${tables.tasks.length}, schedules ${tables.schedules.length}, participants ${tables.participants.length}, profiles ${tables.profiles.length}`);
for (const [i, { label, range }] of ranges.entries()) {
  const P = `T6[${label}]`;
  const r = rpc[`${i}|SS`];
  if (!r || r.error) { check(`${P} rpc as SS`, false, r?.error ?? "missing"); continue; }
  check(`${P} same result for FT and RO as SS (definer, caller-independent)`, JSON.stringify(rpc[`${i}|FT`]) === JSON.stringify(r) && JSON.stringify(rpc[`${i}|RO`]) === JSON.stringify(r));
  const old = oldPage(range);
  for (const k of Object.keys(old.funnel) as (keyof typeof old.funnel)[]) check(`${P} funnel.${k}`, Number(r.funnel[k]) === old.funnel[k], `rpc=${r.funnel[k]} page=${old.funnel[k]}`);
  check(`${P} lead_sources`, JSON.stringify(r.lead_sources.map((x: any) => [x.source, x.total, x.qualified, x.opportunities, x.won])) === JSON.stringify(old.leadSources.map((x) => [x.source, x.total, x.qualified, x.opportunities, x.won])));
  check(`${P} stage distribution`, old.stageRows.every((s) => Number(r.stage_counts[s.stage] ?? 0) === s.count), old.stageRows.map((s) => `${s.stage}:${s.count}`).join(","));
  const qp = r.quotations;
  check(`${P} quotation performance counts`, qp.sent_count === old.quotationPerf.sent_count && qp.accepted_among_sent === old.quotationPerf.accepted_among_sent
    && qp.rejected_among_sent === old.quotationPerf.rejected_among_sent && qp.accepted_count === old.quotationPerf.accepted_count,
    `sent ${qp.sent_count}/${old.quotationPerf.sent_count} acc ${qp.accepted_count}/${old.quotationPerf.accepted_count}`);
  check(`${P} accepted value`, money(qp.accepted_value, old.quotationPerf.accepted_value), `rpc=${qp.accepted_value} page=${old.quotationPerf.accepted_value.toFixed(2)}`);
  check(`${P} quotation created status counts`, old.quotationStatusRows.every((s) => Number(qp.created_status_counts[s.status] ?? 0) === s.count));
  check(`${P} lost reasons`, JSON.stringify(old.lostReasonRows.map((x) => [x.reason, x.count])) === JSON.stringify(LOST_REASONS.map((reason) => [reason, Number(r.lost_reason_counts[reason] ?? 0)]).filter(([, n]) => (n as number) > 0)));
  const rp = new Map<string, any>(r.top_programmes.map((x: any) => [x.programme, x]));
  check(`${P} programme aggregates (all programmes)`, rp.size === old.programmeMap.size && [...old.programmeMap].every(([k, v]) => rp.has(k) && rp.get(k).count === v.count && rp.get(k).participants === v.participants && money(rp.get(k).value, v.value)),
    `${old.programmeMap.size} programmes`);
  check(`${P} top 10 by value`, JSON.stringify(r.top_programmes.slice(0, 10).map((x: any) => Number(x.value).toFixed(2))) === JSON.stringify(old.topProgrammes.map((x) => x.value.toFixed(2))));
  const mt = r.monthly_trend as any[];
  const same = (a: any[], b: any[]) => a.length === b.length && a.every((m, j) => m.month === b[j].month && m.leads === b[j].leads && m.qualified === b[j].qualified
    && m.opportunities === b[j].opportunities && m.quotations_sent === b[j].quotationsSent && m.won === b[j].won && m.lost === b[j].lost && money(m.accepted_value, b[j].acceptedQuotationValue));
  check(`${P} monthly trend = page`, same(mt, old.monthlyTrend), `${mt.length} months`);
  check(`${P} monthly trend = CSV export`, same(mt, oldExport(range)));
  const norm = (x: any) => [x.ownerKey ?? x.owner_key, x.name, x.leads, x.opportunities, x.followUps ?? x.follow_ups, x.tasksDue ?? x.tasks_due, x.won, Number(x.acceptedQuotationValue ?? x.accepted_value).toFixed(2)].join("|");
  const oldStaff = old.ownerRows.filter((x) => !x.extra).map(norm), oldExtra = old.ownerRows.filter((x) => x.extra).map(norm).sort();
  const rpcRows = (r.owner_rows as any[]).map(norm);
  check(`${P} owner summary staff rows (same order)`, JSON.stringify(rpcRows.slice(0, oldStaff.length)) === JSON.stringify(oldStaff), `${oldStaff.length} staff rows`);
  check(`${P} owner summary unassigned/unavailable/inactive rows`, JSON.stringify(rpcRows.slice(oldStaff.length).sort()) === JSON.stringify(oldExtra), `${oldExtra.length} rows`);
  const text = JSON.stringify(r);
  check(`${P} no contact or e-mail values in output`, !/@q0a\.invalid|Q0A Contact|Snap Contact|\+60-/.test(text));
}
console.log(`PARITY: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
