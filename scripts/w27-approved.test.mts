import { d5, verifyD6Scope } from "./w27-d6-layer.mts";
/**
 * W27 P2-a tests: the content-gated named edits of the Website 2027 homepage replacement (scripts/w27-approved.mts).
 * Positive: the approved files revert exactly to released main. Negative (mutation): any change to the content, the
 * entry table, the paths or the pin fails closed; no wildcard, directory, prefix, dot-dot, backslash or short id passes.
 * Run: node --experimental-transform-types --no-warnings --test scripts/w27-approved.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { revertW27, validateW27Entries, w27Baseline, w27ContentApproved, w27Entries, W27_ADDED, W27_CHANGED, W27_EDIT_COUNT, W27_ENTRIES, W27_PAGE_BEFORE, W27_PIN, type W27Entry } from "./w27-approved.mts";
import { w27CommittedProblems, w27InvariantProblems, w27RangeProblems, w27RangeTable, w27WorktreeNameStatus, w27WorktreeProblems, W27_RANGE_EXTRA, W27_SELF } from "./w27-approved.mts"; // GO-W27-D1-HEAD-CHECK-LOCAL v4 item 3
import { sfux02D1CommittedProblems, SFUX02_D1_PIN } from "./sfux02-d1-approved.mts"; // v4 3d: the D1 range ends at 10ba180c
import { revertW8h } from "./w8h-approved.mts";

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8" });
const read = (p: string) => {
  const raw = readFileSync(join(rootPath, p), "utf8");
  return (["app/page.js","app/about/page.js","content/en/training.js","scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"].includes(p) ? d5(p, raw) : raw).replace(/\r\n/g, "\n");
};
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]);
const PAGE = "app/page.js";
const STICKY = "components/StickyCta.js";
const LAYOUT = "app/layout.js"; // GO-W27-HTMLLANG-PREP-LOCAL: the root <html> is HtmlLang (lang="ms" under /ms only)
const SCRIPTS = ["scripts/check-phase3-homepage-course-route.mts", "scripts/font-assets-contract.mts" /* HtmlLang */, "scripts/ft1r1-foundation.test.mts", "scripts/home-content-contract.mts", "scripts/inv-a1-foundation.test.mts",
  "scripts/premium-footer-contract.mts", "scripts/premium-header-pilot-contract.mts" /* and C-1 */, "scripts/public-design-foundation-contract.mts", "scripts/public-first-launch-contract.mts" /* HtmlLang */, "scripts/sfft02-approved.test.mts",
  "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/sfux02-d1-approved.test.mts" /* GO-W27-D1-CONTRACT-COMPATIBILITY-LOCAL */, "scripts/w4a-remediation-contract.mts" /* HtmlLang */, "scripts/w8h-homepage-contract.mts", "scripts/w9g1-ebook-lead-contract.mts" /* C-1A */, "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts"];
// C-1 (Owner-approved, 23 Dec 2026): released photographs, header accessibility, sitemap entries, certificate error text.
const C1 = ["app/about/page.js", "app/gallery/page.js", "app/sitemap.js", "app/verify/VerificationResult.tsx", "components/premium/PremiumHeader.js", "content/en/training.js"];

test("W27: the pinned baseline is one full commit and fails closed otherwise", () => {
  assert.equal(w27Baseline(root), W27_PIN);
  for (const bad of ["HEAD", "main", "origin/main", W27_PIN.slice(0, 8), W27_PIN.slice(0, 39), "0".repeat(40), W27_PIN.replace(/.$/, "0"), "", W27_PIN.toUpperCase(), `${W27_PIN}^`, `${W27_PIN}~1`]) {
    assert.equal(w27Baseline(root, bad), null, `pin "${bad}" must be refused`);
  }
});

test("W27: exactly the 27 exact paths (homepage, root layout, StickyCta, 6 C-1 files, 18 contract scripts); base blob = the file at the pin", () => {
  const m = w27Entries();
  assert.ok(m, "entry table well formed");
  assert.deepEqual([...m!.keys()].sort(), [PAGE, LAYOUT, STICKY, ...C1, ...SCRIPTS].sort());
  assert.equal(m!.size, 27);
  assert.deepEqual(W27_CHANGED, [PAGE, LAYOUT, STICKY, ...C1, ...SCRIPTS].sort());
  assert.ok(!W27_CHANGED.includes("scripts/w8h-approved.mts"), "A2 w8h-approved.mts is not changed");
  assert.equal(W27_EDIT_COUNT >= 1 + SCRIPTS.length, true, `named edits: ${W27_EDIT_COUNT}`);
  for (const e of W27_ENTRIES) assert.equal(sh(["rev-parse", `${W27_PIN}:${e.path}`]).trim(), e.base_blob, e.path);
  assert.equal(W27_PAGE_BEFORE, at(W27_PIN, PAGE), "W27_PAGE_BEFORE is app/page.js at the pin, verbatim");
  for (const p of W27_ADDED) assert.ok(!W27_CHANGED.includes(p) && /^(components\/w27|scripts)\/[\w.-]+$/.test(p), p);
});

test("W27: positive — the approved files are approved and revert exactly to released main", () => {
  for (const p of W27_CHANGED) {
    const text = read(p);
    assert.equal(w27ContentApproved(p, text), true, p);
    assert.equal(revertW27(p, text), at(W27_PIN, p), `${p} reverts to the pin`);
    // CRLF input keeps CRLF and still reverts
    assert.equal(revertW27(p, text.replace(/\n/g, "\r\n")), at(W27_PIN, p).replace(/\n/g, "\r\n"), `${p} (CRLF)`);
  }
  // chained with the older W8-H layer, the legacy homepage still reverts through W8-H as before
  assert.doesNotThrow(() => revertW8h(PAGE, revertW27(PAGE, read(PAGE))));
});

test("W27: any other path is returned unchanged (no prefix, directory or normalised match)", () => {
  for (const p of ["app/page.jsx", "app/page.js ", " app/page.js", "./app/page.js", "app//page.js", "app\\page.js", "APP/page.js", "app/", "app", "app/*", "app/**/page.js", "components/StickyCta.jsx", "components/w27/W27Header.js", "app/w27-preview/page.js", "app/../app/page.js"]) {
    assert.equal(revertW27(p, "anything"), "anything", p);
    assert.equal(w27ContentApproved(p, read(PAGE)), false, p);
  }
});

test("W27: negative mutations of the content fail closed", () => {
  const page = read(PAGE);
  const sticky = read(STICKY);
  const mutations: [string, string][] = [
    [PAGE, page.replace("W27Header", "W27Heder")],
    [PAGE, page + "\n"],
    [PAGE, page.slice(0, -1)],
    [PAGE, page.replace('id="upcoming-training"', 'id="upcoming"')],
    [PAGE, page.replace("feeShort: view.feeShort", "feeShort: \"RM 0\"")],
    [PAGE, W27_PAGE_BEFORE],
    [PAGE, ""],
    [STICKY, sticky.replace('|| pathname === "/") {', ") {")],
    [STICKY, sticky.replace('|| pathname === "/index" ', "")], // C4DA-01
    [STICKY, sticky.replace('pathname === "/w27-preview"', 'pathname?.startsWith("/w27")')],
    [STICKY, sticky.replace("W27 P2-b (Owner decision B-5 (4))", "W27 P2-b")],
    [STICKY, at(W27_PIN, STICKY)],
    ...C1.flatMap((p): [string, string][] => [[p, read(p) + "\n"], [p, at(W27_PIN, p)], [p, read(p) + read(p)]]),
    ...SCRIPTS.flatMap((p): [string, string][] => [[p, read(p) + "\n"], [p, read(p).replace("W27", "W28")], [p, at(W27_PIN, p)], [p, read(p) + read(p)]]),
  ];
  for (const [p, text] of mutations) {
    assert.equal(w27ContentApproved(p, text), false, `${p}: mutated content is not approved`);
    assert.throws(() => revertW27(p, text), /W27:/, `${p}: mutated content throws`);
  }
});

test("W27: negative mutations of the entry table are refused (no wildcard, directory or weakened entry)", () => {
  const good = W27_ENTRIES.map((e) => ({ ...e }));
  assert.ok(validateW27Entries(good));
  const bad = (mut: (e: W27Entry) => W27Entry) => [mut({ ...good[0] }), { ...good[1] }];
  const cases: [string, W27Entry[]][] = [
    ["wildcard", bad((e) => ({ ...e, path: "app/*.js" }))],
    ["glob", bad((e) => ({ ...e, path: "app/**/page.js" }))],
    ["directory", bad((e) => ({ ...e, path: "app/" }))],
    ["dot-dot", bad((e) => ({ ...e, path: "app/../app/page.js" }))],
    ["dot-slash", bad((e) => ({ ...e, path: "./app/page.js" }))],
    ["backslash", bad((e) => ({ ...e, path: "app\\page.js" }))],
    ["double slash", bad((e) => ({ ...e, path: "app//page.js" }))],
    ["outside app/components", bad((e) => ({ ...e, path: "lib/page.js" }))],
    ["script subdirectory", bad((e) => ({ ...e, path: "scripts/sub/x.mts" }))],
    ["script not .mts", bad((e) => ({ ...e, path: "scripts/x.ts" }))],
    ["script wildcard", bad((e) => ({ ...e, path: "scripts/*.mts" }))],
    ["another .tsx", bad((e) => ({ ...e, path: "app/verify/page.tsx" }))],
    ["another content file", bad((e) => ({ ...e, path: "content/en/home.js" }))],
    ["admin is not allowed", bad((e) => ({ ...e, path: "app/admin/page.tsx" }))],
    ["short blob", bad((e) => ({ ...e, approved_blob: e.approved_blob.slice(0, 8) }))],
    ["uppercase hash", bad((e) => ({ ...e, approved_sha256: e.approved_sha256.toUpperCase() }))],
    ["empty sha", bad((e) => ({ ...e, base_sha256: "" }))],
    ["base = approved (no-op exemption)", bad((e) => ({ ...e, approved_blob: e.base_blob, approved_sha256: e.base_sha256 }))],
    ["duplicate path", [{ ...good[0] }, { ...good[0] }]],
  ];
  for (const [name, list] of cases) assert.equal(validateW27Entries(list), null, name);
});

test("W27: the legacy homepage is preserved in the repository (rollback stays one revert)", () => {
  for (const p of ["components/home/HomeHero.js", "components/home/CoreProgrammes.js", "components/home/UpcomingDates.js", "components/home/Recognition.js", "components/home/HomeFaq.js", "components/home/HomeContact.js", "components/home/LegacyAnchors.js", "content/en/home.js", "components/home/hero.module.css", "components/home/home.module.css"]) {
    assert.equal(sh(["rev-parse", `${W27_PIN}:${p}`]).trim(), sh(["hash-object", "--no-filters", p]).trim(), `${p} unchanged against released main`);
  }
});

// ---- GO-W27-D1-HEAD-CHECK-LOCAL v4 item 3 (Owner, canonical 5276ac6a): W27 guards 10ba180c..HEAD by content -------------
const D1_PIN = SFUX02_D1_PIN; // e45dd30a: the D1 base; the D1 test proves e45dd30a..10ba180c, W27 proves 10ba180c..HEAD
const committed = () => sh(["rev-parse", "HEAD"]).trim() !== W27_PIN;
const names = (lines: readonly string[]) => lines.map((l) => l.split("\t")[1]);

test("W27 range (v4 3a): the working tree against 10ba180c is exactly the W27 manifest, every path content-checked", () => {
  verifyD6Scope(process.env.W27_D6_ANCHOR ?? "");
  // Preserve both ranges. Derive the exact expected set from the checked D-5 tree and the D-6 manifest.
  const prior = "821c74af98876957d2d4d47dd84cc5d9d30e2438";
  assert.deepEqual(w27CommittedProblems(root, prior), []);
  const all = new Map(sh(["diff","--no-renames","--name-status",W27_PIN,prior]).trimEnd().split("\n").map(s => {
    const [mode,p] = s.split("\t"); return [p,mode] as const;
  }));
  for (const p of ["app/about/page.js","app/corporate-training/page.js","app/industries/[slug]/page.js","app/industries/page.js","app/page.js","app/services/page.js","app/training/[slug]/page.js","components/TrainingFinder.js","components/w27/content.js","content/en/course-seo.js","content/en/enquiry.js","content/en/privacy.js","content/en/scaffolding.js","content/en/training.js","content/ms/enquiry.js","content/ms/privacy.js","content/ms/training.js","content/ms/w27.js","data/courseCatalog.js","data/faq.js","data/industries.js","scripts/w27-ms-contract.mts","scripts/w27-c1-contract.mts","scripts/training-catalogue-contract.mts","scripts/course-session-map-contract.mts","scripts/w27-d6-layer.mts","scripts/w27-d6-batch.mts","scripts/w27-d6-suite.mts","scripts/w27-d6-pins.json","scripts/w27-d1-contract.mts","scripts/w3-public-content-contract.mts","scripts/scaffolding-category-contract.mts","scripts/s6-content-contract.mts","scripts/w6seo-a1-contract.mts","scripts/ft1a-course-page-contract.mts","scripts/w8h-homepage-contract.mts","scripts/w27-legacy-unreferenced-contract.mts","scripts/w27-approved.test.mts","scripts/w27-legacy-unreferenced.test.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]) all.set(p, all.get(p) ?? (sh(["ls-tree",W27_PIN,"--",":(literal)" + p]).trim() ? "M" : "A"));
  assert.deepEqual([...w27WorktreeNameStatus(root,W27_PIN)].sort(), [...all].map(([p,m]) => m+"\t"+p).sort());
  assert.ok(w27WorktreeProblems(root).length > 0, "unprojected D-6 must never pass a D-5-only guard");
});

test("W27 range (v4 3a): committed 10ba180c..HEAD is exactly the W27 manifest, content-checked (before a commit: nothing committed)", () => {
  if (committed()) {
    verifyD6Scope(process.env.W27_D6_ANCHOR ?? "");
    assert.deepEqual(w27CommittedProblems(root, "821c74af98876957d2d4d47dd84cc5d9d30e2438"), []);
    if (sh(["rev-parse","HEAD"]).trim() === "821c74af98876957d2d4d47dd84cc5d9d30e2438") assert.deepEqual(w27CommittedProblems(root), []);
    else assert.ok(w27CommittedProblems(root).length > 0, "raw D-6 rejected by D-5");
  }
  else assert.equal(sh(["diff", "--no-renames", "--name-status", W27_PIN, "HEAD"]), "", "HEAD is 10ba180c: the committed W27 range is empty");
});

test("W27 range (v4 3b/3c): package.json and every earlier scripts/*-approved.mts equal 10ba180c, at HEAD and in the working tree", () => {
  assert.deepEqual(w27InvariantProblems(root, null), []);
  assert.deepEqual(w27InvariantProblems(root, "HEAD"), []);
});

test("W27 range (v4 3d): e45dd30a..HEAD and e45dd30a..working tree are exactly the D1 paths and the W27 paths; the D1 manifest holds at 10ba180c", () => {
  assert.deepEqual(sfux02D1CommittedProblems(root, W27_PIN), [], "D1 range e45dd30a..10ba180c");
  const d1 = new Set(names(sh(["diff", "--no-renames", "--name-status", D1_PIN, W27_PIN]).split("\n").filter(Boolean)));
  const both = (w27: string[]) => [...new Set([...d1, ...w27])].sort();
  const headRange = names(sh(["diff", "--no-renames", "--name-status", D1_PIN, "HEAD"]).split("\n").filter(Boolean)).sort();
  assert.deepEqual(headRange, both(names(sh(["diff", "--no-renames", "--name-status", W27_PIN, "HEAD"]).split("\n").filter(Boolean))), "committed");
  assert.deepEqual([...new Set(names(w27WorktreeNameStatus(root, D1_PIN)))].sort(), both(names(w27WorktreeNameStatus(root, W27_PIN))), "working tree");
});

test("W27 range negative: one changed byte, a missing, extra (D1 content, earlier layer, new admin file) or renamed path, a wrong status, a malformed table or a wrong pin each fail", () => {
  const table = w27RangeTable()!;
  assert.ok(table && table.size === W27_ENTRIES.length + W27_RANGE_EXTRA.length, "table well formed");
  const lines = [...[...table].map(([p, e]) => `${e.status}\t${p}`), `A\t${W27_SELF}`];
  const blobOf = (p: string) => table.get(p)?.blob ?? null;
  assert.deepEqual(w27RangeProblems(lines, blobOf), []);
  for (const p of [PAGE, "scripts/sfux02-d1-approved.test.mts", "components/HtmlLang.js", "vercel.json"]) {
    assert.ok(table.has(p), `${p} listed`);
    assert.deepEqual(w27RangeProblems(lines, (q) => (q === p ? "0".repeat(40) : blobOf(q))), [`different content: ${p}`], `${p} one byte`);
    assert.deepEqual(w27RangeProblems(lines.filter((l) => !l.endsWith(`\t${p}`)), blobOf), [`missing path: ${p}`], `${p} missing`);
    assert.equal(w27RangeProblems(lines.map((l) => (l.endsWith(`\t${p}`) ? l.replace(/^[AM]/, (s) => (s === "A" ? "M" : "A")) : l)), blobOf).length, 1, `${p} wrong status`);
  }
  for (const extra of ["M\tlib/sales/sponsorships.ts" /* v4 (i) D1 content path */, "M\tscripts/sfft02-w3-approved.mts" /* v4 (ii) earlier layer */, "A\tapp/admin/(protected)/w27-extra/page.tsx" /* v4 (iii) */, "M\tpackage.json", "D\tapp/page.js"]) {
    assert.ok(w27RangeProblems([...lines, extra], blobOf).length >= 1, extra);
  }
  assert.deepEqual(w27RangeProblems([...lines, "R100\tapp/page.js\tapp/page2.js"], blobOf), ["unexpected line: R100\tapp/page.js\tapp/page2.js"], "rename line");
  assert.equal(w27RangeProblems(lines.map((l) => (l.endsWith(`\t${W27_SELF}`) ? `M\t${W27_SELF}` : l)), blobOf).length, 1, "self status");
  assert.deepEqual(w27RangeProblems(lines, blobOf, [...W27_RANGE_EXTRA, W27_RANGE_EXTRA[0]]), ["W27 range table malformed"], "duplicate row");
  assert.deepEqual(w27RangeProblems(lines, blobOf, [...W27_RANGE_EXTRA, { status: "A", path: W27_SELF, blob: "0".repeat(40) }]), ["W27 range table malformed"], "self row");
  assert.deepEqual(w27RangeProblems(lines, blobOf, [...W27_RANGE_EXTRA, { status: "A", path: "app/*.js", blob: "0".repeat(40) }]), ["W27 range table malformed"], "wildcard row");
  for (const pin of ["0".repeat(40), "HEAD", W27_PIN.slice(0, 8)]) {
    assert.deepEqual(w27CommittedProblems(root, "HEAD", pin), [`pin not found: ${pin}`], `committed pin ${pin}`);
    assert.deepEqual(w27WorktreeProblems(root, pin), [`pin not found: ${pin}`], `worktree pin ${pin}`);
  }
  assert.ok(w27WorktreeProblems(root, D1_PIN).length > 0, "wrong base (e45dd30a)");
});
