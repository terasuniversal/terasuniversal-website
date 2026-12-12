// SF-UX02 Phase C M-C0 source contract (BL-SFUX02-OPP-RLS). The runtime proof is the Docker suite
// supabase/tests/sfux02_c0/run.sh (RED/GREEN, rollback cycle, fail-closed) and conc.sh (K-07, K-08).
// This contract keeps the two halves of the fix from drifting apart:
//  1. the migration narrows sales_opportunities_update to sales_opportunities:edit only, in place, guarded, and its
//     rollback restores the RBAC M-04 expression exactly;
//  2. every application write to sales_opportunities sits in an exported function that requires
//     sales_opportunities:edit before it runs, so dropping the sales_quotations branch removes no legitimate flow.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const MIG = "supabase/migrations/20261210090000_sfux02_c0_opportunity_update_rls.sql";
const RBK = "docs/security/crm-rbac/20261210090000_sfux02_c0_opportunity_update_rls.rollback.sql";
const M04 = "supabase/migrations/20261201120000_rbac_m04_sales_finance_policies.sql";
const PRE_MD5 = "70527913ba9b5ec53f96b9ff69e5da94";
const POST_MD5 = "bdf40f1e9fef9aae4e769d43df2a1af5";
let checks = 0;
const ok = (cond: boolean, msg: string) => { assert.ok(cond, msg); checks++; };
const strip = (s: string) => s.replace(/--[^\n]*/g, "");

// 1. Migration and rollback
const mig = strip(readFileSync(join(ROOT, MIG), "utf8"));
const rbk = strip(readFileSync(join(ROOT, RBK), "utf8"));
const m04 = readFileSync(join(ROOT, M04), "utf8");
const alterMig = mig.match(/alter policy sales_opportunities_update on public\.sales_opportunities[\s\S]*?;/i)?.[0] ?? "";
ok(alterMig !== "", "M-C0 alters the policy in place (N-20)");
ok(!/drop policy|create policy/i.test(mig), "M-C0 has no DROP/CREATE POLICY (N-20)");
ok(!alterMig.includes("sales_quotations"), "M-C0 expression no longer admits sales_quotations:edit");
ok((alterMig.match(/app\.can_module\('sales_opportunities'::text, 'edit'::text\)/g) ?? []).length === 2, "USING and WITH CHECK both require sales_opportunities:edit");
ok((alterMig.match(/stage <> ALL \(ARRAY\['won'::text, 'cancelled'::text\]\)/g) ?? []).length === 2, "won/cancelled exclusion kept in USING and WITH CHECK");
ok(/set local lock_timeout = '15s'/.test(mig), "lock_timeout 15s (N-21)");
ok(mig.includes(PRE_MD5) && mig.split(POST_MD5).length - 1 >= 3, "pre md5 and post md5 asserted (N-22)");
ok(/cmd in \('UPDATE', 'ALL'\)/.test(mig) && /v_n <> 1/.test(mig), "exactly one UPDATE/ALL policy asserted (N-22)");
ok(/relrowsecurity/.test(mig), "RLS-enabled asserted");
const m04Using = m04.match(/create policy sales_opportunities_update[\s\S]*?using \(([\s\S]*?)\)\n\s*with check/i)?.[1] ?? "";
const alterRbk = rbk.match(/alter policy sales_opportunities_update on public\.sales_opportunities[\s\S]*?;/i)?.[0] ?? "";
ok(m04Using !== "" && alterRbk.includes(m04Using), "rollback restores the M-04 USING expression verbatim");
ok(rbk.includes(POST_MD5) && rbk.split(PRE_MD5).length - 1 >= 3, "rollback guarded on M-C0 md5 and asserts the M-04 md5");

// 2. Application writers of sales_opportunities
const files: string[] = [];
const walk = (d: string) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== "node_modules" && !n.startsWith(".")) walk(p); }
    else if (/\.(ts|tsx|js|mjs)$/.test(n)) files.push(p);
  }
};
for (const d of ["app", "lib", "components"]) walk(join(ROOT, d));
const WRITE = /\.from\(\s*["']sales_opportunities["']\s*\)\s*\.(update|insert|upsert|delete)\(/g;
const GUARD = /require(ModuleCapability|ModuleAccess)\(\s*["']sales_opportunities["']\s*,\s*["']edit["']\s*\)/;
let writers = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  if (!WRITE.test(src)) continue;
  WRITE.lastIndex = 0;
  const chunks = src.split(/(?=export async function )/);
  for (const c of chunks) {
    const m = [...c.matchAll(WRITE)];
    if (m.length === 0) continue;
    for (const w of m) {
      writers++;
      const before = c.slice(0, w.index);
      ok(GUARD.test(before), `${f.slice(ROOT.length + 1)}: ${w[1]} of sales_opportunities without a prior sales_opportunities:edit guard`);
    }
  }
}
// SF-UX02 ONB-1: linkCompany and the createCompany hand-off now write through link_opportunity_company /
// create_company_and_link_opportunity, so 3 direct writers remain (opportunities/actions.ts x3).
ok(writers === 3, `expected the 3 known application writers (opportunities/actions.ts x3), found ${writers}`);
// §390 nit: TO authenticated / PERMISSIVE asserted in both pre- and post-blocks of migration and rollback
for (const [n, s] of [["migration", mig], ["rollback", rbk]] as const) ok((s.match(/roles = '\{authenticated\}'::name\[\]/g) ?? []).length === 2, `${n}: roles = {authenticated} asserted before and after`);
console.log(`sfux02-c0 contract: ${checks} checks passed`);
