// SF-UX02 D1 Release 1 (sponsorship commitments) application contract. The database proof is the Docker suite
// supabase/tests/sfux02_d1/ (RED/GREEN D1-T1..T30, rollback, concurrency, I-1 regression). This contract pins the
// application layer, statically and with the real helpers:
//  - module wiring: catalog key, Sales presets, nav entry, MODULE_ACCESS-equivalent guards on every page and action;
//  - every exported Server Action: guard first, Zod parse before the RPC, error checked, no direct table write;
//  - cancel and the M-D1d exemption need the Admin role in the action (the RPCs re-check it);
//  - invoices.sponsorship_snapshot reader: v1 / v0 / NULL / invalid, and the printed lines carry no amount;
//  - the invoice layout is byte-for-byte the same when there is no sponsorship section (pre-D1 and v0 invoices);
//  - error mapping never echoes database text;
//  - HOLD-1 (b'): no sponsored payment terms anywhere in the application code.
// typecheck + build are the tsc / next build results, not this file.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { register } from "node:module";

const loader = `export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\\.(?:c|m)?[jt]s$/.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    throw error;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`, import.meta.url);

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

const sponsorships = await import("../lib/sales/sponsorships.ts");
const layout = await import("../lib/documents/invoice-layout.ts");
const rbac = await import("../lib/auth/rbac.ts");
const { NAV } = await import("../lib/admin-nav.ts");
const schemas = await import("../lib/validation/schemas.ts");

const actions = read(P + "sponsorships/actions.ts");

// ---- module wiring
check("catalog has sponsorships in Sales at Editor", () => {
  assert.match(read("lib/auth/rbac.ts"), /\["sponsorships", "Sponsorships", "Sales", "editor"\],/);
  assert.ok(JSON.stringify(rbac.MODULE_CATALOG).includes("\"sponsorships\""));
  assert.ok((rbac.SALES_MODULE_KEYS as readonly string[]).includes("sponsorships"));
});
check("Sales and Finance presets grant Sponsorships edit (new assignments only)", () => {
  for (const preset of [rbac.SALES_STAFF_PRESET, rbac.FINANCE_STAFF_PRESET]) {
    assert.ok((preset.modules as readonly { moduleKey: string; accessLevel: string }[]).some((g) => g.moduleKey === "sponsorships" && g.accessLevel === "edit"));
  }
});
check("nav entry in the Sales group", () => {
  const sales = NAV.find((group: { items: { key: string }[] }) => group.items.some((item) => item.key === "invoices"));
  assert.ok(sales?.items.some((item: { key: string; href: string }) => item.key === "sponsorships" && item.href === "/admin/sponsorships"));
});
check("pages guard Sponsorships before reading", () => {
  assert.match(read(P + "sponsorships/page.tsx"), /await requireRole\("editor"\);\s*await requireModuleAccess\("sponsorships"\);/);
  assert.match(read(P + "sponsorships/[id]/page.tsx"), /await requireRole\("editor"\);\s*await requireModuleAccess\("sponsorships"\);/);
  assert.match(read(P + "sponsorships/new/page.tsx"), /await requireModuleCapability\("sponsorships", "edit"\);/);
});

// ---- Server Actions: guard -> Zod -> RPC -> error -> revalidate
const ACTIONS: [string, RegExp, string | null][] = [
  ["searchSponsorCompanies", /requireModuleCapability\("sponsorships", "edit"\)/, null],
  ["createSponsorshipCommitment", /requireModuleCapability\("sponsorships", "edit"\)/, "create_sponsorship_commitment"],
  ["updateSponsorshipCommitment", /requireModuleCapability\("sponsorships", "edit"\)/, "update_sponsorship_commitment"],
  ["updateSponsorshipNotes", /requireModuleCapability\("sponsorships", "edit"\)/, "update_sponsorship_commitment"],
  ["closeSponsorshipCommitment", /requireModuleCapability\("sponsorships", "edit"\)/, "close_sponsorship_commitment"],
  ["cancelSponsorshipCommitment", /requireModuleCapability\("sponsorships", "edit"\)/, "cancel_sponsorship_commitment"],
  ["linkSponsorshipToQuotation", /requireModuleCapability\("sponsorships", "edit"\)/, "link_commitment_to_quotation"],
  ["unlinkSponsorshipFromQuotation", /requireModuleCapability\("sponsorships", "edit"\)/, "unlink_commitment_from_quotation"],
  ["grantOperationalExemption", /requireModuleCapability\("sponsorships", "edit"\)/, "grant_operational_exemption"],
  ["revokeOperationalExemption", /requireModuleCapability\("sponsorships", "edit"\)/, "revoke_operational_exemption"],
];
check("readCommitmentForm parses with the commitment schema", () => assert.match(actions, /function readCommitmentForm\(formData: FormData\) \{\s*return sponsorshipCommitmentSchema\.safeParse\(/));
check("every exported function is listed here", () => {
  const exported = [...actions.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]).sort();
  assert.deepEqual(exported, ACTIONS.map(([name]) => name).sort());
});
for (const [name, guard, rpc] of ACTIONS) {
  check(`${name}: guard is the first statement`, () => {
    const body = block(actions, name);
    const firstStatement = body.slice(body.indexOf("{") + 1).trim().split("\n")[0];
    assert.match(firstStatement, guard);
  });
  if (!rpc) continue;
  check(`${name}: Zod parse, then ${rpc}, then error check and revalidate`, () => {
    const body = block(actions, name);
    // create/update parse through readCommitmentForm (sponsorshipCommitmentSchema.safeParse) before the RPC.
    const parse = body.includes("readCommitmentForm(formData)") ? body.indexOf("readCommitmentForm(formData)") : body.indexOf(".safeParse(");
    const call = body.indexOf(`rpc("${rpc}"`);
    const err = body.indexOf("if (error) return failed(");
    const reval = body.search(/revalidate(Path|Commitment)\(/);
    assert.ok(parse > 0 && call > parse && err > call && reval > err, `order parse ${parse} rpc ${call} error ${err} revalidate ${reval}`);
  });
}
check("Admin role checked in the action for cancel and exemptions", () => {
  for (const name of ["cancelSponsorshipCommitment", "grantOperationalExemption", "revokeOperationalExemption"]) {
    assert.match(block(actions, name), /if \(!isAdmin\(profile\.role\)\) return \{ message: ADMIN_ONLY \};/);
  }
});
// N-7 static check (Owner GO a37d5dd5): the exact guard set of every exported action, as its leading statements. Link and
// unlink also need Quotations view (N-9, same rule as the RPCs); cancel and the exemptions also need the Admin role.
const EDIT = 'await requireModuleCapability("sponsorships", "edit");';
const QUOTATIONS = 'await requireModuleAccess("sales_quotations");';
const ADMIN = ['const profile = await requireModuleCapability("sponsorships", "edit");', "if (!isAdmin(profile.role)) return { message: ADMIN_ONLY };"];
const GUARD_SETS: Record<string, string[]> = {
  searchSponsorCompanies: [EDIT],
  createSponsorshipCommitment: [EDIT],
  updateSponsorshipCommitment: [EDIT],
  updateSponsorshipNotes: [EDIT],
  closeSponsorshipCommitment: [EDIT],
  cancelSponsorshipCommitment: ADMIN,
  linkSponsorshipToQuotation: [EDIT, QUOTATIONS],
  unlinkSponsorshipFromQuotation: [EDIT, QUOTATIONS],
  grantOperationalExemption: ADMIN,
  revokeOperationalExemption: ADMIN,
};
check("N-7: the guard set covers every exported action", () => assert.deepEqual(Object.keys(GUARD_SETS).sort(), ACTIONS.map(([name]) => name).sort()));
for (const [name, guards] of Object.entries(GUARD_SETS)) {
  check(`N-7: ${name} guard set is exactly ${guards.length === 2 && guards[1] === QUOTATIONS ? "Sponsorships edit + Quotations view" : guards === ADMIN ? "Sponsorships edit + Admin" : "Sponsorships edit"}`, () => {
    const body = block(actions, name);
    const lines = body.slice(body.indexOf("{") + 1).trim().split("\n").map((line) => line.trim());
    assert.deepEqual(lines.slice(0, guards.length), guards);
    const calls = [...body.matchAll(/\b(requireModuleCapability|requireModuleAccess|requireRole|requireStaff|isAdmin)\(/g)].map((m) => m[1]);
    assert.deepEqual(calls, guards.map((guard) => /\b(requireModuleCapability|requireModuleAccess|requireRole|requireStaff|isAdmin)\(/.exec(guard)![1]));
  });
}
check("no direct write to a D1 table", () => {
  const app = [actions, read(P + "sponsorships/QuotationSponsorshipPanel.tsx"), read(P + "sponsorships/InvoiceSponsorshipCard.tsx")].join("\n");
  assert.doesNotMatch(app, /from\("(sponsorship_commitments|sponsorship_commitment_quotations|invoice_operational_exemptions)"\)\s*\.(insert|update|upsert|delete)/);
});
check("no service-role client", () => assert.doesNotMatch(actions + read("lib/sales/company-search.ts"), /createSupabaseServiceClient/));
check("sponsor search uses the SEC-01 filter builder", () => {
  const search = read("lib/sales/company-search.ts");
  assert.match(search, /buildIlikeOrFilter\(\["company_name"\], raw\)/);
  assert.doesNotMatch(search, /sanitizeSearchTerm|\.ilike\(/);
});

// ---- Zod
check("commitment schema: PO needs a PO kind, others refuse one", () => {
  const base = { commitment_type: "PO", po_kind: "", sponsor_kind: "employer", sponsor_company_id: "", sponsor_name: "Syarikat Contoh", sponsor_registration_no: "", reference_no: "PO-1", issued_date: "", valid_until: "", amount_limit: "", notes: "" };
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse(base).success, false);
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse({ ...base, po_kind: "local_order" }).success, true);
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse({ ...base, commitment_type: "LO", po_kind: "local_order" }).success, false);
});
check("commitment schema: strict, whitespace-only names refused, dates ordered", () => {
  const base = { commitment_type: "LO", po_kind: "", sponsor_kind: "employer", sponsor_company_id: "", sponsor_name: "Syarikat Contoh", sponsor_registration_no: "", reference_no: "LO-1", issued_date: "2026-12-10", valid_until: "2026-12-01", amount_limit: "", notes: "" };
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse(base).success, false);
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse({ ...base, valid_until: "" }).success, true);
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse({ ...base, valid_until: "", sponsor_name: "   " }).success, false);
  assert.equal(schemas.sponsorshipCommitmentSchema.safeParse({ ...base, valid_until: "", is_test: true }).success, false);
});
check("exemption and cancel reasons are 10..500 after trim", () => {
  const ok = { invoice_id: "00000000-0000-4000-8000-000000000001", reason: "Sponsor LO confirmed", reference_no: "LO-9", commitment_id: "" };
  assert.equal(schemas.operationalExemptionGrantSchema.safeParse(ok).success, true);
  assert.equal(schemas.operationalExemptionGrantSchema.safeParse({ ...ok, reason: "   short   " }).success, false);
  assert.equal(schemas.sponsorshipCancelSchema.safeParse({ reason: "x".repeat(501) }).success, false);
});

// ---- snapshot reader
const v1 = { v: 1, commitments: [{ type: "PO", po_kind: "local_order", sponsor_kind: "government", sponsor_name: "Jabatan Contoh", sponsor_registration_no: null, reference_no: "LO/2026/1", issued_date: "2026-12-01", valid_until: "2027-01-31", expected_amount: 1234.5 }] };
check("snapshot: NULL, v0, v1 and invalid", () => {
  assert.deepEqual(sponsorships.parseSponsorshipSnapshot(null), { version: "none" });
  assert.deepEqual(sponsorships.parseSponsorshipSnapshot({ v: 0 }), { version: 0 });
  assert.equal(sponsorships.parseSponsorshipSnapshot(v1).version, 1);
  for (const bad of [{ v: 0, extra: 1 }, { v: 1, commitments: [] }, { v: 2 }, [], "x", { v: 1, commitments: [{ ...v1.commitments[0], type: "XX" }] }, { v: 1, commitments: [{ ...v1.commitments[0], expected_amount: "1" }] }]) {
    assert.deepEqual(sponsorships.parseSponsorshipSnapshot(bad), { version: "invalid" }, JSON.stringify(bad));
  }
});
check("printed lines: kind label, reference, sponsor, dates, and no amount", () => {
  const parsed = sponsorships.parseSponsorshipSnapshot(v1);
  assert.equal(parsed.version, 1);
  const lines = sponsorships.sponsorshipSnapshotLines((parsed as { commitments: never[] }).commitments);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Local Order LO\/2026\/1 · Jabatan Contoh · Issued /);
  assert.doesNotMatch(lines[0], /1234|1,234|RM/);
});

// ---- invoice layout: no sponsorship section = identical layout
const item = (n: number) => ({ id: `i${n}`, course_name_snapshot: `Course ${n}`, description: "SYNTH description ".repeat(n % 4 + 1), package_includes_snapshot: n % 2 ? [{ label: "Lunch" }] : [] });
const baseInputs = [
  { items: [item(1)], billTo: ["SYNTH Sdn Bhd", "Address line"], hasTraining: true, trainingText: { programme: "SYNTH programme", venue: "TERAS HQ" }, showTax: false, paymentCount: 0, termsText: "Payment is due by 1 Jan 2027.", notes: null },
  { items: Array.from({ length: 30 }, (_, i) => item(i + 1)), billTo: ["SYNTH", "x".repeat(400)], hasTraining: false, showTax: true, paymentCount: 3, termsText: "Terms\n".repeat(20), notes: "Note ".repeat(200) },
];
check("layout without sponsorship lines is deep-equal to the pre-D1 layout input", () => {
  for (const input of baseInputs) {
    const before = JSON.stringify(layout.layoutInvoicePages(input));
    for (const variant of [{ ...input, sponsorshipLines: undefined }, { ...input, sponsorshipLines: null }, { ...input, sponsorshipLines: [] }]) {
      assert.equal(JSON.stringify(layout.layoutInvoicePages(variant)), before);
    }
  }
});
check("sponsorship section sits before the terms and keeps every line", () => {
  const lines = ["LO A · Sponsor", "PO B · Sponsor"];
  const pages = layout.layoutInvoicePages({ ...baseInputs[0], sponsorshipLines: lines });
  const blocks = pages.flatMap((page: { final: { kind: string; lines?: string[] }[] }) => page.final);
  const kinds = blocks.map((b: { kind: string }) => b.kind);
  assert.ok(kinds.indexOf("sponsorship") > kinds.indexOf("closing") && kinds.indexOf("sponsorship") < kinds.indexOf("terms"));
  assert.deepEqual(blocks.filter((b: { kind: string }) => b.kind === "sponsorship").flatMap((b: { lines?: string[] }) => b.lines ?? []), lines);
});
check("invoice PDF prints the section only for a v1 snapshot", () => {
  const pdf = read("app/admin/invoice-pdf/[id]/page.tsx");
  assert.match(pdf, /sponsorshipSnapshot\.version === 1 \? sponsorshipSnapshotLines\(sponsorshipSnapshot\.commitments\) : null/);
  assert.match(pdf, /Sponsorship \/ Purchase Order References/);
});

// ---- error mapping
check("RPC errors map to fixed text; database text never shown", () => {
  const leak = "relation public.sponsorship_commitments violates constraint secret_x";
  assert.doesNotMatch(sponsorships.sponsorshipRpcErrorMessage({ code: "P0001", message: leak }), /relation|constraint|secret/);
  assert.match(sponsorships.sponsorshipRpcErrorMessage({ code: "42501", message: "forbidden" }), /permission/);
  assert.match(sponsorships.sponsorshipRpcErrorMessage({ code: "P0001", message: "invalid_input:reference_no" }), /reference number/);
  assert.match(sponsorships.sponsorshipRpcErrorMessage({ code: "P0001", message: "invoice_created_concurrently" }), /same moment/);
  assert.match(read(P + "invoices/actions.ts"), /sponsorship_relink_required: "/);
});

// ---- HOLD-1 (b'): Release 1 has no sponsored payment terms in application code
check("no sponsored payment terms identifiers in app/, lib/, components/", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(ROOT, rel)).isDirectory()) { walk(rel); continue; }
      if (!/\.(ts|tsx|js|jsx|mjs|mts)$/.test(name)) continue;
      if (/sponsored_(payment_)?terms/.test(read(rel))) hits.push(rel);
    }
  };
  for (const dir of ["app", "lib", "components"]) walk(dir);
  assert.deepEqual(hits, []);
});

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  console.error(`sfux02-d1 contract: ${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`sfux02-d1 contract: ${passed} checks passed`);
