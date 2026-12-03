import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// SF-FT02 W2 authorization contract (static; no database). The app-layer guard and the database gate must agree for
// every W2 write path (CLAUDE.md sections 6 and 8):
//   1. the four quotation RPCs (W2-M1) are gated by app.can_module('sales_quotations','edit') as their first check,
//      are executable by `authenticated` only, and each calling Server Action guards with the same capability first;
//   2. no application file writes sales_quotations / sales_quotation_items directly any more (replaces the two
//      per-file "is covered" checks that sales-finance-rpc-authorization-contract.mts drops now that no app file
//      touches sales_quotation_items: an absent writer is stronger than a covered one);
//   3. R1-6 (W2-M4): cancelling a non-draft invoice needs invoices=admin both in cancel_invoice_unguarded (after the row
//      lock) and in cancelInvoiceAction (before any ToyyibPay step); the public wrapper and grants are not re-created.
// Runtime proof of the same rules: supabase/tests/crm_rbac/68_sfft02_w2.sql (Docker, P and S lineages).

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
let passed = 0, failures = 0;
function check(name: string, fn: () => void) {
  try { fn(); passed += 1; } catch (e) { failures += 1; console.error(`FAIL ${name}\n  ${(e as Error).message.split("\n")[0]}`); }
}
const stripSql = (s: string) => s.replace(/--[^\n]*/g, "");
const m1 = stripSql(read("supabase/migrations/20261203100000_w2_m1_quotation_atomic_rpcs.sql"));
const m4 = stripSql(read("supabase/migrations/20261203130000_w2_m4_invoice_cancel_issued_admin.sql"));
const actions = read("app/admin/(protected)/sales/quotations/actions.ts");
const invoiceActions = read("app/admin/(protected)/invoices/actions.ts");

const RPCS: [string, string, string][] = [
  ["create_quotation_with_items", "uuid, jsonb, jsonb, uuid", "createQuotation"],
  ["replace_quotation_draft", "uuid, jsonb, jsonb, timestamptz", "updateQuotationDraft"],
  ["create_quotation_revision", "uuid, uuid", "createRevision"],
  ["mark_quotation_sent", "uuid", "markQuotationSent"],
];
function fnBody(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, `${name} defined`);
  const begin = sql.indexOf("begin", start);
  const end = sql.indexOf("\n$$;", begin);
  assert.ok(begin > start && end > begin, `${name} body`);
  return sql.slice(start, end);
}
function actionBody(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `${name} exported`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

for (const [rpc, args, action] of RPCS) {
  check(`${rpc}: SECURITY DEFINER, search_path pinned, module gate is the first statement`, () => {
    const body = fnBody(m1, rpc);
    assert.match(body, /security definer/i);
    assert.ok(body.includes("\nset search_path = pg_catalog, public, app\n"), "search_path pinned like accept_quotation");
    const afterBegin = body.slice(body.indexOf("begin") + "begin".length).trimStart();
    assert.ok(afterBegin.startsWith("if not app.can_module('sales_quotations', 'edit') then\n    raise exception 'forbidden' using errcode = '42501';"), afterBegin.slice(0, 120));
  });
  check(`${rpc}: executable by authenticated only`, () => {
    assert.ok(m1.includes(`revoke all on function public.${rpc}(${args}) from public, anon, authenticated, service_role;`));
    assert.ok(m1.includes(`grant execute on function public.${rpc}(${args}) to authenticated;`));
    assert.equal((m1.match(new RegExp(`grant [^;]*public\\.${rpc}\\(`, "g")) || []).length, 1, "exactly one grant");
  });
  check(`${action}: guards with sales_quotations=edit before validating or calling ${rpc}`, () => {
    const body = actionBody(actions, action);
    const guard = body.indexOf('await requireModuleCapability("sales_quotations", "edit");');
    // createRevision reaches its RPC through lib/sales/quotation-revision.ts (one call, checked there and below).
    const call = rpc === "create_quotation_revision" ? body.indexOf("runQuotationRevision(supabase, {") : body.indexOf(`supabase.rpc("${rpc}"`);
    const parse = body.search(/safeParse\(/);
    assert.ok(guard > 0 && call > guard && (parse < 0 || parse > guard), `${action}: guard ${guard}, parse ${parse}, rpc ${call}`);
  });
}

check("the revision helper calls only create_quotation_revision", () => {
  const helper = read("lib/sales/quotation-revision.ts");
  assert.deepEqual([...helper.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]), ["create_quotation_revision"]);
});
check("no application file writes quotations or their items directly (only through the gated RPCs)", () => {
  const files: string[] = [];
  const walk = (dir: string) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) { if (n !== "node_modules" && !n.startsWith(".")) walk(p); } else if (/\.(ts|tsx|js|mjs)$/.test(n)) files.push(p); } };
  walk("app"); walk("lib");
  const writers = files.filter((f) => /from\("sales_quotation(s|_items)"\)\s*\.(insert|update|upsert|delete)\(/.test(read(f)));
  assert.deepEqual(writers, []);
});

check("R1-6: cancel_invoice_unguarded requires invoices=admin for a non-draft invoice after the row lock", () => {
  const start = m4.indexOf("CREATE OR REPLACE FUNCTION public.cancel_invoice_unguarded(p_invoice_id uuid, p_reason text)");
  const body = m4.slice(start, m4.indexOf("$function$;", start));
  assert.ok(start >= 0 && body.length > 0, "cancel_invoice_unguarded defined");
  const lock = body.indexOf("select * into v_invoice from public.invoices where id = p_invoice_id for update;");
  const gate = body.indexOf("if v_invoice.status <> 'draft' and not app.can_module('invoices', 'admin') then\n    raise exception 'cancel_issued_requires_admin' using errcode = 'P0001';");
  assert.ok(lock > 0 && gate > lock, `lock ${lock}, gate ${gate}`);
});
check("R1-6: M4 re-creates neither the public wrapper nor any grant", () => {
  assert.doesNotMatch(m4, /create or replace function public\.cancel_invoice\(/);
  assert.doesNotMatch(m4, /\bgrant\b/i);
});
check("R1-6: cancelInvoiceAction checks invoices=admin for a non-draft invoice before any ToyyibPay step", () => {
  const body = actionBody(invoiceActions, "cancelInvoiceAction");
  const admin = body.indexOf('if (existing.status !== "draft" && !(await hasModuleCapability("invoices", "admin"))) {');
  const toyyibpay = body.indexOf('supabase.rpc("get_active_toyyibpay_attempt"');
  assert.ok(admin > 0 && toyyibpay > admin, `admin ${admin}, toyyibpay ${toyyibpay}`);
  assert.ok(body.indexOf('await requireModuleCapability("invoices", "edit");') < admin, "the edit guard still comes first");
});

// S2 (Website §91 item 6): the create page renders nothing and reads nothing before the same capability gate as
// createQuotation. The mutants below (gate removed, gate weakened to view, gate moved after the first read) must fail
// the rule, so the check is shown to catch them, not only to pass on today's file.
const newPage = read("app/admin/(protected)/sales/quotations/new/page.tsx");
function newPageGuardedFirst(src: string): boolean {
  const start = src.indexOf("export default async function NewQuotationPage(");
  if (start < 0) return false;
  const body = src.slice(start);
  const guard = body.indexOf('await requireModuleCapability("sales_quotations", "edit");');
  const firstRead = Math.min(...["await searchParams", "createSupabaseServerClient(", "supabase.from(", "return ("]
    .map((s) => body.indexOf(s)).filter((i) => i >= 0));
  return guard > 0 && Number.isFinite(firstRead) && guard < firstRead;
}
check("S2: new/page.tsx gates on sales_quotations=edit before reading params, data or rendering", () => {
  assert.ok(newPageGuardedFirst(newPage));
});
check("S2: the new/page.tsx rule kills its mutants (gate removed, weakened to view, moved after the first read)", () => {
  const gate = '  await requireModuleCapability("sales_quotations", "edit");\n';
  assert.ok(newPage.includes(gate), "gate line present");
  const removed = newPage.replace(gate, "");
  const weakened = newPage.replace(gate, '  await requireModuleCapability("sales_quotations", "view");\n');
  const moved = newPage.replace(gate, "").replace("  const supabase = await createSupabaseServerClient();\n",
    "  const supabase = await createSupabaseServerClient();\n" + gate);
  for (const [name, src] of [["removed", removed], ["weakened", weakened], ["moved", moved]] as const) {
    assert.ok(src !== newPage, `${name} mutant differs`);
    assert.equal(newPageGuardedFirst(src), false, `${name} mutant survived`);
  }
});

if (failures) { console.error(`\n${failures} check(s) failed, ${passed} passed.`); process.exit(1); }
console.log(`${passed} check(s) passed.`);
