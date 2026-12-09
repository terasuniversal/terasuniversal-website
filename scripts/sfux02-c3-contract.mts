// SF-UX02 Phase C wave 2 (C3: M-C3a + M-C3b + UI) source contract. The runtime proof is the Docker suite
// supabase/tests/sfux02_c0/run_c3.sh (RED/GREEN, R-19 pre/post identity, legacy B1/B2/W2, fail-closed, rollback cycle,
// K-01 wave 2 and K-04..K-06). This contract keeps the migrations, the rollback and the application layer from drifting:
//  1. M-C3a: schema only, guarded, one replacement per original, covering indexes;
//  2. M-C3b: md5-guarded; ONE reversal body (the two-argument signature is a thin wrapper, no DROP FUNCTION); the core
//     is never executable by a client; void_and_revise_invoice checks Admin AND Invoices Admin first (C-6); the invoice
//     is voided through cancel_invoice_unguarded (one void implementation); the marker is set only by the transition;
//  3. rollback restores the seven pre-M-C3b bodies, removes the two new functions and keeps the columns;
//  4. app: guard (Invoices Admin + Admin) -> Zod -> RPC -> checked error -> redirect to the quotation; no ToyyibPay call;
//     safe messages for every refusal; the card only for draft / issued unpaid; replacement links and the PDF line.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const MA = "supabase/migrations/20261210120000_sfux02_c3a_invoice_replacement_link.sql";
const MB = "supabase/migrations/20261210130000_sfux02_c3b_void_and_revise.sql";
const RBK = "docs/security/crm-rbac/20261210130000_sfux02_c3b_void_and_revise.rollback.sql";
// Wave 1 bodies replaced by M-C3b (the five Website §391 pins are among the preconditions).
const PRE: Record<string, string> = {
  "app.guard_sales_revenue_mutation()": "2b8eb2d59473c549ee80a0d43ebbd2fc",
  "app.guard_quotation_lifecycle()": "491ed0145c49b701152ccaddba9310e1",
  "app.enforce_invoice_financial_immutability()": "0a6ea11584e4068021493a56412662e1",
  "public.reverse_won_opportunity(uuid,text)": "1231e84c050b4b2cecbc1a896b734719",
  "public.create_quotation_revision(uuid,uuid)": "9c6c204813aa2daf67a7221ce40ee88a",
  "public.accept_quotation_unguarded(uuid)": "884eac7f2a31c698136be2b0a42f527d",
  "public.create_invoice_from_quotation_unguarded(uuid)": "c078c0e7499cd7a905b112e4b62aec01",
};
const POST: Record<string, string> = {
  "app.guard_sales_revenue_mutation()": "8e44cd61066cb9c2c45ec4820b732657",
  "app.guard_quotation_lifecycle()": "2b7131780dc950a5c918e51a7eb31466",
  "app.enforce_invoice_financial_immutability()": "f253080193e9fb90a762d70271e8ddb9",
  "public.reverse_won_opportunity(uuid,text)": "6f4a55a5fdf5cd358d8a6ab39327c23c",
  "public.create_quotation_revision(uuid,uuid)": "0d2867cc77752187055746b34b7aafc4",
  "public.accept_quotation_unguarded(uuid)": "a7ae9008d29216029884d64a4e491ef7",
  "public.create_invoice_from_quotation_unguarded(uuid)": "b5ea704727d1531fcf94daad9c71c9ce",
};
const CORE_POST = "ca0759705ebf6b76f2db65a09674d3ca", VRI_POST = "fba86c4459296b89c509fdb3d9e8c249";
const PINS = ["66fbf201c82088f51366fc7993e70571", "82810aa0a62b65ed263ecb437ddd9d5d"]; // void_quotation (M-C1), cancel_invoice_unguarded (M-C2)

let checks = 0;
const ok = (cond: boolean, msg: string) => { assert.ok(cond, msg); checks++; };
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) => s.replace(/--[^\n]*/g, "");
const fnBody = (sql: string, head: string) => {
  const at = sql.indexOf(`CREATE OR REPLACE FUNCTION ${head}`);
  if (at < 0) return "";
  const end = sql.indexOf("\n$function$;", at);
  return end < 0 ? "" : sql.slice(at, end);
};

// 1. M-C3a
const ma = strip(read(MA));
ok(/add column if not exists replaces_invoice_id uuid references public\.invoices\(id\)/.test(ma), "replaces_invoice_id, guarded, FK invoices");
ok(/add column if not exists void_and_revise_invoice_id uuid references public\.invoices\(id\)/.test(ma), "void_and_revise_invoice_id marker, guarded, FK invoices");
ok(/create unique index if not exists uq_invoices_replaces_invoice_id[\s\S]{0,120}where replaces_invoice_id is not null/.test(ma), "one replacement per original (partial unique index, also covers the FK)");
ok(/create index if not exists idx_sales_quotations_void_and_revise_invoice_id/.test(ma), "covering index for the marker FK (§13)");
ok(!/create or replace function|drop (table|column|function)|grant |revoke /i.test(ma), "M-C3a is schema only: no function, no DROP, no ACL change");

// 2. M-C3b
const mb = strip(read(MB));
ok(/set local lock_timeout = '15s'/.test(mb), "lock_timeout 15s");
for (const [fn, md5] of Object.entries(PRE)) ok(mb.includes(md5) && mb.split(POST[fn]).length - 1 >= 2, `${fn}: wave 1 precondition and post md5 (pre + post block)`);
for (const pin of PINS) ok(mb.split(pin).length - 1 >= 2, `pin ${pin.slice(0, 8)} asserted before and after`);
ok(mb.split(CORE_POST).length - 1 >= 2 && mb.split(VRI_POST).length - 1 >= 2, "new functions: post md5 accepted on re-run and asserted after");
ok(/c3b_precondition_failed: M-C3a columns missing/.test(mb) && /c3b_precondition_failed: M-C3a columns already hold values/.test(mb), "fail-closed on a missing or already-used M-C3a column");
ok(!/drop (table|column|function)/i.test(mb), "no DROP in the forward migration (the reversal keeps one body, D-C-1)");
const wrap = fnBody(mb, "public.reverse_won_opportunity(p_opportunity_id uuid, p_reason text)\n");
ok(/perform public\.reverse_won_opportunity\(p_opportunity_id, p_reason, 'reverse', null::uuid\);\s*end;$/.test(wrap.trim()) && wrap.split("\n").length < 14, "the two-argument reversal is a thin wrapper of the core (C-2)");
const core = fnBody(mb, "public.reverse_won_opportunity(p_opportunity_id uuid, p_reason text, p_mode text, p_invoice_id uuid)");
ok(/SECURITY DEFINER/.test(core) && /SET lock_timeout TO '15s'/.test(core), "core: security definer, lock_timeout");
ok(core.indexOf("invalid_reversal_mode'") > 0 && core.indexOf("invalid_reversal_mode_invoice") > 0 && core.indexOf("invalid_reversal_mode") < core.indexOf("app.is_admin()"), "N-11 / C-1: mode and invoice agreement checked first");
ok(/perform public\.cancel_invoice_unguarded\(p_invoice_id, v_reason\)/.test(core), "the invoice is voided through the one void implementation (reason + actor)");
ok(/set_config\('app\.sales_revenue_transition', 'void_and_revise', true\)/.test(core), "the quotation transition is marked void_and_revise (transaction-local)");
ok(/void_and_revise_invoice_id = p_invoice_id/.test(core) && /cancelled_by = auth\.uid\(\)/.test(core), "marker and actor written by the transition");
for (const code of ["payment_dependency_exists", "invoice_dependency_exists", "training_handoff_dependency_exists", "registration_dependency_exists", "active_toyyibpay_attempt", "invoice_opportunity_mismatch", "invoice_quotation_mismatch"])
  ok(core.includes(code), `core refuses with ${code}`);
const vri = fnBody(mb, "public.void_and_revise_invoice(p_invoice_id uuid, p_reason text)");
const guardAt = vri.indexOf("app.can_module('invoices', 'admin')");
ok(/SECURITY DEFINER/.test(vri) && guardAt > 0 && /auth\.uid\(\) is null or not app\.is_admin\(\) or not app\.can_module\('invoices', 'admin'\)/.test(vri), "C-6: Admin AND Invoices Admin, checked first");
ok(guardAt < vri.indexOf("from public.invoices") && guardAt < vri.indexOf("perform public.reverse_won_opportunity"), "the guard precedes every read and the core call");
ok(mb.includes("revoke all on function public.reverse_won_opportunity(uuid, text, text, uuid) from public, anon, authenticated, service_role;"), "R-18: the core is executable by no client role");
ok(mb.includes("revoke all on function public.void_and_revise_invoice(uuid, text) from public, anon, service_role;") && mb.includes("grant execute on function public.void_and_revise_invoice(uuid, text) to authenticated;"), "void_and_revise_invoice: authenticated only");
ok(!/grant[^;]*reverse_won_opportunity/i.test(mb), "no grant on either reversal signature (it stays postgres-only, M-S7)");
const gql = fnBody(mb, "app.guard_quotation_lifecycle()");
ok(/current_setting\('app\.sales_revenue_transition', true\) = 'void_and_revise'/.test(gql), "C-7: the marker moves only under the void_and_revise transition");
const ei = fnBody(mb, "app.enforce_invoice_financial_immutability()");
ok(/new\.replaces_invoice_id is distinct from old\.replaces_invoice_id/.test(ei), "replaces_invoice_id is an immutable financial field");
const cifq = fnBody(mb, "public.create_invoice_from_quotation_unguarded(p_quotation_id uuid)");
ok(/replaces_invoice_id/.test(cifq), "the replacement invoice records which invoice it replaces (R-09)");
const cqr = fnBody(mb, "public.create_quotation_revision(p_source_quotation_id uuid, p_request_id uuid)");
ok(/quotation_revision_exists/.test(cqr), "K-04: one revision per void & revise quotation");

// 3. Rollback
const rbk = strip(read(RBK));
for (const [fn, md5] of Object.entries(PRE)) ok(rbk.includes(md5) && rbk.includes(POST[fn]), `rollback: ${fn} accepted as M-C3b or wave 1, restored to wave 1`);
ok(/drop function if exists public\.void_and_revise_invoice\(uuid, text\);/.test(rbk) && /drop function if exists public\.reverse_won_opportunity\(uuid, text, text, uuid\);/.test(rbk), "rollback removes the two functions M-C3b added");
ok(!/drop (table|column)/i.test(rbk), "rollback keeps the M-C3a columns (forward-only)");
ok(/c3b_rollback_precondition_failed/.test(rbk) && /c3b_rollback_postcondition_failed/.test(rbk), "rollback is md5-guarded both ways");
ok(/m\.void_and_revise_invoice_id is not null\s+and o\.stage = 'won'\s+and not exists \(select 1 from public\.sales_quotations a where a\.opportunity_id = m\.opportunity_id and a\.status = 'accepted'\)/.test(rbk) && /v_stranded > 0 and coalesce\(current_setting\('app\.c3b_rollback_allow_stranded', true\), ''\) <> 'owner_approved'/.test(rbk) && rbk.indexOf("v_stranded > 0") < rbk.indexOf("CREATE OR REPLACE FUNCTION"), "RB-1: rollback refused, before any change, while a won opportunity waits for its void & revise revision (Owner override only)");

// 4. Application
const actions = read("app/admin/(protected)/invoices/actions.ts");
const at = actions.indexOf("export async function voidAndReviseInvoiceAction");
const act = actions.slice(at, actions.indexOf("\n}\n", at));
ok(at > 0, "voidAndReviseInvoiceAction exists");
ok(/^\s*const profile = await requireModuleCapability\("invoices", "admin"\);\n\s*if \(!isAdmin\(profile\.role\)\)/m.test(act), "guard first: Invoices Admin, then the Admin role (C-6, §9)");
ok(act.indexOf("cancelInvoiceSchema.safeParse") > 0 && act.indexOf("cancelInvoiceSchema.safeParse") < act.indexOf("createSupabaseServerClient"), "Zod (reason 10..500, one schema) before touching the database");
ok(/const \{ error \} = await supabase\.rpc\("void_and_revise_invoice", \{ p_invoice_id: invoiceId, p_reason: parsed\.data\.reason \}\);\n\s*if \(error\) return \{ message: rpcMessage\(error\) \};/.test(act), "one RPC, error checked, safe message");
ok(!/toyyibpay|inactivateBill|assessBillClosure/i.test(act.replace(/\/\*\*[\s\S]*?\*\//g, "")), "no ToyyibPay call: an open link makes the function refuse (AC-6)");
ok(/redirect\(`\/admin\/sales\/quotations\/\$\{existing\.quotation_id\}`\)/.test(act), "D3: after success the user is taken to the quotation");
for (const code of ["payment_dependency_exists", "training_handoff_dependency_exists", "registration_dependency_exists", "active_toyyibpay_attempt", "not_authorized", "invoice_dependency_exists", "invalid_transition"])
  ok(new RegExp(`\\n  ${code}: "`).test(actions), `safe message for ${code}`);
ok(!actions.slice(actions.indexOf("const RPC_ERROR_MESSAGES"), actions.indexOf("};", actions.indexOf("const RPC_ERROR_MESSAGES"))).match(/sales_quotations|invoices_|uq_|_fkey|_check/), "messages name no table or constraint (§15)");
const panel = read("app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx");
ok(/\{canVoidAndRevise && \(status === "draft" \|\| \(status === "issued" && amountPaid === 0\)\) && \(\s*<Card title="Void & revise">/.test(panel), "card only for draft or issued unpaid, only with canVoidAndRevise");
ok(/action=\{voidAndReviseInvoiceAction\.bind\(null, invoiceId\)\}/.test(panel) && /label="Void & revise"/.test(panel), "D-C-8 dialog bound to the action");
ok(/latestToyyibpayAttempt\?\.status === "pending" \? \(\s*<div className="ta-alert ta-alert-warning"[^>]*>\s*A ToyyibPay payment link is open/.test(panel), "an open payment link shows a note instead of the button");
ok(panel.indexOf('<Card title="Void & revise">') > panel.indexOf('<Card title="Void">'), "kept apart from Issue, below Void");
const page = read("app/admin/(protected)/invoices/[id]/page.tsx");
ok(/const canVoidAndRevise = canAdminInvoices && isAdmin\(profile\.role\);/.test(page) && /canVoidAndRevise=\{canVoidAndRevise\}/.test(page), "page: Admin AND Invoices Admin, the same rule as the function");
ok(/<span>Replaces<\/span>/.test(page) && /<span>Replaced by<\/span>/.test(page) && /\.eq\("replaces_invoice_id", id\)/.test(page), "D3: Replaces / Replaced by links on both invoices");
ok(/if \(replacesError\) readFailed/.test(page) && /if \(replacedByError\) readFailed/.test(page), "both link reads check their error");
const pdf = read("app/admin/invoice-pdf/[id]/page.tsx");
ok(/\{replacesNo && <div className="inv-pdf-replaces-reference">Replaces Invoice No\. \{replacesNo\}/.test(pdf) && /if \(replacesError\) readFailed/.test(pdf), "D3: the replacement invoice PDF names the original number");
ok(/\{ label: "Quotation Ref\.", value: quotation\?\.quotation_no \?\? "—" \}\]\} \/>\n/.test(pdf), "the B2 golden header line is unchanged (a separate reference line is added below it)");
const qpanel = read("app/admin/(protected)/sales/quotations/[id]/QuotationActionsPanel.tsx");
ok(/\{status === "cancelled" && voidedForRevision && \(\s*<Card title="Revision">\s*<form action=\{revisionAction\}/.test(qpanel), "D3: Create Revision offered on a quotation voided for revision");
ok(/\{canReviseAfterVoid && \(\s*<button type="submit"/.test(qpanel), "the button only while no later revision exists");
const qpage = read("app/admin/(protected)/sales/quotations/[id]/page.tsx");
ok(/const voidedForRevision = q\.status === "cancelled" && Boolean\(q\.void_and_revise_invoice_id\);/.test(qpage) && /!chain\.some\(\(row\) => row\.revision_no > q\.revision_no\)/.test(qpage), "quotation page derives both flags from the marker and the chain");
const errs = read("lib/sales/quotation-rpc-errors.js");
ok(/quotation_revision_exists: "/.test(errs), "safe message for quotation_revision_exists");
const access = read("lib/auth/rbac.ts");
ok(!/void_and_revise|voidAndRevise/.test(access), "C6: no new module or MODULE_ACCESS entry");

console.log(`sfux02-c3 contract: ${checks} checks passed.`);
