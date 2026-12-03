import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// createRevision (P0 quotation integrity). SF-FT02 W2-M1 (OWNER-CRM-W2-LOCAL-20261203) replaced the interim, non-atomic
// four-step helper with ONE call to create_quotation_revision(): new draft, item copy, supersede, timeline and audit in
// a single database transaction. This contract runs the real helper against a fake client that records every call, so
// it can say exactly what the application writes (only the RPC) and what the user is told. The database half (order of
// the steps inside the transaction, the snapshots it copies, the conditional supersede) is checked on the migration
// source here and executed in Docker by supabase/tests/crm_rbac/68_sfft02_w2.sql and the M4 behaviour suite.

const { runQuotationRevision, REVISION_RETRY_MESSAGE } = await import("../lib/sales/quotation-revision.ts");
const { quotationRpcErrorMessage, QUOTATION_RPC_GENERIC_MESSAGE } = await import("../lib/sales/quotation-workflow.ts");

type Call = { kind: "rpc" | "from"; name: string; args?: unknown; ops: string[] };
type FakeError = { code?: string; message: string };

function makeClient(opts: { rpc?: { data?: unknown; error?: FakeError | null }; rpcThrows?: boolean; read?: { data?: unknown; error?: FakeError | null } } = {}) {
  const log: Call[] = [];
  const client = {
    async rpc(name: string, args: unknown) {
      log.push({ kind: "rpc", name, args, ops: [] });
      if (opts.rpcThrows) throw new Error("network down");
      return { data: opts.rpc?.data ?? null, error: opts.rpc?.error ?? null };
    },
    from(table: string) {
      const call: Call = { kind: "from", name: table, ops: [] };
      log.push(call);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const builder: any = {
        select() { call.ops.push("select"); return builder; },
        insert() { call.ops.push("insert"); return builder; },
        update() { call.ops.push("update"); return builder; },
        delete() { call.ops.push("delete"); return builder; },
        upsert() { call.ops.push("upsert"); return builder; },
        eq() { return builder; },
        async maybeSingle() { return { data: opts.read?.data ?? null, error: opts.read?.error ?? null }; },
      };
      return builder;
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, log };
}
const writes = (log: Call[]) => log.filter((c) => c.kind === "from" && c.ops.some((op) => op !== "select"));
const run = (client: unknown) => runQuotationRevision(client as never, { quotationId: "src-1", requestId: "11111111-1111-4111-8111-111111111111" });

const realConsoleError = console.error;
const logged: unknown[][] = [];
console.error = (...args: unknown[]) => { logged.push(args); };

// 1. Success: exactly one RPC with the source and the form's request id; no direct write of any kind.
{
  const { client, log } = makeClient({ rpc: { data: "rev-1" }, read: { data: { opportunity_id: "opp-1" } } });
  const result = await run(client);
  assert.deepEqual(result, { ok: true, revisionId: "rev-1", opportunityId: "opp-1" });
  const rpcs = log.filter((c) => c.kind === "rpc");
  assert.equal(rpcs.length, 1, "exactly one RPC");
  assert.equal(rpcs[0].name, "create_quotation_revision");
  assert.deepEqual(rpcs[0].args, { p_source_quotation_id: "src-1", p_request_id: "11111111-1111-4111-8111-111111111111" });
  assert.equal(writes(log).length, 0, "the application never inserts, updates or deletes quotation rows itself");
}

// 2. Every RPC error maps to a fixed message; the database text is never shown and nothing else is written.
for (const [message, expected] of [
  ["invalid_transition: only a sent, rejected or expired quotation can be revised (current status: draft)", "This quotation is no longer in a state that allows this action. Reload the page."],
  ["invalid_transition: the quotation changed while it was being revised", "This quotation is no longer in a state that allows this action. Reload the page."],
  ["forbidden", "You do not have permission to change quotations."],
  ["idempotency_key_reused", "This form was already used for a different request. Reload the page and try again."],
  ["request_in_progress", "This request is still being processed. Wait a moment, then reload the page."],
  ["quotation_not_found", "This quotation could not be found. Reload the page and try again."],
  ["some unexpected database text with a table name", QUOTATION_RPC_GENERIC_MESSAGE],
] as const) {
  const { client, log } = makeClient({ rpc: { error: { code: "P0001", message } } });
  const result = await run(client);
  assert.deepEqual(result, { ok: false, message: expected }, message);
  assert.ok(!result.ok && !result.message.includes("current status"), "raw text is never echoed");
  assert.equal(writes(log).length, 0);
  assert.equal(log.filter((c) => c.kind === "from").length, 0, "no read after a failed RPC");
}
assert.equal(quotationRpcErrorMessage({ code: "42501", message: "permission denied for function create_quotation_revision" }), "You do not have permission to change quotations.");

// 3. A thrown request cannot be confirmed either way; the same request id makes the retry safe, and the message says so.
{
  const { client, log } = makeClient({ rpcThrows: true });
  const result = await run(client);
  assert.deepEqual(result, { ok: false, message: REVISION_RETRY_MESSAGE });
  assert.match(REVISION_RETRY_MESSAGE, /will not create a second revision/);
  assert.equal(writes(log).length, 0);
}

// 4. The revision is committed by the RPC, so a failed follow-up read never turns success into an error.
{
  const { client } = makeClient({ rpc: { data: "rev-2" }, read: { error: { code: "PGRST000", message: "x" } } });
  assert.deepEqual(await run(client), { ok: true, revisionId: "rev-2", opportunityId: null });
}

// 5. Logging carries only the step and the error code, never row data or the raw message.
{
  logged.length = 0;
  const { client } = makeClient({ rpc: { error: { code: "P0001", message: "invalid_transition: secret detail" } } });
  await run(client);
  assert.ok(logged.length > 0);
  assert.ok(!JSON.stringify(logged).includes("secret detail"), "the raw message is not logged");
}
console.error = realConsoleError;

// 6. Source wiring.
const [actions, helper, panel, page, m1] = (await Promise.all([
  readFile("app/admin/(protected)/sales/quotations/actions.ts", "utf8"),
  readFile("lib/sales/quotation-revision.ts", "utf8"),
  readFile("app/admin/(protected)/sales/quotations/[id]/QuotationActionsPanel.tsx", "utf8"),
  readFile("app/admin/(protected)/sales/quotations/[id]/page.tsx", "utf8"),
  readFile("supabase/migrations/20261203100000_w2_m1_quotation_atomic_rpcs.sql", "utf8"),
])).map((text) => text.replace(/\r\n/g, "\n")); // the checkout may use CRLF
const createRevisionBody = actions.slice(actions.indexOf("export async function createRevision"));
assert.match(createRevisionBody, /const request = quotationRequestSchema\.safeParse\(\{ request_id: formData\.get\("request_id"\) \?\? "" \}\);\n  if \(!request\.success\) return/, "the request id is validated before any database call");
assert.match(createRevisionBody, /runQuotationRevision\(supabase, \{ quotationId, requestId: request\.data\.request_id \}\)/, "createRevision delegates to the helper");
assert.match(createRevisionBody, /redirect\(`\/admin\/sales\/quotations\/\$\{result\.revisionId\}`\)/, "success opens the new revision");
for (const name of ["createQuotation", "updateQuotationDraft", "markQuotationSent", "acceptQuotationAction", "rejectQuotationAction", "createRevision"]) {
  assert.match(actions, new RegExp(`export async function ${name}\\b`), `${name} is still exported and unchanged in purpose`);
}
for (const [label, text] of [["actions", actions], ["helper", helper]] as const) {
  assert.ok(!text.includes('status: "superseded"'), `${label} never supersedes anything itself`);
  assert.doesNotMatch(text, /from\("sales_quotations"\)\s*\.(insert|update|delete|upsert)\(/, `${label} writes no quotation row directly`);
  assert.doesNotMatch(text, /from\("sales_quotation_items"\)\s*\.(insert|update|delete|upsert)\(/, `${label} writes no item row directly`);
}
assert.match(helper, /supabase\.rpc\("create_quotation_revision", \{/);
assert.match(panel, /<input type="hidden" name="request_id" value=\{revisionRequestId\} \/>/, "the revision form carries the page's request id");
assert.match(page, /revisionRequestId=\{crypto\.randomUUID\(\)\}/, "the page generates one request id per render");
assert.doesNotMatch(page, /REVISION_AUDIT_NOTICE/, "no partial-audit notice: the audit is in the same transaction");

// 7. The database function: guarded, ordered, conditional, and copying every stored snapshot.
const fn = m1.slice(m1.indexOf("create or replace function public.create_quotation_revision("), m1.indexOf("create or replace function public.mark_quotation_sent("));
assert.ok(fn.length > 0, "create_quotation_revision is in W2-M1");
assert.match(fn, /if not app\.can_module\('sales_quotations', 'edit'\) then\n    raise exception 'forbidden' using errcode = '42501';/, "module gate first");
assert.match(fn, /only a sent, rejected or expired quotation can be revised/, "which quotations can be revised is unchanged");
const insertAt = fn.indexOf("insert into public.sales_quotations (");
const itemsAt = fn.indexOf("insert into public.sales_quotation_items (");
const supersedeAt = fn.indexOf("set status = 'superseded'");
const activityAt = fn.indexOf("insert into public.sales_activity");
const auditAt = fn.indexOf("perform public.log_event_as_service(");
assert.ok(insertAt > 0 && insertAt < itemsAt && itemsAt < supersedeAt && supersedeAt < activityAt && activityAt < auditAt,
  "replacement, then items, then supersede, then timeline, then audit, all in one function");
assert.match(fn, /where id = p_source_quotation_id and status = v_status;\n  if not found then\n    raise exception 'invalid_transition: the quotation changed while it was being revised'/, "superseding is conditional on the state that was read");
for (const field of ["training_details", "sst_applicable", "sst_rate", "sst_amount", "tax_label_snapshot", "tax_basis_snapshot",
  "sst_registration_number_snapshot", "sst_effective_date_snapshot", "customer_company_name", "billing_address", "training_service_address"]) {
  assert.match(fn, new RegExp(`\\bs\\.${field}\\b`), `the revision copies ${field} from the source`);
}
assert.doesNotMatch(fn, /course_commercial_profiles/, "a revision copies the stored snapshots; it never re-reads the course profile");

console.log("Quotation revision order contract passed.");
