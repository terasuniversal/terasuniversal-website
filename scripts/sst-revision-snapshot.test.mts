import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// SF-FT02 W2-M1 named amendment W2-CA-SST: the revision sequence (and so the SST snapshot copy) moved from
// lib/sales/quotation-revision.ts into one database function, create_quotation_revision(), in the W2-M1 migration.
// The action delegates to the helper, the helper only calls that RPC, and the RPC copies each stored snapshot from
// the source row (aliased s). The copy is executed in Docker by supabase/tests/crm_rbac/68_sfft02_w2.sql.
const actions = (await readFile("app/admin/(protected)/sales/quotations/actions.ts", "utf8")).replace(/\r\n/g, "\n");
const helper = (await readFile("lib/sales/quotation-revision.ts", "utf8")).replace(/\r\n/g, "\n");
const m1 = (await readFile("supabase/migrations/20261203100000_w2_m1_quotation_atomic_rpcs.sql", "utf8")).replace(/\r\n/g, "\n");
const fnStart = m1.indexOf("create or replace function public.create_quotation_revision(");
const fnEnd = m1.indexOf("create or replace function public.mark_quotation_sent(");
assert.ok(fnStart > 0 && fnEnd > fnStart, "create_quotation_revision is in W2-M1");
const source = m1.slice(fnStart, fnEnd);

assert.match(actions, /runQuotationRevision\(supabase, \{ quotationId, requestId: request\.data\.request_id \}\)/, "createRevision delegates to the revision helper");
assert.match(helper, /supabase\.rpc\("create_quotation_revision", \{/, "the helper delegates to the database function");

const insert = source.slice(source.indexOf("insert into public.sales_quotations ("), source.indexOf("insert into public.sales_quotation_items ("));
for (const field of [
  "sst_applicable",
  "sst_rate",
  "sst_amount",
  "tax_label_snapshot",
  "tax_basis_snapshot",
  "sst_registration_number_snapshot",
  "sst_effective_date_snapshot",
]) {
  assert.match(insert, new RegExp(`\\b${field}\\b[\\s\\S]*\\bs\\.${field}\\b`), `${field} is copied from the source quotation`);
}

assert.doesNotMatch(actions, /createRevision[\s\S]{0,1200}course_commercial_profiles/);
assert.doesNotMatch(helper, /course_commercial_profiles/);
assert.doesNotMatch(source, /course_commercial_profiles/, "a revision copies the stored snapshots; it never re-reads the course profile");

console.log("Quotation revision SST snapshot source contract: PASS");
