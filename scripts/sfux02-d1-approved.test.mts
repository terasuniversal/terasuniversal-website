import { d5 } from "./w27-d6-layer.mts";
/**
 * SF-UX02 D1 contract layer (scripts/sfux02-d1-approved.mts, OWNER GO N-5): the 38 exact D1 paths are exempt from the
 * s6 and foundation gates only under their pinned status line and exact approved content on the accepted base e45dd30a;
 * the whole committed diff against the pin is exactly the manifest (the 38 D1 paths plus the N-5 scripts); the named
 * edits and the overlap restores give e45dd30a exactly; the earlier layers are not changed. Every negative case runs
 * against the committed tree (in-memory variants only; nothing on disk is changed).
 * Run: node --experimental-transform-types --no-warnings --test scripts/sfux02-d1-approved.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  revertSfux02D1, revertSfux02D1Foundation, revertSfux02D1S6, SFUX02_D1_CHANGED, SFUX02_D1_ENTRIES, SFUX02_D1_N5_ENTRIES, SFUX02_D1_OVERLAP,
  SFUX02_D1_PIN, SFUX02_D1_RELEASE, SFUX02_D1_SELF, sfux02D1AddedApproved, sfux02D1AdminApproved, sfux02D1Baseline, sfux02D1CommittedProblems,
  sfux02D1ContentApproved, sfux02D1LineApproved, sfux02D1ManifestProblems, sfux02D1S6Approved, validateSfux02D1Entries,
} from "./sfux02-d1-approved.mts";
import { revertSfft02W3Foundation, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_LIB, SFFT02_W3_PIN } from "./sfft02-w3-approved.mts";
import { SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_CHANGED, SFFT02_W2_PIN, SFFT02_W2_S6_ENTRIES } from "./sfft02-w2-approved.mts";
import { SFFT02_CHANGED, SFFT02_ENTRIES, SFFT02_S6_ENTRIES } from "./sfft02-approved.mts";
import { INV_A1_PATH } from "./inv-a1-approved.mts";
import { W10UX_FOUNDATION } from "./w10ux-approved.mts";
import { revertW27 } from "./w27-approved.mts"; // W27 is later than SF-UX02 D1: undone first, in the two D1 readers below only
const SFUX02_D1_MAIN = "10ba180c7e5ccfe0528c6fb188a064d372d67a8c"; // GO-W27-D1-HEAD-CHECK-LOCAL v4: the D1 commit on main; the former HEAD checks below are bound to it (W27 guards 10ba180c..HEAD)

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const raw = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8", env, maxBuffer: 1 << 28 });
const sh = (args: string[]) => raw(args).trim();
const lf = (s: string) => s.replace(/\r\n/g, "\n");
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (p: string) => lf(d6HistoricalInput(p, readFileSync(join(rootPath, p), "utf8")));
const at = (rev: string, p: string) => lf(raw(["show", `${rev}:${p}`]));
const blobAt = (rev: string, p: string) => { try { return sh(["rev-parse", "--verify", "--quiet", `${rev}:${p}`]) || null; } catch { return null; } };
const gitBlob = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");
const lineOf = (e: { status: string; path: string }) => `${e.status === "A" ? "??" : " M"} ${e.path}`;
const flip = (s: string) => s.replace(/[^\n]/, (c) => (c === "x" ? "y" : "x")); // one changed byte
const S6 = "scripts/s6-content-contract.mts";
const ZERO = "0".repeat(40);
const D1_PATHS = SFUX02_D1_ENTRIES.map((e) => e.path);
const SPONSORSHIP_ADDED = [
  "app/admin/(protected)/sponsorships/InvoiceSponsorshipCard.tsx", "app/admin/(protected)/sponsorships/QuotationSponsorshipPanel.tsx",
  "app/admin/(protected)/sponsorships/SponsorshipForms.tsx", "app/admin/(protected)/sponsorships/[id]/page.tsx",
  "app/admin/(protected)/sponsorships/actions.ts", "app/admin/(protected)/sponsorships/new/page.tsx", "app/admin/(protected)/sponsorships/page.tsx",
];
// The N-5 GO ceiling (scripts only): the three new files, two gate hooks, nine revert chains and five mutation suites.
const CEILING = new Set([
  "scripts/sfux02-d1-approved.mts", "scripts/sfux02-d1-approved.test.mts", "scripts/sfux02-d1-mutations.mjs",
  "scripts/s6-content-contract.mts", "scripts/public-design-foundation-contract.mts",
  "scripts/sfft02-approved.test.mts", "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/ft1r1-foundation.test.mts",
  "scripts/inv-a1-foundation.test.mts", "scripts/f1-s6.test.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts", "scripts/w9g1-ebook-lead-contract.mts",
  "scripts/f1-s6-mutations.mjs", "scripts/inv-a1-mutations.mjs", "scripts/sfft02-mutations.mjs", "scripts/sfft02-w2-mutations.mjs", "scripts/sfft02-w3-mutations.mjs",
]);

test("D1: the pin is the accepted base e45dd30a as one full commit, and fails closed otherwise", () => {
  assert.equal(SFUX02_D1_PIN, "e45dd30a006e85727c9994894dcc7a99ccbd98c3");
  assert.equal(SFUX02_D1_RELEASE, "646233412577d721e1a8716bd8f96f97b4cc861d");
  assert.equal(sfux02D1Baseline(root), SFUX02_D1_PIN);
  for (const bad of ["e45dd30a", "HEAD", "origin/main", ZERO, "", SFUX02_D1_PIN.toUpperCase(), SFUX02_D1_PIN.replace(/.$/, "0")]) assert.equal(sfux02D1Baseline(root, bad), null, bad || "(empty)");
});

test("D1: exactly the 38 paths of git diff --name-status e45dd30a 64623341 (sha256 859b7e94...b86e), base blob at the pin, final blob at 64623341", () => {
  const out = raw(["diff", "--no-renames", "--name-status", SFUX02_D1_PIN, SFUX02_D1_RELEASE]);
  assert.equal(createHash("sha256").update(out).digest("hex"), "859b7e9466f77858b2aa705b5e0dc065dd3281fd20f4691d327b2ad92118b86e");
  assert.deepEqual(SFUX02_D1_ENTRIES.map((e) => `${e.status}\t${e.path}`), out.split("\n").filter(Boolean));
  assert.equal(SFUX02_D1_ENTRIES.length, 38);
  assert.equal(SFUX02_D1_ENTRIES.filter((e) => e.status === "A").length, 24);
  for (const e of SFUX02_D1_ENTRIES) {
    assert.equal(e.base_blob, blobAt(SFUX02_D1_PIN, e.path), `${e.path} base = e45dd30a`);
    assert.equal(e.approved_blob, blobAt(SFUX02_D1_RELEASE, e.path), `${e.path} approved = 64623341`);
    assert.equal(e.approved_blob, blobAt(SFUX02_D1_MAIN, e.path), `${e.path}: N-5 does not change a D1 path`);
  }
  assert.deepEqual(SFUX02_D1_ENTRIES.filter((e) => e.status === "A" && e.path.startsWith("app/admin/")).map((e) => e.path), SPONSORSHIP_ADDED);
});

test("D1: a malformed table is refused as a whole (fail closed)", () => {
  const m = SFUX02_D1_ENTRIES.find((e) => e.status === "M")!;
  const a = SFUX02_D1_ENTRIES.find((e) => e.status === "A")!;
  assert.ok(validateSfux02D1Entries(SFUX02_D1_ENTRIES));
  assert.ok(validateSfux02D1Entries([...SFUX02_D1_ENTRIES, ...SFUX02_D1_N5_ENTRIES]));
  for (const bad of [
    [m, m], [{ ...m, path: "app/admin/(protected)/invoices/*/page.tsx" }], [{ ...m, path: "app/admin/../lib/supabase/server.ts" }],
    [{ ...m, path: "app/api/payments/toyyibpay/callback/route.ts" }], [{ ...m, path: "middleware.ts" }], [{ ...m, path: "./lib/sales/crm.ts" }],
    [{ ...m, path: "lib\\sales\\crm.ts" }], [{ ...m, path: "lib/sales/" }], [{ ...m, path: "supabase/seed.sql" }], [{ ...m, path: "next.config.mjs" }],
    [{ ...m, base_blob: m.approved_blob }], [{ ...m, base_blob: null }], [{ ...a, base_blob: m.base_blob }], [{ ...m, status: "D" }],
    [{ ...m, approved_blob: "x".repeat(40) }], [{ ...m, approved_sha256: "0".repeat(63) }],
  ]) assert.equal(validateSfux02D1Entries(bad as never), null, JSON.stringify(bad[0]).slice(0, 120));
});

test("D1: approved content is exempt; one changed byte, a missing file, a wrong status line, a wrong base or a wrong pin is not", () => {
  for (const e of SFUX02_D1_ENTRIES) {
    const line = lineOf(e);
    const text = read(e.path);
    assert.equal(sfux02D1LineApproved(root, line, SFUX02_D1_PIN), true, `${line} approved`);
    assert.equal(sfux02D1S6Approved(root, line, SFUX02_D1_PIN), true, `${line} s6`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, text.replace(/\n/g, "\r\n")), true, `${e.path} CRLF normalised`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, text + " "), false, `${e.path} one byte appended`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, flip(text)), false, `${e.path} one byte changed`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, null), false, `${e.path} missing`);
    assert.equal(sfux02D1ContentApproved(root, `${e.status === "A" ? " M" : "??"} ${e.path}`, SFUX02_D1_PIN, text), false, `${e.path} wrong status`);
    for (const l of [` D ${e.path}`, `M  ${e.path}`, `?? ${e.path} `, e.path]) assert.equal(sfux02D1ContentApproved(root, l, SFUX02_D1_PIN, text), false, `${JSON.stringify(l)} malformed`);
    assert.equal(sfux02D1ContentApproved(root, line, ZERO, text), false, `${e.path} unknown contract base`);
    assert.equal(sfux02D1ContentApproved(root, line, "no-such-ref", text), false, `${e.path} unresolvable contract base`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, text, ZERO), false, `${e.path} missing pin`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, text, "HEAD"), false, `${e.path} symbolic pin`);
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, text, SFUX02_D1_RELEASE), false, `${e.path} wrong pin (64623341)`);
    if (e.status === "M") assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_PIN, at(SFUX02_D1_PIN, e.path)), false, `${e.path} e45dd30a original`);
    // A contract base that already holds the D1 file (64623341) is not the declared original (M) / not absent (A).
    assert.equal(sfux02D1ContentApproved(root, line, SFUX02_D1_RELEASE, text), false, `${e.path} wrong base (64623341)`);
  }
  // A contract base where a modified file holds a different original never hides the change (W1 release, 93cd46a3).
  for (const p of ["app/admin/(protected)/invoices/[id]/page.tsx", "lib/supabase/database.types.ts", "lib/validation/schemas.ts"]) {
    const e = SFUX02_D1_ENTRIES.find((x) => x.path === p)!;
    assert.notEqual(blobAt(SFFT02_W2_PIN, p), e.base_blob);
    assert.equal(sfux02D1LineApproved(root, lineOf(e), SFFT02_W2_PIN), false, `${p} older base`);
  }
  // The N-5 scripts and this layer itself are pinned by the manifest, never exempted by a gate.
  for (const e of SFUX02_D1_N5_ENTRIES) assert.equal(sfux02D1LineApproved(root, lineOf(e), SFUX02_D1_PIN), false, e.path);
  assert.equal(sfux02D1LineApproved(root, `?? ${SFUX02_D1_SELF}`, SFUX02_D1_PIN), false, SFUX02_D1_SELF);
});

test("D1: foundation rules -- every D1 path for changed files, only the 24 added ones for new files; exact paths only", () => {
  for (const e of SFUX02_D1_ENTRIES) {
    assert.equal(sfux02D1AdminApproved(root, e.path, SFUX02_D1_PIN), true, `${e.path} changed-files`);
    assert.equal(sfux02D1AddedApproved(root, e.path, SFUX02_D1_PIN), e.status === "A", `${e.path} new-files only when added`);
    assert.equal(sfux02D1AdminApproved(root, e.path, ZERO), false, `${e.path} unknown base`);
    assert.equal(sfux02D1AdminApproved(root, e.path, SFUX02_D1_PIN, SFUX02_D1_RELEASE), false, `${e.path} wrong pin`);
  }
  for (const p of ["app/admin/(protected)/sponsorships", "app/admin/(protected)/sponsorships/", "app/admin/(protected)/sponsorships/*", "app/admin/**",
    "./app/admin/(protected)/sponsorships/page.tsx", "app/admin/(protected)/sponsorships/page.tsx/", "app/admin/(protected)/sponsorships/Page.tsx",
    "app/admin/(protected)/sponsorships/edit/page.tsx", "app\\admin\\(protected)\\sponsorships\\page.tsx", "app/admin/(protected)/invoices/page.tsx",
    "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx", "lib/supabase/server.ts", "lib/sales", "supabase/migrations", SFUX02_D1_SELF,
    "scripts/sfux02-d1-approved.test.mts", "scripts/s6-content-contract.mts", ""]) {
    assert.equal(sfux02D1AdminApproved(root, p, SFUX02_D1_PIN), false, p);
    assert.equal(sfux02D1AddedApproved(root, p, SFUX02_D1_PIN), false, p);
  }
});

test("D1 manifest: the committed diff against the pin is exactly the 38 D1 paths, the N-5 scripts and this layer", () => {
  assert.deepEqual(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN), []);
  // The accepted D1 HEAD lacks exactly the N-5 scripts: they are pinned, not assumed.
  assert.deepEqual(sfux02D1CommittedProblems(root, SFUX02_D1_RELEASE).sort(), [...SFUX02_D1_N5_ENTRIES.map((e) => e.path), SFUX02_D1_SELF].map((p) => `missing path: ${p}`).sort());
});

test("D1 manifest negative: one changed byte, a missing file, an extra unlisted path, a wrong status line, a wrong base or a wrong pin each fail", () => {
  const lines = raw(["diff", "--no-renames", "--name-status", SFUX02_D1_PIN, SFUX02_D1_MAIN]).split("\n").filter(Boolean);
  const blobOf = (p: string) => blobAt(SFUX02_D1_MAIN, p);
  assert.deepEqual(sfux02D1ManifestProblems(lines, blobOf), []);
  const pick = (p: string) => lines.findIndex((l) => l.endsWith(`\t${p}`));
  for (const p of ["lib/sales/sponsorships.ts", "supabase/tests/crm_rbac/30_checks.sql", "scripts/s6-content-contract.mts", "scripts/sfux02-d1-approved.test.mts"]) {
    assert.ok(pick(p) >= 0, `${p} listed`);
    const changed = gitBlob(flip(at(SFUX02_D1_MAIN, p)));
    assert.deepEqual(sfux02D1ManifestProblems(lines, (q) => (q === p ? changed : blobOf(q))), [`different content: ${p}`], `${p} one byte`);
    assert.deepEqual(sfux02D1ManifestProblems(lines.filter((_, i) => i !== pick(p)), blobOf), [`missing path: ${p}`], `${p} missing`);
    const wrong = lines.map((l, i) => (i === pick(p) ? l.replace(/^[AM]/, (s) => (s === "A" ? "M" : "A")) : l));
    assert.equal(sfux02D1ManifestProblems(wrong, blobOf).length, 1, `${p} wrong status`);
  }
  for (const extra of ["A\tapp/admin/(protected)/sponsorships/extra.tsx", "M\tlib/supabase/server.ts", "M\tpackage-lock.json", "A\tscripts/sfux02-d1-extra.mts", "D\tlib/sales/crm.ts"]) {
    assert.ok(sfux02D1ManifestProblems([...lines, extra], blobOf).length >= 1, extra);
  }
  assert.deepEqual(sfux02D1ManifestProblems([...lines, "R100\tlib/sales/crm.ts\tlib/sales/crm2.ts"], blobOf), ["unexpected line: R100\tlib/sales/crm.ts\tlib/sales/crm2.ts"], "rename line");
  assert.equal(sfux02D1ManifestProblems(lines.map((l) => (l.endsWith(`\t${SFUX02_D1_SELF}`) ? `M\t${SFUX02_D1_SELF}` : l)), blobOf).length, 1, "self status");
  assert.deepEqual(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, ZERO), [`pin not found: ${ZERO}`], "missing pin");
  assert.ok(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, SFFT02_W3_PIN).length > 0, "wrong base (W2 release)");
  assert.ok(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, SFUX02_D1_RELEASE).length > 0, "wrong base (64623341)");
});

test("N-5 scope: the N-5 scripts are inside the ceiling; no D1 content path, no package.json and no existing *-approved.mts changed", () => {
  const n5 = SFUX02_D1_N5_ENTRIES.map((e) => e.path);
  assert.deepEqual(SFUX02_D1_N5_ENTRIES.filter((e) => e.status === "A").map((e) => e.path), ["scripts/sfux02-d1-approved.test.mts", "scripts/sfux02-d1-mutations.mjs"]);
  for (const p of [...n5, SFUX02_D1_SELF]) assert.ok(CEILING.has(p), `${p} in the GO ceiling`);
  for (const e of SFUX02_D1_N5_ENTRIES.filter((x) => x.status === "M")) assert.equal(e.base_blob, blobAt(SFUX02_D1_RELEASE, e.path), `${e.path}: D1 did not change it`);
  for (const p of SFUX02_D1_CHANGED) assert.ok(n5.includes(p), `${p} named-edit file is pinned`);
  for (const p of n5) assert.ok(!D1_PATHS.includes(p), `${p} is not a D1 path`);
  assert.equal(blobAt(SFUX02_D1_MAIN, "package.json"), blobAt(SFUX02_D1_RELEASE, "package.json"), "package.json unchanged by N-5");
  for (const f of raw(["ls-tree", "--name-only", SFUX02_D1_MAIN, "scripts/"]).split("\n").filter(Boolean).map((q) => q.slice("scripts/".length)).filter((n) => n.endsWith("-approved.mts") && `scripts/${n}` !== SFUX02_D1_SELF)) {
    assert.equal(blobAt(SFUX02_D1_MAIN, `scripts/${f}`), blobAt(SFUX02_D1_PIN, `scripts/${f}`), `scripts/${f} unchanged`);
  }
});

test("D1 named edits: exactly the listed scripts; reverting restores each at e45dd30a exactly (LF and CRLF); fails closed", () => {
  assert.deepEqual(SFUX02_D1_CHANGED, [
    "scripts/f1-s6.test.mts", "scripts/ft1r1-foundation.test.mts", "scripts/inv-a1-foundation.test.mts", "scripts/public-design-foundation-contract.mts",
    "scripts/s6-content-contract.mts", "scripts/sfft02-approved.test.mts", "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts",
    "scripts/sfft02-w3-mutations.mjs", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts",
  ]);
  for (const p of SFUX02_D1_CHANGED) {
    const now = revertW27(p, read(p));
    assert.equal(revertSfux02D1(p, now), at(SFUX02_D1_PIN, p), `${p} LF`);
    assert.equal(revertSfux02D1(p, now.replace(/\n/g, "\r\n")), at(SFUX02_D1_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
    assert.throws(() => revertSfux02D1(p, at(SFUX02_D1_PIN, p)), /not found exactly once/, `${p} missing`);
    assert.throws(() => revertSfux02D1(p, now + now), /not found exactly once/, `${p} doubled`);
  }
  for (const p of ["app/page.js", "lib/auth/rbac.ts", "lib/sales/sponsorships.ts", "scripts/w9g1-ebook-lead-contract.mts"]) assert.equal(revertSfux02D1(p, "x\r\ny"), "x\r\ny", `${p} untouched`);
  assert.equal(revertSfux02D1S6(read(S6)), at(SFUX02_D1_PIN, S6));
  const f = read(W10UX_FOUNDATION);
  assert.throws(() => revertSfux02D1Foundation(f.replace("/* SF-UX02 D1 exact paths */", "/* SF-UX02 D1 exact paths */ || true")), /not found exactly once/);
  assert.throws(() => revertSfux02D1Foundation(f.replace("!sfux02D1AddedApproved(", "!String(path).includes(\"sponsorships\") || !sfux02D1AddedApproved(")), /not found exactly once/);
  assert.throws(() => revertSfux02D1S6(read(S6).replace("!sfux02D1S6Approved(", "!line.includes(\"supabase\") || !sfux02D1S6Approved(")), /not found exactly once/);
});

test("D1 overlap: exactly the D1 paths an earlier layer pins; each restores to e45dd30a only from the approved D1 content", () => {
  const earlier = new Set([
    ...SFFT02_ENTRIES.map((e) => e.path), ...SFFT02_S6_ENTRIES.map((e) => e.path), ...SFFT02_CHANGED,
    ...SFFT02_W2_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W2_S6_ENTRIES.map((e) => e.path), ...SFFT02_W2_CHANGED,
    ...SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W3_LIB, INV_A1_PATH,
  ]);
  assert.deepEqual([...SFUX02_D1_OVERLAP], D1_PATHS.filter((p) => earlier.has(p)));
  assert.equal(SFUX02_D1_OVERLAP.length, 9);
  for (const p of SFUX02_D1_OVERLAP) {
    const now = read(p);
    assert.equal(revertSfux02D1(p, now), at(SFUX02_D1_PIN, p), `${p} LF`);
    assert.equal(revertSfux02D1(p, now.replace(/\n/g, "\r\n")), at(SFUX02_D1_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
    assert.throws(() => revertSfux02D1(p, at(SFUX02_D1_PIN, p)), /not the approved D1 content/, `${p} e45dd30a original`);
    assert.throws(() => revertSfux02D1(p, now + " "), /not the approved D1 content/, `${p} one byte appended`);
  }
});

test("D1 hooks: only exact-path filters are added; the PROTECTED list and every earlier filter are unchanged", () => {
  const f = read(W10UX_FOUNDATION);
  assert.equal((f.match(/sfux02D1AdminApproved/g) || []).length, 2, "import + one changed-files filter");
  assert.equal((f.match(/sfux02D1AddedApproved/g) || []).length, 2, "import + one new-files filter");
  assert.ok(f.includes("  const outsideD1 = outsideW3.filter((path) => !sfux02D1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-UX02 D1 exact paths */\n  assert.deepEqual(outsideD1, [], outsideD1.join(\", \"));\n"));
  assert.ok(f.includes(" /* CE-1 exact path */\n    && !sfux02D1AddedApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) /* SF-UX02 D1 exact added paths */);\n"));
  const protectedList = (t: string) => t.slice(t.indexOf("const PROTECTED"), t.indexOf("\n", t.indexOf("const PROTECTED")));
  assert.equal(protectedList(f), protectedList(at(SFUX02_D1_PIN, W10UX_FOUNDATION)), "PROTECTED list unchanged");
  const s6 = read(S6);
  assert.equal((s6.match(/sfux02D1S6Approved/g) || []).length, 2, "s6: import + one filter");
  assert.ok(s6.includes("    && !sfft02W2S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 W2 exact paths */\n    && !sfux02D1S6Approved(root, line, CONTRACT_BASE) /* SF-UX02 D1 exact paths */);\n"));
});

test("D1 layered revert chain: D1 -> W3 reproduces the e45dd30a and W2-release foundation contracts exactly", () => {
  const f = revertW27(W10UX_FOUNDATION, read(W10UX_FOUNDATION));
  const base = revertSfux02D1Foundation(f);
  assert.equal(base, at(SFUX02_D1_PIN, W10UX_FOUNDATION), "D1 undone = e45dd30a form");
  assert.equal(revertSfft02W3Foundation(base), at(SFFT02_W3_PIN, W10UX_FOUNDATION), "then W3 undone = W2 release form (main 1b0460f1)");
  assert.throws(() => revertSfft02W3Foundation(f), /not found exactly once/, "W3 alone cannot skip the later D1 layer");
});

test("D1: the real gates accept the D1 bundle only through this layer, on the accepted base, and never list a D1 path", () => {
  const run = (file: string, base: string) => {
    let out = "";
    try { out = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", file], { cwd: rootPath, encoding: "utf8", env: { ...env, TERAS_CONTRACT_BASE: base }, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
    return out.split("\n");
  };
  const s6 = run(S6, SFUX02_D1_PIN);
  assert.ok(s6.includes("Semua semakan LULUS"), s6.filter((l) => l.startsWith("GAGAL")).join("\n").slice(0, 600));
  const fo = run(W10UX_FOUNDATION, SFUX02_D1_PIN);
  for (const title of ["protected paths have no changes", "protected paths have no new files"]) {
    const l = fo.find((x) => x.includes(title)) ?? "";
    assert.ok(l.startsWith("LULUS"), l.slice(0, 600));
  }
  // On an older contract base (the W2 release) no added sponsorship page is listed by either foundation assertion.
  for (const l of run(W10UX_FOUNDATION, SFFT02_W3_PIN).filter((x) => x.startsWith("GAGAL protected paths"))) {
    for (const p of SPONSORSHIP_ADDED) assert.ok(!l.includes(p), `${p} listed on the W2 release: ${l.slice(0, 200)}`);
  }
});
