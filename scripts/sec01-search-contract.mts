import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

// SEC-01 contract: the eight admin search sites that interpolated raw `q` into a PostgREST `.or()` filter must build it
// with buildIlikeOrFilter over a fixed column allowlist, refuse invalid input without querying (pages) or exporting
// (routes), and never echo raw database errors. Static checks only: no network, no credentials, no Supabase access.
// Optional argv[2] = alternative root, used to prove the contract fails when raw interpolation is put back.

const root = path.resolve(process.argv[2] ?? ".");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const P = "app/admin/(protected)";

type Site = { file: string; columns: string[]; kind: "page" | "export"; audit?: string };
const SITES: Site[] = [
  { file: `${P}/companies/page.tsx`, kind: "page", columns: ["company_name", "company_id", "registration_no", "industry", "person_in_charge"] },
  { file: `${P}/companies/export/route.ts`, kind: "export", audit: "recordCrmAudit", columns: ["company_name", "company_id", "industry"] },
  { file: `${P}/participants/page.tsx`, kind: "page", columns: ["full_name", "participant_id", "ic_passport_no", "company"] },
  { file: `${P}/participants/export/route.ts`, kind: "export", audit: "recordTrainingAudit", columns: ["full_name", "participant_id", "ic_passport_no", "company"] },
  { file: `${P}/trainers/page.tsx`, kind: "page", columns: ["full_name", "trainer_id", "department", "specialisation"] },
  { file: `${P}/trainers/export/route.ts`, kind: "export", audit: "recordTrainingAudit", columns: ["full_name", "trainer_id", "department"] },
  { file: `${P}/assessors/page.tsx`, kind: "page", columns: ["full_name", "organization", "ic_passport_no"] },
  { file: `${P}/users/page.tsx`, kind: "page", columns: ["full_name", "email"] },
];

const checks: Array<[string, boolean]> = [];
const check = (label: string, ok: boolean) => checks.push([label, ok]);

for (const site of SITES) {
  const src = read(site.file);
  const name = site.file.replace(`${P}/`, "");
  check(`${name}: imports buildIlikeOrFilter from lib/search`, /import \{ buildIlikeOrFilter \} from "(\.\.\/)+lib\/search";/.test(src));
  check(`${name}: does not use sanitizeSearchTerm`, !src.includes("sanitizeSearchTerm"));

  const allow = src.match(/const SEARCH_COLUMNS = \[([^\]]*)\] as const;/);
  const declared = allow ? [...allow[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : [];
  check(`${name}: column allowlist is exactly ${site.columns.join(",")}`, JSON.stringify(declared) === JSON.stringify(site.columns));

  const qSource = site.kind === "page" ? "sp.q" : 'p.get("q")';
  check(`${name}: filter is built from ${qSource} over SEARCH_COLUMNS`, src.includes(`buildIlikeOrFilter(SEARCH_COLUMNS, ${qSource})`));
  const orCalls = src.match(/\.or\(/g) ?? [];
  check(`${name}: exactly one .or( call`, orCalls.length === 1);
  check(`${name}: the only .or( call is .or(search.filter) behind search.kind === "ok"`, /if \(search\.kind === "ok"\) query = query\.or\(search\.filter\);/.test(src));
  check(`${name}: no raw q interpolated into a template literal`, !/\$\{\s*(sp\.q|p\.get\("q"\))/.test(src));
  check(`${name}: no raw q passed to .or(`, !/\.or\([^)]*(sp\.q|p\.get\("q"\))/.test(src));
  check(`${name}: no raw database error message returned`, !/error\.message/.test(src));
  const logs = src.match(/console\.error\([^;]*\);/g) ?? [];
  check(`${name}: console.error logs only the error code, never q`, logs.length === 1 && logs.every((l) => /console\.error\("[A-Za-z ]+ failed", \{ code: [a-zA-Z.]+\.code \}\);/.test(l)));

  if (site.kind === "page") {
    check(`${name}: invalid search never runs the list query`, /search\.kind (!==|===) "invalid"/.test(src) && !/await query;/.test(src.replace(/if \(search\.kind !== "invalid"\) \{\s*const result = await query;/, "")));
    check(`${name}: invalid/error state is shown as an alert`, src.includes('{listError && <div className="ta-alert ta-alert-error" role="alert">{listError}</div>}'));
  } else {
    const refuse = src.indexOf('if (search.kind === "invalid") return new NextResponse("Invalid search.", { status: 400 });');
    const listQuery = src.lastIndexOf("let query = supabase");
    const auditCall = src.lastIndexOf(`await ${site.audit}({ action: "export"`);
    check(`${name}: invalid search returns 400 generic before the list query`, refuse > -1 && refuse < listQuery);
    check(`${name}: invalid search returns before the export audit row`, refuse > -1 && auditCall > refuse);
    check(`${name}: export audit is still written before data leaves`, auditCall > -1 && src.includes("if (!audit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });"));
    check(`${name}: query error returns a generic 500`, src.includes('return new NextResponse("Export failed. Please try again.", { status: 500 });'));
  }
}

const users = read(`${P}/users/page.tsx`);
const all = users.match(/Promise\.all\(\[([\s\S]*?)\]\);/);
check("users: no await inside the Promise.all array (CLAUDE.md §5)", Boolean(all) && !/\bawait\b/.test(all![1]));
check("users: invalid search skips the list query inside Promise.all", /search\.kind === "invalid" \? null : query,/.test(users));

const search = read("lib/search.ts");
check("lib/search.ts: sanitizeSearchTerm is unchanged", search.includes('export function sanitizeSearchTerm(value: string): string {\n  return value.replace(/[%_,()]/g, " ").trim();\n}'));
check("lib/search.ts: buildIlikeOrFilter is exported", /export function buildIlikeOrFilter\(/.test(search));

// The ten other sanitizeSearchTerm consumers (11 calls) and the re-export stay exactly as on the baseline (backlog SEC-01-BL1).
const CONSUMERS = [
  `${P}/invoices/page.tsx`, `${P}/marketing/campaigns/page.tsx`, `${P}/marketing/contacts/page.tsx`,
  `${P}/sales/leads/export/route.ts`, `${P}/sales/leads/page.tsx`, `${P}/sales/opportunities/[id]/page.tsx`,
  `${P}/sales/opportunities/actions.ts`, `${P}/sales/opportunities/page.tsx`, `${P}/sales/quotations/page.tsx`,
  `${P}/sales/tasks/page.tsx`, "lib/sales/crm.ts",
];
// Reviewed filter-line changes since the baseline (F551-1 / Website C7). SF-UX02 Q0 (C524-1) removed the opportunity
// contact-name .or() from the quotations page and dropped the opportunity id list from buildQuotationSearchFilter; the
// remaining filter is built from a fixed column list over the sanitised term.
const REVIEWED_FILTER_LINES: Record<string, string[][]> = {
  [`${P}/sales/quotations/page.tsx`]: [["if (term) query = query.or(buildQuotationSearchFilter(term));"]],
};
const base = process.env.SEC01_CONTRACT_BASE ?? "b5f6bf46252c835927a9713ec7524ccf8f2c0839";
for (const file of CONSUMERS) {
  let baseline = "";
  try { baseline = execFileSync("git", ["show", `${base}:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }); } catch { baseline = "<missing>"; }
  // F551-1: freeze the sanitizeSearchTerm call sites (backlog SEC-01-BL1), not whole files, so unrelated edits elsewhere in a consumer do not turn the contract red.
  const lines = (text: string, re: RegExp) => text.split("\n").filter((line) => re.test(line)).map((line) => line.trim());
  const SANITIZE = /sanitizeSearchTerm/;
  const FILTER = /\.or\(|\.ilike\(/;
  const current = read(file);
  const before = lines(baseline, SANITIZE);
  check(`unchanged sanitizeSearchTerm call sites: ${file}`, baseline !== "<missing>" && before.length > 0 && JSON.stringify(before) === JSON.stringify(lines(current, SANITIZE)));
  // F551-1 (Website C7): a new raw .or()/.ilike() interpolation in a consumer must still turn the contract red, so the
  // filter lines are frozen too. The only reviewed exception is listed in REVIEWED_FILTER_LINES with its exact lines.
  const now = JSON.stringify(lines(current, FILTER));
  const allowed = [JSON.stringify(lines(baseline, FILTER)), ...(REVIEWED_FILTER_LINES[file] ?? []).map((set) => JSON.stringify(set))];
  check(`unchanged .or()/.ilike() filter lines: ${file}`, baseline !== "<missing>" && allowed.includes(now));
}

let failed = 0;
for (const [label, ok] of checks) {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
