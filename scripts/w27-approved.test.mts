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
import { revertW8h } from "./w8h-approved.mts";

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8" });
const read = (p: string) => readFileSync(join(rootPath, p), "utf8").replace(/\r\n/g, "\n");
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]);
const PAGE = "app/page.js";
const STICKY = "components/StickyCta.js";
const SCRIPTS = ["scripts/check-phase3-homepage-course-route.mts", "scripts/ft1r1-foundation.test.mts", "scripts/home-content-contract.mts", "scripts/inv-a1-foundation.test.mts",
  "scripts/premium-footer-contract.mts", "scripts/premium-header-pilot-contract.mts", "scripts/public-design-foundation-contract.mts", "scripts/sfft02-approved.test.mts",
  "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/w8h-homepage-contract.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts"];

test("W27: the pinned baseline is one full commit and fails closed otherwise", () => {
  assert.equal(w27Baseline(root), W27_PIN);
  for (const bad of ["HEAD", "main", "origin/main", W27_PIN.slice(0, 8), W27_PIN.slice(0, 39), "0".repeat(40), W27_PIN.replace(/.$/, "0"), "", W27_PIN.toUpperCase(), `${W27_PIN}^`, `${W27_PIN}~1`]) {
    assert.equal(w27Baseline(root, bad), null, `pin "${bad}" must be refused`);
  }
});

test("W27: exactly the 15 exact paths (homepage, StickyCta, 13 contract scripts); base blob = the file at the pin", () => {
  const m = w27Entries();
  assert.ok(m, "entry table well formed");
  assert.deepEqual([...m!.keys()].sort(), [PAGE, STICKY, ...SCRIPTS].sort());
  assert.deepEqual(W27_CHANGED, [PAGE, STICKY, ...SCRIPTS].sort());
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
    [STICKY, sticky.replace('pathname === "/w27-preview"', 'pathname?.startsWith("/w27")')],
    [STICKY, sticky.replace("W27 P2-b (Owner decision B-5 (4))", "W27 P2-b")],
    [STICKY, at(W27_PIN, STICKY)],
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
