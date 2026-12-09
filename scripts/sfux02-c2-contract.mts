// SF-UX02 Phase C M-C2 source contract (invoice void: mandatory reason + cancelling user). The runtime proof is the
// Docker suite supabase/tests/sfux02_c0/run_c2.sh (RED/GREEN, legacy B1/B2/W2, rollback cycle, fail-closed, K-01..K-03).
// This contract keeps the migration, its rollback and the application layer from drifting apart:
//  1. migration: md5-guarded; two columns; the reason/actor rule lives on the transition (C-3), not a table CHECK;
//     cancel_invoice_unguarded keeps every existing refusal first and checks the reason last; the wrapper is untouched;
//  2. rollback restores both baseline bodies and keeps the columns (forward-only);
//  3. app: Zod reason mandatory 10..500, no `|| null` (C-4), the D-C-8 dialog, Admin-only for issued, no button once paid.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const MIG = "supabase/migrations/20261210110000_sfux02_c2_invoice_void_reason.sql";
const RBK = "docs/security/crm-rbac/20261210110000_sfux02_c2_invoice_void_reason.rollback.sql";
const EI_PRE = "ea3ecd03a2e7c23719cfa04f2224daa7", CU_PRE = "33c5d03f97c91c6fee7d0bb30ac72cc4", CI = "9d3ea5d5a9ba5f5ceb8a5f683aff5648";
const EI_POST = "0a6ea11584e4068021493a56412662e1", CU_POST = "82810aa0a62b65ed263ecb437ddd9d5d";
let checks = 0;
const ok = (cond: boolean, msg: string) => { assert.ok(cond, msg); checks++; };
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) => s.replace(/--[^\n]*/g, "");
const fnBody = (sql: string, name: string) => sql.match(new RegExp(`CREATE OR REPLACE FUNCTION ${name.replace(/\./g, "\\.")}\\([\\s\\S]*?\\n\\$function\\$\\s*;`))?.[0] ?? "";

// 1. Migration
const mig = strip(read(MIG));
ok(/set local lock_timeout = '15s'/.test(mig), "lock_timeout 15s");
ok(mig.includes(EI_PRE) && mig.includes(CU_PRE), "baseline md5s are preconditions (package A1)");
ok(mig.split(CI).length - 1 >= 2, "cancel_invoice wrapper md5 asserted before and after (unchanged)");
for (const m of [EI_POST, CU_POST]) ok(mig.split(m).length - 1 >= 2, `post md5 ${m.slice(0, 8)} asserted (and accepted on re-run)`);
ok(/add column if not exists cancellation_reason text/.test(mig), "cancellation_reason column, guarded");
ok(/add column if not exists cancelled_by uuid references public\.profiles\(id\)/.test(mig), "cancelled_by column, guarded, FK profiles");
ok(/create index if not exists idx_invoices_cancelled_by/.test(mig), "covering index for the FK (§13)");
ok(!/drop (table|column|function)/i.test(mig), "no DROP in the forward migration");
ok(!/add constraint/i.test(mig) && !/not valid/i.test(mig), "C-3: no NOT VALID table CHECK (R-20: legacy cancelled rows stay writable)");
ok(/invoices_cancel_reason_required/.test(mig), "postcondition refuses a table CHECK");
const ei = fnBody(mig, "app.enforce_invoice_financial_immutability");
ok(/new\.cancellation_reason is distinct from old\.cancellation_reason or new\.cancelled_by is distinct from old\.cancelled_by\)\s*and not \(v_trusted and old\.status <> 'cancelled' and new\.status = 'cancelled'\)/.test(ei), "N-08 / C-5: fields move only in the trusted transition into cancelled");
ok(/old\.status <> 'cancelled' and new\.status = 'cancelled'\s*and \(char_length\(btrim\(coalesce\(new\.cancellation_reason, ''\)\)\) not between 10 and 500 or new\.cancelled_by is null\)/.test(ei), "the transition into cancelled needs a 10..500 reason and the actor");
ok(/invoice_system_fields_require_controlled_path/.test(ei) && /invoice_financial_fields_immutable/.test(ei), "existing immutability rules kept");
const cu = fnBody(mig, "public.cancel_invoice_unguarded");
ok(/SET search_path TO 'pg_catalog', 'public', 'app'/.test(cu) && /SET lock_timeout TO '15s'/.test(cu), "pinned search_path, lock_timeout");
const order = ["not_authorized", "active_toyyibpay_attempt", "invoice_not_found", "already_cancelled", "cannot_cancel_invoice_with_payments", "cancel_issued_requires_admin", "cancellation_reason_required", "set_config('app.invoice_trusted_write'"];
const pos = order.map((k) => cu.indexOf(k));
ok(pos.every((p) => p >= 0) && pos.every((p, i) => i === 0 || p > pos[i - 1]), "existing refusals keep their precedence; the reason is checked last, before the write");
ok(/v_reason text := btrim\(coalesce\(p_reason, ''\)\)/.test(cu) && /char_length\(v_reason\) < 10 or char_length\(v_reason\) > 500/.test(cu), "reason btrim 10..500");
ok(/cancellation_reason = v_reason, cancelled_by = v_actor/.test(cu), "writes the trimmed reason and the actor");
ok(/'reason', v_reason, 'cancelled_by', v_actor/.test(cu), "R-13: audit metadata carries reason and actor");
ok(!/create or replace function public\.cancel_invoice\(/i.test(mig), "the cancel_invoice wrapper is not redefined");
ok(!/grant |revoke /i.test(mig), "no ACL change (R-12)");

// 2. Rollback
const rbk = strip(read(RBK));
ok(rbk.includes(EI_POST) && rbk.includes(CU_POST) && rbk.includes(EI_PRE) && rbk.includes(CU_PRE), "rollback precondition accepts M-C2 or baseline bodies");
ok(!/drop (table|column)/i.test(rbk), "rollback keeps the columns (forward-only)");
const cuBase = fnBody(rbk, "public.cancel_invoice_unguarded");
ok(cuBase.length > 0 && !/cancellation_reason/.test(cuBase) && /SET search_path TO 'public', 'app'/.test(cuBase), "rollback restores the baseline cancel_invoice_unguarded body");
const eiBase = fnBody(rbk, "app.enforce_invoice_financial_immutability");
ok(eiBase.length > 0 && !/cancellation_reason/.test(eiBase), "rollback restores the baseline immutability trigger body");

// 3. Application
const schemas = read("lib/validation/schemas.ts");
const cis = schemas.slice(schemas.indexOf("export const cancelInvoiceSchema"), schemas.indexOf("export type CancelInvoiceInput"));
ok(/reason: z\.string\(\)\.trim\(\)\.min\(10,[^)]*\)\.max\(500,/.test(cis) && !/optional|literal/.test(cis), "Zod: reason mandatory, trimmed, 10..500 (D-C-3)");
const actions = read("app/admin/(protected)/invoices/actions.ts");
const cancel = actions.slice(actions.indexOf("export async function cancelInvoiceAction"), actions.indexOf("export async function", actions.indexOf("export async function cancelInvoiceAction") + 10));
ok(cancel.trimStart().startsWith("export async function cancelInvoiceAction") && /^\s*await requireModuleCapability\("invoices", "edit"\);/m.test(cancel.split("\n")[1]), "guard first (§9)");
ok(cancel.indexOf("cancelInvoiceSchema.safeParse") < cancel.indexOf("createSupabaseServerClient"), "validate before touching the database");
ok(/rpc\("cancel_invoice", \{ p_invoice_id: invoiceId, p_reason: parsed\.data\.reason \}\)/.test(cancel), "C-4: the parsed reason is passed as is (no `|| null`)");
ok(!/reason \|\| null/.test(actions), "C-4: no `|| null` fallback anywhere in invoice actions");
ok(/cancellation_reason_required: "/.test(actions), "readable message for cancellation_reason_required");
ok(cancel.indexOf('hasModuleCapability("invoices", "admin")') > 0 && cancel.indexOf('hasModuleCapability("invoices", "admin")') < cancel.indexOf('rpc("get_active_toyyibpay_attempt"'), "issued needs Invoices Admin before any ToyyibPay call (W2 R1-6 kept)");
const panel = read("app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx");
ok(/<VoidDocumentDialog/.test(panel) && /action=\{cancelInvoiceAction\.bind\(null, invoiceId\)\}/.test(panel) && /documentNumber=\{invoiceNo\}/.test(panel), "D-C-8 dialog with the invoice number typed back");
ok(/status === "draft" \|\| \(status === "issued" && amountPaid === 0 && canAdminInvoices\)\) && \(\s*<Card title="Void">/.test(panel), "void shown for drafts, and for issued unpaid invoices only to Invoices Admin");
ok(!/confirm\("Cancel this invoice/.test(panel) && !/Reason \(optional\)/.test(panel), "the old optional-reason confirm() form is gone");
ok(/\(status === "issued" && amountPaid > 0\) \|\| status === "partially_paid"\) && \(\s*<Card title="Cancellation">[\s\S]{0,200}can no longer be voided\. Paid documents cannot be voided \(Phase D\)/.test(panel), "C4: issued-with-payment / partially paid invoices show the Phase D note, no button");
ok(/fully paid[^<]*Paid documents cannot be voided \(Phase D\)/.test(panel), "C4: paid invoices show the Phase D note, no button");
ok(/This invoice was voided\.\{cancellationReason \?/.test(panel), "the recorded reason is shown on a voided invoice");
const page = read("app/admin/(protected)/invoices/[id]/page.tsx");
ok(/cancellationReason=\{inv\.cancellation_reason \?\? null\}/.test(page), "page passes the stored reason");
const scope = read("lib/auth/edit-scope.ts");
ok(scope.includes('invoice("Cancel draft invoices (issued: Admin)", "cancelInvoiceAction")'), "edit-scope label states the draft/issued split");
const dialog = read("components/admin/VoidDocumentDialog.tsx");
ok(/disabled=\{pending \|\| !reasonOk \|\| !numberOk\}/.test(dialog), "dialog submit needs a valid reason and the typed number");

console.log(`sfux02-c2 contract: ${checks} checks passed`);
