/**
 * SF-FT02 W1 B1 (SF-16 / SF-17 / O-1 app side) tests: CRM audit allow-list, actor binding, fail-closed export routes,
 * and the structure of every former session `rpc("log_event")` caller. Mocks only: no network, no database.
 * Run: node --experimental-transform-types --experimental-test-module-mocks --no-warnings --test scripts/sfft02-b1-audit.test.mts
 */
import assert from "node:assert/strict";
import { register } from "node:module";
import { mock, test } from "node:test";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: "data:text/javascript,export default {}", shortCircuit: true };
  if (specifier === "next/server" || specifier === "next/navigation" || specifier === "next/cache") return nextResolve(specifier + ".js", context);
  try { return await nextResolve(specifier, context); } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\\.(?:c|m)?[jt]sx?$/.test(specifier)) {
      for (const ext of [".ts", ".tsx"]) { try { return await nextResolve(specifier + ext, context); } catch {} }
      return nextResolve(specifier + ".js", context);
    }
    throw error;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`, import.meta.url);

const root = process.cwd();
const url = (rel: string) => pathToFileURL(path.join(root, rel)).href;
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

const core = await import(url("lib/audit/training-audit-core.ts"));
const { recordTrainingAuditWith, validateTrainingAuditEvent, TRAINING_AUDIT_EVENTS, CRM_AUDIT_EVENTS, AUDIT_UNAVAILABLE_EXPORT } = core;

// ---------------------------------------------------------------------------------------------------------------------
// 1. Allow-list and actor binding (pure core)
// ---------------------------------------------------------------------------------------------------------------------
const ACTOR = { id: "aaaaaaaa-0000-4000-8000-000000000003", email: "ss@rbac.invalid", is_active: true };

test("CRM events are accepted, Training events are unchanged, anything else is rejected", () => {
  for (const list of [TRAINING_AUDIT_EVENTS, CRM_AUDIT_EVENTS]) {
    for (const [action, entities] of Object.entries(list as Record<string, string[]>)) {
      for (const entityType of entities) assert.ok(validateTrainingAuditEvent({ action, entityType, summary: "x" }), `${action}:${entityType}`);
    }
  }
  for (const bad of [
    { action: "export", entityType: "invoices", summary: "x" },
    { action: "export", entityType: "invoice_payments", summary: "x" },
    { action: "export", entityType: "site_settings", summary: "x" },
    { action: "delete", entityType: "assessors", summary: "x" },
    { action: "update", entityType: "sales_lead_metadata", summary: "x" },
    { action: "update", entityType: "audit_logs", summary: "x" },
    { action: "assessor_deleted", entityType: "assessors", summary: "x" },
    { action: "assessor_created", entityType: "trainers", summary: "x" },
    { action: "login", entityType: "auth", summary: "x" },
    { action: "import", entityType: "trainers", summary: "x" },
    { action: "constructor", entityType: "assessors", summary: "x" },
    { action: "export", entityType: "sales_leads", summary: "x", entityId: "automation" },
    { action: "export", entityType: "sales_leads", summary: "x".repeat(301) },
    { action: "export", entityType: "sales_leads", summary: "x", metadata: { q: { nested: true } } },
  ]) assert.equal(validateTrainingAuditEvent(bad), null, JSON.stringify(bad));
});

test("a CRM export event is written once with the verified session actor; request-supplied actors are ignored", async () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const deps = { getActor: async () => ACTOR, rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { error: null }; }, logError: () => {} };
  const spoof = { action: "export", entityType: "sales_leads", summary: "Exported 2 sales leads (CSV)", metadata: { rows: 2, format: "csv" },
    actorId: "aaaaaaaa-0000-4000-8000-000000000001", p_actor_id: "aaaaaaaa-0000-4000-8000-000000000001", p_actor_email: "sa@rbac.invalid" } as never;
  assert.deepEqual(await recordTrainingAuditWith(deps as never, spoof), { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "log_event_as_service");
  assert.equal(calls[0].args.p_actor_id, ACTOR.id);
  assert.equal(calls[0].args.p_actor_email, ACTOR.email);
  assert.deepEqual(calls[0].args.p_metadata, { rows: 2, format: "csv" });
});

test("no verified/active actor or a failed write is reported, never silent success", async () => {
  const ev = { action: "export", entityType: "sales_reports", summary: "x" } as never;
  for (const getActor of [async () => null, async () => ({ ...ACTOR, is_active: false })]) {
    const calls: unknown[] = [];
    const r = await recordTrainingAuditWith({ getActor, rpc: async () => { calls.push(1); return { error: null }; }, logError: () => {} } as never, ev);
    assert.deepEqual(r, { ok: false, reason: "no_actor" });
    assert.equal(calls.length, 0);
  }
  const r = await recordTrainingAuditWith({ getActor: async () => ACTOR, rpc: async () => ({ error: { code: "42501" } }), logError: () => {} } as never, ev);
  assert.deepEqual(r, { ok: false, reason: "audit_failed" });
});

// ---------------------------------------------------------------------------------------------------------------------
// 2. Export routes, end to end with mocked session / database / audit entry point
// ---------------------------------------------------------------------------------------------------------------------
type Profile = { id: string; role: string; is_active: boolean } | null;
const state = {
  profile: { id: ACTOR.id, role: "editor", is_active: true } as Profile,
  moduleAccess: true,
  auditOk: true,
  audits: [] as Record<string, unknown>[],
  dbCalls: 0,
};
function reset() { state.profile = { id: ACTOR.id, role: "editor", is_active: true }; state.moduleAccess = true; state.auditOk = true; state.audits = []; state.dbCalls = 0; }

// Any chained query resolves to { data: rows, error: null }.
function chain(rows: unknown[]): unknown {
  const p: any = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") return (res: (v: unknown) => unknown) => res({ data: rows, error: null });
      return () => p;
    },
    apply() { return p; },
  });
  return p;
}
const LEAD = { lead_source: "website", contact_name: "Synthetic Lead", company: "Synthetic Sdn Bhd", email: "lead@example.invalid", phone: "0100000000",
  status: "new", assigned_to: null, follow_up_at: null, created_at: "2026-12-01T00:00:00Z" };
// SF-UX02 Q0: the Sales Reports CSV reads its metrics through the get_sales_report_metrics definer RPC. That is the only
// session RPC allowed here; a session log_event (or any other RPC) still throws. It counts as a query for the
// "rejected before any query" checks.
const METRICS = { monthly_trend: [{ month: "2026-12", leads: 0, qualified: 0, opportunities: 0, quotations_sent: 0, won: 0, lost: 0, accepted_value: 0 }] };
const client = {
  from: (table: string) => { state.dbCalls++; return chain(table === "v_sales_lead_inbox" ? [LEAD, LEAD] : []); },
  rpc: async (fn: string) => {
    if (fn !== "get_sales_report_metrics") throw new Error(`no session rpc expected: ${fn}`);
    state.dbCalls++;
    return { data: METRICS, error: null };
  },
};

mock.module(url("lib/auth/session.ts"), { namedExports: {
  getCurrentProfile: async () => state.profile,
  hasModuleAccess: async () => state.moduleAccess,
} });
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => client, createSupabaseServiceClient: () => { throw new Error("no service client in routes"); } } });
mock.module(url("lib/audit/crm.ts"), { namedExports: {
  recordCrmAudit: async (event: Record<string, unknown>) => { state.audits.push(event); return state.auditOk ? { ok: true } : { ok: false, reason: "audit_failed" }; },
} });

const salesReports = await import(url("app/admin/(protected)/sales/reports/export/route.ts"));
const salesLeads = await import(url("app/admin/(protected)/sales/leads/export/route.ts"));
const req = (u: string) => ({ nextUrl: new URL(u) }) as never;
const REPORTS_URL = "https://crm.invalid/admin/sales/reports/export?range=this_month";
const LEADS_URL = "https://crm.invalid/admin/sales/leads/export?q=lead%40example.invalid&status=new";

test("SF-17: an authorised Sales Reports CSV export succeeds and is audited once before delivery", async () => {
  reset();
  const res = await salesReports.GET(req(REPORTS_URL));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type") ?? "", /text\/csv/);
  assert.match(await res.text(), /Month \(Malaysia time\),Leads Created/);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].action, "export");
  assert.equal(state.audits[0].entityType, "sales_reports");
  assert.deepEqual(Object.keys(state.audits[0].metadata as object).sort(), ["format", "range", "rows"]);
});

test("SF-16: an authorised Sales Leads CSV export succeeds; filter values and lead PII never reach the audit event", async () => {
  reset();
  const res = await salesLeads.GET(req(LEADS_URL));
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /Synthetic Lead/);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].entityType, "sales_leads");
  const text = JSON.stringify(state.audits[0]);
  for (const leak of ["lead@example.invalid", "Synthetic Lead", "0100000000", "status", "new"]) assert.ok(!text.includes(leak), leak);
  assert.deepEqual(state.audits[0].metadata, { rows: 2, format: "csv" });
});

test("audit failure prevents delivery: 503, the fixed message, no CSV data", async () => {
  for (const [route, u, marker] of [[salesReports, REPORTS_URL, "Month (Malaysia time)"], [salesLeads, LEADS_URL, "Synthetic Lead"]] as const) {
    reset(); state.auditOk = false;
    const res = await route.GET(req(u));
    assert.equal(res.status, 503);
    const body = await res.text();
    assert.equal(body, AUDIT_UNAVAILABLE_EXPORT);
    assert.ok(!body.includes(marker));
    assert.equal(state.audits.length, 1);
  }
});

test("unauthorised export is rejected before any query or audit", async () => {
  const cases: [string, () => void][] = [
    ["no session", () => { state.profile = null; }],
    ["inactive", () => { state.profile = { id: ACTOR.id, role: "editor", is_active: false }; }],
    ["trainer role", () => { state.profile = { id: ACTOR.id, role: "trainer", is_active: true }; }],
    ["client role", () => { state.profile = { id: ACTOR.id, role: "client", is_active: true }; }],
    ["no module grant", () => { state.moduleAccess = false; }],
  ];
  for (const route of [salesReports, salesLeads]) {
    for (const [name, setup] of cases) {
      reset(); setup();
      const res = await route.GET(req(route === salesReports ? REPORTS_URL : LEADS_URL));
      assert.equal(res.status, 403, name);
      assert.equal(state.audits.length, 0, `${name}: no audit`);
      assert.equal(state.dbCalls, 0, `${name}: no query`);
    }
  }
});

test("routes never pass an actor: the audit event carries no identity fields", async () => {
  reset();
  await salesReports.GET(req(REPORTS_URL));
  await salesLeads.GET(req(LEADS_URL));
  for (const e of state.audits) for (const k of ["actorId", "actor", "p_actor_id", "p_actor_email", "email", "userId"]) assert.ok(!(k in e), k);
});

// ---------------------------------------------------------------------------------------------------------------------
// 3. Structure of every former session log_event caller (9 files) and of the entry point
// ---------------------------------------------------------------------------------------------------------------------
const FILES = [
  "app/admin/(protected)/sales/leads/export/route.ts", "app/admin/(protected)/sales/reports/export/route.ts",
  "app/admin/(protected)/reports/export/route.ts", "app/admin/(protected)/companies/export/route.ts",
  "app/admin/(protected)/certificates/export/route.ts", "app/admin/(protected)/certificates/download-zip/route.ts",
  "app/admin/(protected)/automation/actions.ts", "app/admin/(protected)/feedback/actions.ts", "app/admin/(protected)/assessors/actions.ts",
];
const calls = (s: string) => s.split("recordCrmAudit(").slice(1).map((c) => c.slice(0, c.indexOf(");") + 1));

test("no session log_event call remains in any of the 9 files; each uses the CRM entry point", () => {
  for (const f of FILES) {
    const s = read(f);
    assert.ok(!s.includes('rpc("log_event"'), `${f}: no session log_event`);
    assert.match(s, /import \{ recordCrmAudit \} from "(\.\.\/)+lib\/audit\/crm";/, f);
    assert.ok(!s.includes("createSupabaseServiceClient()") || f.includes("feedback"), `${f}: no new service-role use`);
  }
  const counts = FILES.map((f) => calls(read(f)).length);
  assert.deepEqual(counts, [1, 1, 2, 2, 1, 1, 2, 7, 3]);
});

test("every export is audited fail-closed before any data leaves the server", () => {
  const gate = "if (!audit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });";
  for (const f of FILES.slice(0, 6)) {
    const s = read(f);
    assert.ok(s.includes(gate), `${f}: fail-closed gate`);
    const auditAt = s.lastIndexOf("recordCrmAudit(");
    const lastResponse = s.lastIndexOf("return new NextResponse(");
    assert.ok(auditAt < lastResponse, `${f}: audit before the data response`);
  }
  const reports = read("app/admin/(protected)/reports/export/route.ts");
  assert.ok(reports.includes("if (!summaryAudit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });"));
  assert.ok(reports.indexOf("summaryAudit") < reports.indexOf("Executive Summary</h1>"), "summary audited before the HTML is built");
  const companies = read("app/admin/(protected)/companies/export/route.ts");
  assert.ok(companies.includes("if (!profileAudit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });"));
  assert.ok(companies.indexOf("profileAudit") < companies.indexOf("<h1>${esc(c.company_name)}</h1>"), "profile audited before the HTML");
  const zip = read("app/admin/(protected)/certificates/download-zip/route.ts");
  assert.ok(zip.indexOf("recordCrmAudit(") < zip.indexOf('.from("automation_runs").insert({\n    run_type: "bulk_download", status,'), "ZIP audited before the run record");
  assert.ok(zip.indexOf("recordCrmAudit(") < zip.indexOf("new NextResponse(new Uint8Array(zip)"), "ZIP audited before delivery");
});

test("automation settings (no row-audit trigger) are audited before the save and fail closed", () => {
  const s = read("app/admin/(protected)/automation/actions.ts");
  assert.ok(s.includes("if (!audit.ok) return { message: AUDIT_UNAVAILABLE_SAVE };"));
  assert.ok(s.indexOf("recordCrmAudit(") < s.indexOf('.from("site_settings") as any)\n    .upsert('), "audit before the upsert");
  // Website §63 N-1: the pre-save event records the request; a failed save writes a follow-up event (no false "updated").
  assert.ok(!s.includes('summary: "Updated Automation Centre settings"'), "no outcome claimed before the save");
  assert.ok(s.includes('summary: "Automation Centre settings update requested"'));
  const failed = s.slice(s.indexOf("  if (error) {\n    await recordCrmAudit("), s.indexOf("    return { message: error.message };\n  }\n\n  revalidatePath(\"/admin/automation\");"));
  assert.ok(failed.includes('summary: "Automation Centre settings update failed; nothing was saved"'), "failed save recorded");
});

test("mutations audit after success and surface a failed event; metadata carries no PII or raw filters", () => {
  const fb = read("app/admin/(protected)/feedback/actions.ts");
  assert.equal(fb.split("AUDIT_EVENT_NOT_RECORDED").length - 1, 6, "import + 5 surfaced warnings");
  const as = read("app/admin/(protected)/assessors/actions.ts");
  for (const c of [...calls(fb), ...calls(as)]) {
    const meta = c.includes("metadata:") ? c.slice(c.indexOf("metadata:")) : "";
    for (const leak of ["full_name", "email", "phone", "ic_passport", "assigned_to:", "title"]) assert.ok(!meta.includes(leak), `${leak} in ${c}`);
  }
  for (const f of FILES.slice(0, 6)) for (const c of calls(read(f))) {
    for (const leak of ['p.get("q")', "term", "email", "holder_name", "company_name"]) assert.ok(!c.includes(leak), `${f}: ${leak}`);
  }
});

test("lib/audit/crm.ts is a server-only re-export; lib/audit/server.ts stays the single service-role entry point", async () => {
  const crm = read("lib/audit/crm.ts");
  assert.match(crm, /^import "server-only";/m);
  assert.match(crm, /^export \{ recordTrainingAudit as recordCrmAudit \} from "\.\/server";$/m);
  const code = crm.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^import "server-only";$/m, "").replace(/^export \{ recordTrainingAudit as recordCrmAudit \} from "\.\/server";$/m, "").trim();
  assert.equal(code, "", "nothing else in crm.ts");
  const { t1cAuditServerApproved, T1C_AUDIT_SERVER } = await import(url("scripts/ft1r1-approved.mts"));
  assert.equal(t1cAuditServerApproved(pathToFileURL(root + path.sep), T1C_AUDIT_SERVER), true, "server.ts byte-identical to the approved T1-c content");
});
