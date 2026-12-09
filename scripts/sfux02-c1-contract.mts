// SF-UX02 Phase C M-C1 source contract (void a sent quotation). The runtime proof is the Docker suite
// supabase/tests/sfux02_c0/run_c1.sh (RED/GREEN, legacy B1/B2/W2, rollback cycle, fail-closed). This contract keeps
// the migration, its rollback and the application layer from drifting apart:
//  1. migration: md5-guarded, sent -> cancelled admitted by both guards only through the new 'void' marker, which
//     never reaches accepted quotations or opportunities; cancelled_by is a lifecycle field; one void RPC;
//  2. rollback restores the two baseline guard bodies and drops only the RPC (column kept, forward-only);
//  3. app: one Server Action, guarded, Zod 10..500 + typed-back number, generic error messages, the D-C-8 dialog,
//     the button only on sent quotations and kept apart from Accept; PDF stamp for cancelled/superseded.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const MIG = "supabase/migrations/20261210100000_sfux02_c1_quotation_void.sql";
const RBK = "docs/security/crm-rbac/20261210100000_sfux02_c1_quotation_void.rollback.sql";
const LC_PRE = "c01b4557414f7e80c974b862e31805bd", RV_PRE = "135756c621a3f329230643a353af9439";
const LC_POST = "491ed0145c49b701152ccaddba9310e1", RV_POST = "2b8eb2d59473c549ee80a0d43ebbd2fc", VQ_POST = "66fbf201c82088f51366fc7993e70571";
let checks = 0;
const ok = (cond: boolean, msg: string) => { assert.ok(cond, msg); checks++; };
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) => s.replace(/--[^\n]*/g, "");
const fnBody = (sql: string, name: string) => sql.match(new RegExp(`CREATE OR REPLACE FUNCTION ${name.replace(/\./g, "\\.")}\\([\\s\\S]*?\\n\\$function\\$;`))?.[0] ?? "";

// 1. Migration
const migRaw = read(MIG), mig = strip(migRaw);
ok(/set local lock_timeout = '15s'/.test(mig), "lock_timeout 15s");
ok(mig.includes(LC_PRE) && mig.includes(RV_PRE), "baseline guard md5s are preconditions (package A1, note 01)");
ok(mig.includes("0bc4b8e949032c1d980bacb6a13b2459") && mig.includes("ae245ef9a7fe8c2f9b2a7aeffefd19ad"), "reject_quotation / mark_quotation_sent md5 preconditions");
for (const m of [LC_POST, RV_POST, VQ_POST]) ok(mig.split(m).length - 1 >= 2, `post md5 ${m.slice(0, 8)} asserted (and accepted on re-run)`);
ok(/add column if not exists cancelled_by uuid references public\.profiles\(id\)/.test(mig), "cancelled_by column, guarded, FK profiles");
ok(/create index if not exists idx_sales_quotations_cancelled_by/.test(mig), "covering index for the FK (§13)");
ok(!/drop (table|column|function)/i.test(mig), "no DROP in the forward migration");
const lc = fnBody(mig, "app.guard_quotation_lifecycle");
ok(/\('sent', 'cancelled'\)/.test(lc) && /\('accepted', 'cancelled'\)/.test(lc), "R3 allowlist has sent->cancelled and keeps accepted->cancelled");
ok(/'cancelled_by', 'is_test'/.test(lc), "cancelled_by is an operational (lifecycle) column");
ok(/new\.cancelled_by is distinct from old\.cancelled_by\)\s*and not \(v_transition and new\.status = 'cancelled'\)/.test(lc), "C-5: cancelled_by moves only in a transition into cancelled");
ok(/old\.status = 'sent' and new\.status = 'cancelled' and new\.cancelled_by is null/.test(lc), "C-5: sent->cancelled must set cancelled_by");
ok(/new\.cancellation_reason, new\.cancelled_by\) > 0/.test(lc), "R2: a new quotation cannot carry cancelled_by");
ok(/'cancellation_reason', new\.cancellation_reason, 'cancelled_by', new\.cancelled_by/.test(lc), "C-8: transition audit carries reason and actor");
const rv = fnBody(mig, "app.guard_sales_revenue_mutation");
ok(/v_transition = 'void' and old\.status = 'sent'/.test(rv), "'void' admits only sent -> cancelled (N-15)");
ok(/not \(new\.status = 'cancelled' and v_transition = 'reverse' and current_user = 'postgres'\)/.test(rv), "accepted quotations still change status only through 'reverse' (I-1, R-02, N-16)");
ok(!/'void'/.test(rv.slice(rv.indexOf("sales_opportunities"))), "'void' never reaches the opportunity branch");
const vq = fnBody(mig, "public.void_quotation");
ok(/SECURITY DEFINER/.test(vq) && /SET search_path TO 'pg_catalog', 'public', 'app'/.test(vq) && /SET lock_timeout TO '15s'/.test(vq), "definer, pinned search_path, lock_timeout");
ok(/app\.can_module\('sales_quotations', 'edit'\)/.test(vq) && /auth\.uid\(\) is null/.test(vq), "guard: sales_quotations edit and an identified caller (D-C-6)");
ok(/char_length\(v_reason\) < 10 or char_length\(v_reason\) > 500/.test(vq) && /btrim/.test(vq), "reason btrim 10..500");
ok(/for update/.test(vq), "row lock");
ok(vq.indexOf("use_void_and_revise") < vq.indexOf("set_config('app.sales_revenue_transition', 'void'"), "accepted refused before the marker is set (N-16)");
ok(/'already_cancelled'/.test(vq) && /invalid_transition/.test(vq), "already_cancelled (N-10) and invalid_transition (R-03, N-02)");
ok(/cancelled_by = auth\.uid\(\)/.test(vq) && /'quotation_cancelled'/.test(vq), "writes cancelled_by and one quotation_cancelled activity");
ok(/set_config\('app\.sales_revenue_transition', '', true\)/.test(vq), "marker cleared after the write");
ok(/alter function public\.void_quotation\(uuid, text\) owner to postgres/.test(mig), "owned by postgres");

// 2. Rollback
const rbk = strip(read(RBK));
ok(rbk.includes(LC_POST) && rbk.includes(RV_POST), "rollback guarded on the M-C1 bodies");
ok(rbk.split(LC_PRE).length - 1 >= 2 && rbk.split(RV_PRE).length - 1 >= 2, "rollback asserts the baseline md5s");
ok(/drop function if exists public\.void_quotation\(uuid, text\)/.test(rbk), "rollback removes the RPC");
ok(!/drop column|drop index|drop table/i.test(rbk), "rollback keeps column and index (forward-only)");
ok(!/\('sent', 'cancelled'\)/.test(fnBody(rbk, "app.guard_quotation_lifecycle")), "rollback lifecycle guard has no sent->cancelled");

// 3. Application
const actions = read("app/admin/(protected)/sales/quotations/actions.ts");
const action = actions.slice(actions.indexOf("export async function voidQuotationAction"), actions.indexOf("\n}\n", actions.indexOf("export async function voidQuotationAction")));
ok(action.length > 0, "voidQuotationAction exists");
const at = (s: string) => action.indexOf(s);
ok(at('requireModuleCapability("sales_quotations", "edit")') > 0, "guard sales_quotations edit");
ok(at("voidQuotationSchema.safeParse") > at("requireModuleCapability"), "Zod after the guard (§9)");
ok(at('rpc("void_quotation"') > at("voidQuotationSchema.safeParse"), "RPC after validation");
ok(at("confirm_number.toUpperCase() !== row.quotation_no") > 0 && at("confirm_number.toUpperCase()") < at('rpc("void_quotation"'), "typed-back number re-checked on the server before the RPC");
ok(at("quotationRpcErrorMessage(error)") > 0 && !/error\.message/.test(action), "generic error mapping, no raw database text (§15)");
ok(at("revalidateQuotation(") > at('rpc("void_quotation"'), "revalidates after success");
const writers: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(join(ROOT, d))) { const p = join(d, n); if (statSync(join(ROOT, p)).isDirectory()) { if (n !== "node_modules" && !n.startsWith(".")) walk(p); } else if (/\.(ts|tsx|js|mts)$/.test(n) && read(p).includes('rpc("void_quotation"')) writers.push(p); } };
walk("app"); walk("lib");
ok(writers.length === 1, `exactly one application caller of void_quotation (found ${writers.length})`);
const schemas = read("lib/validation/schemas.ts");
ok(/voidQuotationSchema = z\.object\(\{\s*reason: z\.string\(\)\.trim\(\)\.min\(10,[^)]*\)\.max\(500,/.test(schemas), "Zod reason trim().min(10).max(500)");
const errors = read("lib/sales/quotation-rpc-errors.js");
for (const k of ["cancellation_reason_required", "already_cancelled", "use_void_and_revise"]) ok(errors.includes(`${k}:`), `message for ${k}`);
const panel = read("app/admin/(protected)/sales/quotations/[id]/QuotationActionsPanel.tsx");
const voidCard = panel.indexOf('<Card title="Void">');
ok(voidCard > 0 && panel.lastIndexOf('{status === "sent" && (', voidCard) > panel.indexOf('<Card title="Revision">'), "Void card only for sent, placed after Revision (apart from Accept, D-C-8)");
ok(panel.indexOf("<VoidDocumentDialog") > voidCard, "void goes through the warning dialog");
const dialog = read("components/admin/VoidDocumentDialog.tsx");
ok(/disabled=\{pending \|\| !reasonOk \|\| !numberOk\}/.test(dialog), "submit disabled until reason valid and number typed (D-C-8)");
ok(/VOID_REASON_MIN = 10/.test(dialog) && /VOID_REASON_MAX = 500/.test(dialog) && /\{reasonLength\}\/\{VOID_REASON_MAX\}/.test(dialog), "reason counter 10..500");
const pdf = read("app/admin/quotation-pdf/[id]/page.tsx");
ok(/data-doc-state=\{docState\}/.test(pdf) && /content:"CANCELLED"/.test(pdf) && /content:"SUPERSEDED"/.test(pdf), "PDF stamp for cancelled/superseded (D-C-9)");

console.log(`sfux02-c1 contract: ${checks} checks passed`);
