// SF-UX02 Q1 (Finance quotation creation) application contract. The database proof is the Docker suite
// supabase/tests/sfux02_q1/ (run.sh: RED/GREEN, T-28 report diff, regression, rollback cycle, fail-closed; conc.sh:
// T-12a/T-12b/T-25). This contract pins the application layer, statically and with the real schema and error mapper:
//  A-1 the New Quotation button and pages use one gate (sales_quotations edit, capability role);
//  A-2 a user who cannot read the opportunity gets the QC-2 eligibility check, refs + minimal company fields (QC-4);
//  A-3 a user who can read it keeps the existing pre-filled flow;
//  A-4 the company hand-off counts the updated rows (N-Q0-1) and never echoes a database message;
//  A-6 every read on the new pages checks its error (QC-3);
//  A-7 createQuotation refuses a non-quotable opportunity for a user without SELECT, before the RPC (QC-2);
//  plus D-Q1-2 routing, the intake action order (guard -> Zod -> RPC -> error -> revalidate -> redirect), the
//  N534 schema rules and the error mapping (forbidden is never shown as an input problem).
// A-5 (typecheck + build) is the npm run typecheck / npm run build result, not this file.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { financeQuotationIntakeSchema } from "../lib/validation/schemas.ts";
import { quotationRpcErrorMessage, QUOTATION_RPC_GENERIC_MESSAGE } from "../lib/sales/quotation-rpc-errors.js";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const P = "app/admin/(protected)/";
let passed = 0;
const failures: string[] = [];
function check(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${(error as Error).message.split("\n")[0]}`); }
}
function block(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  const next = src.indexOf("\nexport ", start + 10);
  return next > 0 ? src.slice(start, next) : src.slice(start);
}

const actions = read(P + "sales/quotations/actions.ts");
const listPage = read(P + "sales/quotations/page.tsx");
const newPage = read(P + "sales/quotations/new/page.tsx");
const customerPage = read(P + "sales/quotations/new/customer/page.tsx");
const intakeForm = read(P + "sales/quotations/new/customer/FinanceIntakeForm.tsx");
const picker = read(P + "sales/quotations/new/OpportunityPicker.tsx");
const companies = read(P + "companies/actions.ts");
const types = read("lib/supabase/database.types.ts");

check("A-1 list: New Quotation only with sales_quotations edit (capability role), never by name", () => {
  assert.match(listPage, /const canCreate = await hasModuleCapability\("sales_quotations", "edit", profile\);/);
  assert.match(listPage, /action=\{canCreate \? <Link href="\/admin\/sales\/quotations\/new"/);
  assert.doesNotMatch(listPage + newPage + customerPage + actions, /aida/i);
});
check("A-1 pages: the same gate as the button and the RPC", () => {
  for (const src of [newPage, customerPage]) {
    assert.match(src, /await requireModuleCapability\("sales_quotations", "edit"\);/);
    assert.match(src, /await requireModuleAccess\("sales_quotations", "edit"\);/);
  }
});
check("D-Q1-2: a Sales user with Leads edit is sent to the lead flow, not the intake", () => {
  assert.match(newPage, /const salesLeadFlow = await hasModuleCapability\("sales_leads", "edit", profile\);/);
  assert.match(newPage, /salesLeadFlow \? \([\s\S]*?href="\/admin\/sales\/leads\/new"[\s\S]*?\) : \([\s\S]*?href="\/admin\/sales\/quotations\/new\/customer"/);
  assert.match(customerPage, /if \(await hasModuleCapability\("sales_leads", "edit", profile\)\) redirect\("\/admin\/sales\/leads\/new"\);/);
});
check("A-2/QC-2/QC-4 page: no SELECT -> is_quotable_opportunity, refs, company name/registration/billing only", () => {
  const branch = newPage.slice(newPage.indexOf("if (!opportunity) {"), newPage.indexOf("const opp = opportunity as SalesOpportunityRow;"));
  assert.match(branch, /supabase\.rpc\("is_quotable_opportunity", \{ p_opportunity_id: sp\.opportunityId \}\)/);
  assert.match(branch, /if \(quotable !== true\)/);
  assert.match(branch, /fetchOpportunityRefs\(supabase, \[sp\.opportunityId\]\)/);
  assert.match(branch, /\.from\("companies"\)\.select\("company_name, registration_no, billing_address, address"\)/);
  assert.doesNotMatch(branch, /customer_contact_name|customer_email|customer_phone|person_in_charge|pic_email|pic_phone|contact_person|contact_email|contact_phone/);
  assert.ok(branch.indexOf("is_quotable_opportunity") < branch.indexOf("fetchOpportunityRefs"), "eligibility before any read of the opportunity");
});
check("A-3 page: a user who can read the opportunity keeps the pre-filled flow", () => {
  const branch = newPage.slice(newPage.indexOf("const opp = opportunity as SalesOpportunityRow;"));
  assert.match(branch, /customer_contact_name: customerContact,/);
  assert.match(branch, /action=\{createQuotation\.bind\(null, opp\.id\)\}/);
  assert.match(branch, /href=\{`\/admin\/sales\/opportunities\/\$\{opp\.id\}`\}/);
});
check("A-6/QC-3: every read on the new pages checks its error; a read error is an error state, not a 404", () => {
  assert.doesNotMatch(newPage, /notFound/);
  assert.match(newPage, /if \(opportunityError\) return <>/);
  assert.match(newPage, /if \(quotableError\) return <>/);
  assert.match(newPage, /if \(!ref\) return <>/);
  assert.equal((newPage.match(/if \(companyResult\.error\) return <>/g) ?? []).length, 2);
  assert.match(newPage, /if \(!UUID_PATTERN\.test\(sp\.opportunityId\)\)/);
  assert.match(picker, /if \("error" in result\)/);
  assert.match(intakeForm, /if \("error" in result\)/);
});
check("A-7/QC-2 action: createQuotation checks eligibility for a user without SELECT before the RPC", () => {
  const body = block(actions, "createQuotation");
  assert.match(body, /const eligibility = await quotableForCaller\(supabase, opportunityId\);\s*if \(!eligibility\.ok\) return \{ message: eligibility\.message \};/);
  assert.ok(body.indexOf("quotableForCaller") < body.indexOf('rpc("create_quotation_with_items"'), "eligibility before the write");
  const helper = actions.slice(actions.indexOf("async function quotableForCaller"), actions.indexOf("/**\n * Task 8: create a quotation"));
  assert.match(helper, /if \(readError\) return \{ ok: false/);
  assert.match(helper, /if \(visible\) return \{ ok: true \};/);
  assert.match(helper, /supabase\.rpc\("is_quotable_opportunity", \{ p_opportunity_id: opportunityId \}\)/);
  assert.match(helper, /return quotable === true \? \{ ok: true \} : \{ ok: false/);
});
check("intake action: guard -> Zod -> RPC -> checked error -> revalidate -> redirect", () => {
  const body = block(actions, "createFinanceQuotationIntake");
  const order = [
    'await requireModuleCapability("sales_quotations", "edit");',
    "financeQuotationIntakeSchema.safeParse(",
    "quotationRequestSchema.safeParse(",
    'supabase.rpc("create_finance_quotation_intake"',
    "if (error || !data?.quotation_id)",
    "revalidateQuotation(data.quotation_id, data.opportunity_id);",
    "redirect(`/admin/sales/quotations/${data.quotation_id}`);",
  ].map((needle) => { const at = body.indexOf(needle); assert.ok(at >= 0, `missing: ${needle}`); return at; });
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(body, /if \(error\?\.message === "open_opportunity_exists"\)/);
  assert.match(body, /console\.error\("create_finance_quotation_intake failed", \{ code: error\?\.code \?\? null \}\);/);
  assert.doesNotMatch(body, /error\.message \}|message: error\.message/);
});
check("intake header: allowlisted keys only, never customer fields", () => {
  const fn = actions.slice(actions.indexOf("function intakeHeaderPayload"), actions.indexOf("export async function createFinanceQuotationIntake"));
  for (const key of ["valid_until", "currency", "discount", "sst_applicable", "sst_rate", "terms", "notes", "training_service_address"]) assert.match(fn, new RegExp(`\\b${key}:`));
  assert.doesNotMatch(fn, /customer_|billing_address/);
});
check("read actions: guard first, bounded, sanctioned search helper", () => {
  const picks = block(actions, "searchQuotableOpportunities");
  assert.match(picks, /^export async function searchQuotableOpportunities\(term: string\)[^\n]*\n  await requireModuleCapability\("sales_quotations", "edit"\);/);
  assert.match(picks, /p_limit: 50/);
  const companiesSearch = block(actions, "searchIntakeCompanies");
  assert.match(companiesSearch, /^export async function searchIntakeCompanies\(term: string\)[^\n]*\n  await requireModuleCapability\("sales_quotations", "edit"\);/);
  assert.match(companiesSearch, /buildIlikeOrFilter\(\["company_name", "registration_no"\]/);
  assert.match(companiesSearch, /\.select\("id, company_name, registration_no"\)/);
  assert.match(companiesSearch, /\.limit\(20\)/);
});
check("A-4/N-Q0-1: hand-off reads the opportunity first, counts the linked rows, no database message echoed", () => {
  const body = block(companies, "createCompany");
  assert.ok(body.indexOf('.select("id, lead_metadata_id")') < body.indexOf('from("companies").insert'), "opportunity read before the company insert");
  assert.match(body, /if \(!opp\) return \{ message: "The opportunity was not found or you cannot edit it\. Nothing was created\." \};/);
  assert.match(body, /if \(linkError \|\| \(linkedRows \?\? \[\]\)\.length !== 1\) \{/);
  assert.doesNotMatch(companies, /return \{ message: e\.message \}/);
});
check("R532-2 badge and types", () => {
  assert.match(read(P + "sales/leads/[id]/page.tsx"), /intake_channel === "finance_intake" && <span[^>]*>Finance intake<\/span>/);
  assert.match(read(P + "sales/opportunities/[id]/page.tsx"), /\.select\("intake_channel"\)/);
  assert.match(types, /create_finance_quotation_intake: \{/);
  assert.match(types, /is_quotable_opportunity: \{/);
  assert.match(types, /intake_channel: "sales_manual" \| "finance_intake";/);
});
check("intake form: the email field does not apply the browser's own email rule (N534-1)", () => {
  assert.match(intakeForm, /<input name="email" type="text" inputMode="email"/);
});

const base = { company_name: "New Co", contact_name: "Ali", email: "ali@example.com", phone: "", billing_address: "", title: "Quotation for New Co", override_reason: "" };
const parse = (patch: Record<string, unknown>) => financeQuotationIntakeSchema.safeParse({ ...base, ...patch });
check("schema: valid input passes and the email is trimmed and lower-cased as in the core", () => {
  const r = parse({ email: "  Ali@Example.COM  " });
  assert.ok(r.success);
  assert.equal(r.success && r.data.email, "ali@example.com");
});
check("schema: N534 email parity with ^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$", () => {
  for (const bad of ["ali@example", "ali@@example.com", "a li@example.com", "@example.com", "ali@.com x"]) assert.equal(parse({ email: bad }).success, false, bad);
  for (const good of ["a@b.co", "first.last+tag@sub.example.my"]) assert.equal(parse({ email: good }).success, true, good);
});
check("schema: contact name non-empty after trim, title required, reason 10-500, one company source, a contact method", () => {
  assert.equal(parse({ contact_name: "   " }).success, false);
  assert.equal(parse({ title: "  " }).success, false);
  assert.equal(parse({ override_reason: "too short" }).success, false);
  assert.equal(parse({ override_reason: "Customer asked for a separate quotation" }).success, true);
  assert.equal(parse({ override_reason: "x".repeat(501) }).success, false);
  assert.equal(parse({ company_id: "" , company_name: "" }).success, false);
  assert.equal(parse({ company_id: "eeeeeeee-6000-4000-8000-000000000001" }).success, false);
  assert.equal(parse({ company_id: "eeeeeeee-6000-4000-8000-000000000001", company_name: "" }).success, true);
  assert.equal(parse({ email: "", phone: "" }).success, false);
  assert.equal(parse({ email: "", phone: "0123456789" }).success, true);
});
check("schema: strict - an unknown key is refused", () => {
  assert.equal(parse({ owner_id: "x" }).success, false);
});
check("error mapping: input errors are input messages; forbidden / 42501 never are; anything else is generic", () => {
  const forbidden = quotationRpcErrorMessage({ code: "42501", message: "forbidden" });
  assert.equal(quotationRpcErrorMessage({ code: "42501", message: "permission denied for function x" }), forbidden);
  for (const key of ["invalid_input:customer", "invalid_input:company", "invalid_input:title", "invalid_input:override_reason", "invalid_input:header", "open_opportunity_exists"]) {
    const message = quotationRpcErrorMessage({ code: "P0001", message: key });
    assert.notEqual(message, forbidden, key);
    assert.notEqual(message, QUOTATION_RPC_GENERIC_MESSAGE, key);
  }
  assert.equal(quotationRpcErrorMessage({ code: "XX000", message: "relation sales_opportunities does not exist" }), QUOTATION_RPC_GENERIC_MESSAGE);
});

if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  console.error(`${failures.length} check(s) failed, ${passed} passed.`);
  process.exit(1);
}
console.log(`SF-UX02 Q1 contract: ${passed} checks passed.`);
