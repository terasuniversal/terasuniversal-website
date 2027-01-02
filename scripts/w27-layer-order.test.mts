import { d5 } from "./w27-d6-layer.mts";
// W27 P2-a (OWNER GO "W27 P2 LOCAL COMPLETION", D-1): proves that the seven older approval-layer readers changed for W27
// carry ONLY the required ordering: one import of revertW27 and one revertW27(...) applied first, directly to the file
// text, before the layer's own reverts. No assertion is added, removed or weakened. Positive, negative and LF/CRLF tests.
// Run: node --experimental-transform-types --test scripts/w27-layer-order.test.mts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { W27_CHANGED, W27_PIN, revertW27 } from "./w27-approved.mts";
import { revertPublicFirst } from "./public-first-approved.mts";
import { revertW27D1 } from "./w27-d1-approved.mts"; // W27 D-1 is later: the W27 ordering below is proven on the files before it

const rootPath = fileURLToPath(new URL("../", import.meta.url));
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (p: string) => revertW27D1(p, d6HistoricalInput(p, readFileSync(new URL(p, new URL("../", import.meta.url)), "utf8")));
const pinned = (p: string) => execFileSync("git", ["show", `${W27_PIN}:${p}`], { cwd: rootPath, encoding: "utf8" });
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const crlf = (s: string) => lf(s).replace(/\n/g, "\r\n");

// The seven layer readers (the B-5 A-items A1 and A3-A7 carry their own reviewed checks and are not in this list).
export const W27_LAYER_READERS = Object.freeze([
  "scripts/ft1r1-foundation.test.mts", "scripts/inv-a1-foundation.test.mts", "scripts/sfft02-approved.test.mts",
  "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts",
]);
// GO-W27-D1-CONTRACT-COMPATIBILITY-LOCAL (Owner, 21 Dec 2026): the D1 layer test reads the working tree directly in two
// tests; W27 wraps exactly those two readers (and nothing else) so that D1's own reverts see the 10ba180c content.
export const W27_D1_READER = "scripts/sfux02-d1-approved.test.mts";
const D1_IMPORT = /^import \{ revertW27 \} from "\.\/w27-approved\.mts"; \/\/ W27 is later than SF-UX02 D1: undone first, in the two D1 readers below only\n/gm;
const D1_WRAPS = ["revertW27(p, read(p))", "revertW27(W10UX_FOUNDATION, read(W10UX_FOUNDATION))"];
// GO-W27-D1-HEAD-CHECK-LOCAL v4 (Owner, canonical 5276ac6a): the D1 reader's former HEAD checks are bound to the D1 commit on main
// (10ba180c), exactly these texts as [bound, released main]; only the two "HEAD" negative inputs (bad baseline, symbolic pin) remain.
export const D1_HEAD_BINDINGS: readonly (readonly [string, string])[] = Object.freeze([
  ["import { revertW27 } from \"./w27-approved.mts\"; // W27 is later than SF-UX02 D1: undone first, in the two D1 readers below only\nconst SFUX02_D1_MAIN = \"10ba180c7e5ccfe0528c6fb188a064d372d67a8c\"; // GO-W27-D1-HEAD-CHECK-LOCAL v4: the D1 commit on main; the former HEAD checks below are bound to it (W27 guards 10ba180c..HEAD)\n", "import { revertW27 } from \"./w27-approved.mts\"; // W27 is later than SF-UX02 D1: undone first, in the two D1 readers below only\n"],
  ["    assert.equal(e.approved_blob, blobAt(SFUX02_D1_MAIN, e.path), `${e.path}: N-5 does not change a D1 path`);\n", "    assert.equal(e.approved_blob, blobAt(\"HEAD\", e.path), `${e.path}: N-5 does not change a D1 path`);\n"],
  ["  assert.deepEqual(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN), []);\n", "  assert.deepEqual(sfux02D1CommittedProblems(root), []);\n"],
  ["  const lines = raw([\"diff\", \"--no-renames\", \"--name-status\", SFUX02_D1_PIN, SFUX02_D1_MAIN]).split(\"\\n\").filter(Boolean);\n  const blobOf = (p: string) => blobAt(SFUX02_D1_MAIN, p);\n", "  const lines = raw([\"diff\", \"--no-renames\", \"--name-status\", SFUX02_D1_PIN, \"HEAD\"]).split(\"\\n\").filter(Boolean);\n  const blobOf = (p: string) => blobAt(\"HEAD\", p);\n"],
  ["    const changed = gitBlob(flip(at(SFUX02_D1_MAIN, p)));\n", "    const changed = gitBlob(flip(at(\"HEAD\", p)));\n"],
  ["  assert.deepEqual(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, ZERO), [`pin not found: ${ZERO}`], \"missing pin\");\n  assert.ok(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, SFFT02_W3_PIN).length > 0, \"wrong base (W2 release)\");\n  assert.ok(sfux02D1CommittedProblems(root, SFUX02_D1_MAIN, SFUX02_D1_RELEASE).length > 0, \"wrong base (64623341)\");\n", "  assert.deepEqual(sfux02D1CommittedProblems(root, \"HEAD\", ZERO), [`pin not found: ${ZERO}`], \"missing pin\");\n  assert.ok(sfux02D1CommittedProblems(root, \"HEAD\", SFFT02_W3_PIN).length > 0, \"wrong base (W2 release)\");\n  assert.ok(sfux02D1CommittedProblems(root, \"HEAD\", SFUX02_D1_RELEASE).length > 0, \"wrong base (64623341)\");\n"],
  ["  assert.equal(blobAt(SFUX02_D1_MAIN, \"package.json\"), blobAt(SFUX02_D1_RELEASE, \"package.json\"), \"package.json unchanged by N-5\");\n  for (const f of raw([\"ls-tree\", \"--name-only\", SFUX02_D1_MAIN, \"scripts/\"]).split(\"\\n\").filter(Boolean).map((q) => q.slice(\"scripts/\".length)).filter((n) => n.endsWith(\"-approved.mts\") && `scripts/${n}` !== SFUX02_D1_SELF)) {\n    assert.equal(blobAt(SFUX02_D1_MAIN, `scripts/${f}`), blobAt(SFUX02_D1_PIN, `scripts/${f}`), `scripts/${f} unchanged`);\n", "  assert.equal(blobAt(\"HEAD\", \"package.json\"), blobAt(SFUX02_D1_RELEASE, \"package.json\"), \"package.json unchanged by N-5\");\n  for (const f of readdirSync(join(rootPath, \"scripts\")).filter((n) => n.endsWith(\"-approved.mts\") && `scripts/${n}` !== SFUX02_D1_SELF)) {\n    assert.equal(blobAt(\"HEAD\", `scripts/${f}`), blobAt(SFUX02_D1_PIN, `scripts/${f}`), `scripts/${f} unchanged`);\n"],
]);
// GO-W27-HTMLLANG-PREP-LOCAL (Owner, 21 Dec 2026): three older contracts read app/layout.js; W27 wraps exactly that one
// reader in each (and nothing else) so their own reverts and their literal see the 10ba180c layout.
export const W27_HTMLLANG_READERS: Readonly<Record<string, string>> = Object.freeze({
  "scripts/font-assets-contract.mts": 'revertW27("app/layout.js", rootLayout)',
  "scripts/public-first-launch-contract.mts": "revertW27(path, text(path))",
  "scripts/w4a-remediation-contract.mts": "revertW27(path, read(path))",
});
const HTMLLANG_IMPORT = /^import \{ revertW27 \} from "\.\/w27-approved\.mts"; \/\/ W27 P2-f \(HtmlLang\) is later: undone first, in the one app\/layout\.js reader below only\n/gm;
// W27 C-1A (Owner, 24 Dec 2026): the W9-G1 contract pins app/sitemap.js; W27 wraps exactly that one reader so that its unchanged
// hash sees the 10ba180c sitemap. Older layers (F-T1-r1, SF-FT02) restore this script, so it is listed and checked like the others.
export const W27_C1_READERS: Readonly<Record<string, string>> = Object.freeze({ "scripts/w9g1-ebook-lead-contract.mts": "revertW27(p, read(p))" });
const C1_IMPORT = /^import \{ revertW27 \} from "\.\/w27-approved\.mts"; \/\/ W27 C-1 is later: undone first, in the one reader below only\n/gm;
const ONE_WRAP_READERS = { ...W27_HTMLLANG_READERS, ...W27_C1_READERS };
const A_ITEMS = ["scripts/check-phase3-homepage-course-route.mts", "scripts/home-content-contract.mts", "scripts/premium-footer-contract.mts",
  "scripts/premium-header-pilot-contract.mts", "scripts/public-design-foundation-contract.mts", "scripts/w8h-homepage-contract.mts"];
const IMPORT = /^import \{ revertW27 \} from "\.\/w27-approved\.mts"; \/\/ W27 P2-a is later than SF-FT02 W3: undone first(?:, in read\(\))?\n/gm;
const ASSERTIONS = /\bassert(?:\.\w+)?\s*\(|\bcheck\s*\(|\btest\s*\(/g;

/** Removes the one revertW27(arg, inner) wrapper, keeping inner; returns null if the call is not well formed. */
function unwrap(text: string): { out: string; arg: string; inner: string } | null {
  const at = text.indexOf("revertW27(");
  if (at < 0) return null;
  const open = at + "revertW27".length;
  let depth = 0, comma = -1, close = -1;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "(") depth++;
    else if (c === ")") { depth--; if (depth === 0) { close = i; break; } }
    else if (c === "," && depth === 1 && comma < 0) comma = i;
  }
  if (comma < 0 || close < 0) return null;
  const arg = text.slice(open + 1, comma).trim();
  const inner = text.slice(comma + 1, close).replace(/^ /, "");
  return { out: text.slice(0, at) + inner + text.slice(close + 1), arg, inner };
}

/** Every way a layer reader can differ from "pin + the required W27 ordering" (empty = exactly the ordering). */
export function layerOrderViolations(path: string, text: string, pin: string): string[] {
  const bad: string[] = [];
  const t = lf(text);
  const imports = t.match(IMPORT) ?? [];
  if (imports.length !== 1) bad.push(`${path}: ${imports.length} revertW27 imports (expected 1)`);
  const body = t.replace(IMPORT, "");
  const calls = body.split("revertW27(").length - 1;
  if (calls !== 1) bad.push(`${path}: ${calls} revertW27 calls (expected 1)`);
  const u = unwrap(body);
  if (!u) return [...bad, `${path}: no well-formed revertW27 call`];
  if (!["p", "W10UX_FOUNDATION"].includes(u.arg)) bad.push(`${path}: revertW27 path argument is ${u.arg}`);
  if (/revert\w*\(/.test(u.inner)) bad.push(`${path}: revertW27 is not applied first (it wraps another revert)`);
  if (!/readFileSync\(|^t$/.test(u.inner.trim())) bad.push(`${path}: revertW27 does not wrap the file text`);
  if (u.out !== lf(pin)) bad.push(`${path}: differs from the released main beyond the W27 ordering`);
  const count = (s: string) => (s.match(ASSERTIONS) ?? []).length;
  if (count(t) !== count(lf(pin))) bad.push(`${path}: assertion count ${count(t)} != ${count(lf(pin))}`);
  return bad;
}

test("D-1 scope: exactly seven layer readers, all covered by the content-gated W27 table; 18 scripts = 6 A-items + 7 readers + the D1 test reader + 3 HtmlLang readers + 1 C-1 reader", () => {
  assert.equal(W27_LAYER_READERS.length, 7);
  const scripts = W27_CHANGED.filter((p) => p.startsWith("scripts/"));
  assert.deepEqual(scripts, [...A_ITEMS, ...W27_LAYER_READERS, W27_D1_READER, ...Object.keys(ONE_WRAP_READERS)].sort());
  assert.ok(!W27_CHANGED.includes("scripts/w8h-approved.mts"), "A2 unchanged");
  // Only the seven readers are pure ordering changes; every A-item carries reviewed checks of its own.
  for (const p of A_ITEMS) assert.notDeepEqual(layerOrderViolations(p, read(p), pinned(p)), [], `${p} is not ordering-only`);
});

test("D-1 positive: each reader is the released main plus only the W27 ordering (LF and CRLF)", () => {
  for (const p of W27_LAYER_READERS) {
    assert.deepEqual(layerOrderViolations(p, read(p), pinned(p)), [], p);
    assert.deepEqual(layerOrderViolations(p, crlf(read(p)), pinned(p)), [], `${p} (CRLF)`);
  }
});

test("D-1 revert: revertW27 restores each reader to the pinned bytes, keeping LF or CRLF", () => {
  for (const p of W27_LAYER_READERS) {
    assert.equal(revertW27(p, lf(read(p))), lf(pinned(p)), p);
    assert.equal(revertW27(p, crlf(read(p))), crlf(pinned(p)), `${p} (CRLF)`);
  }
});

test("D-1 negative: wrapper dropped, order reversed, doubled, wrong path, weakened or extra assertion, import changed", () => {
  const p = "scripts/ft1r1-foundation.test.mts";
  const cur = lf(read(p)), pin = lf(pinned(p));
  const readLine = cur.split("\n").find((l) => l.startsWith("const read = "))!;
  const mutants: [string, string, RegExp][] = [
    ["wrapper dropped (import only)", cur.replace(readLine, pin.split("\n").find((l) => l.startsWith("const read = "))!), /0 revertW27 calls/],
    ["order reversed (W27 outermost)", cur.replace(readLine, 'const read = (p: string) => revertW27(p, revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), "utf8").replace(/\\r\\n/g, "\\n"))));'), /not applied first/],
    ["doubled", cur.replace("revertW27(p, ", "revertW27(p, revertW27(p, ").replace(/\)\)\)\);$/m, ")))));"), /2 revertW27 calls/],
    ["wrong path argument", cur.replace("revertW27(p, ", 'revertW27("app/page.js", '), /path argument/],
    ["weakened assertion", cur.replace(/assert\.equal\(/, "void ("), /beyond the W27 ordering|assertion count/],
    ["extra assertion", `${cur}\nassert.ok(true);\n`, /beyond the W27 ordering|assertion count/],
    ["import comment changed", cur.replace("SF-FT02 W3: undone first, in read()", "SF-FT02 W3: undone first in read"), /0 revertW27 imports/],
    ["import doubled", cur.replace(/^(import \{ revertW27 \}.*\n)/m, "$1$1"), /2 revertW27 imports/],
  ];
  for (const [name, text, why] of mutants) {
    assert.notEqual(text, cur, `${name}: mutation applied`);
    const bad = layerOrderViolations(p, text, pin);
    assert.ok(bad.some((b) => why.test(b)), `${name}: ${bad.join("; ") || "not detected"}`);
    assert.ok(layerOrderViolations(p, crlf(text), pin).some((b) => why.test(b)), `${name} (CRLF): not detected`);
    assert.throws(() => revertW27(p, text), /not the approved content/, `${name}: revertW27 must refuse it`);
  }
  // The W9-G3 reader (W10UX_FOUNDATION form) is checked the same way.
  const g = "scripts/w9g3-ebook-contract.mts";
  const reversed = lf(read(g)).replace("revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertSfux02D1Foundation(revertW27(W10UX_FOUNDATION, t))))))))",
    "revertW27(W10UX_FOUNDATION, revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertSfux02D1Foundation(t))))))))");
  assert.notEqual(reversed, lf(read(g)));
  assert.ok(layerOrderViolations(g, reversed, pinned(g)).some((b) => /not applied first/.test(b)));
  assert.throws(() => revertW27(g, reversed), /not the approved content/);
});

/** Every way the D1 test reader can differ from "pin + exactly the two W27 reader wraps and one import" (empty = exact). */
export function d1ReaderViolations(text: string, pin: string): string[] {
  const bad: string[] = [];
  const t = lf(text);
  let unbound = t;
  for (const [bound, original] of D1_HEAD_BINDINGS) {
    if (unbound.split(bound).length !== 2) { bad.push(`${W27_D1_READER}: v4 binding not found exactly once: ${bound.trim().slice(0, 60)}`); continue; }
    unbound = unbound.replace(bound, () => original);
  }
  const heads = t.split('"HEAD"').length - 1;
  if (heads !== 2) bad.push(`${W27_D1_READER}: ${heads} "HEAD" literals (expected only the 2 negative inputs)`);
  const imports = unbound.match(D1_IMPORT) ?? [];
  if (imports.length !== 1) bad.push(`${W27_D1_READER}: ${imports.length} revertW27 imports (expected 1)`);
  let body = unbound.replace(D1_IMPORT, "");
  const calls = body.split("revertW27(").length - 1;
  if (calls !== D1_WRAPS.length) bad.push(`${W27_D1_READER}: ${calls} revertW27 calls (expected ${D1_WRAPS.length})`);
  for (const w of D1_WRAPS) {
    if (body.split(w).length !== 2) { bad.push(`${W27_D1_READER}: wrap ${w} not found exactly once`); continue; }
    body = body.replace(w, w.slice(w.indexOf(", ") + 2, -1));
  }
  if (body !== lf(pin)) bad.push(`${W27_D1_READER}: differs from the released main beyond the two W27 reader wraps and the v4 bindings`);
  const count = (s: string) => (s.match(ASSERTIONS) ?? []).length;
  if (count(t) !== count(lf(pin))) bad.push(`${W27_D1_READER}: assertion count ${count(t)} != ${count(lf(pin))}`);
  return bad;
}

test("D-2 D1 reader: the released main plus only one import, the two reader wraps and the v4 HEAD bindings; revertW27 restores it exactly (LF and CRLF)", () => {
  const p = W27_D1_READER, cur = lf(read(p)), pin = lf(pinned(p));
  assert.deepEqual(d1ReaderViolations(cur, pin), []);
  assert.deepEqual(d1ReaderViolations(crlf(cur), pin), [], "CRLF");
  assert.equal(revertW27(p, cur), pin);
  assert.equal(revertW27(p, crlf(cur)), crlf(pin));
  assert.throws(() => revertW27(p, cur + cur), /not the approved content/, "doubled file refused");
});

test("D-2 D1 reader negative: wrap dropped, doubled, extra wrap, import changed or doubled, weakened or extra assertion, v4 binding undone, moved or added", () => {
  const p = W27_D1_READER, cur = lf(read(p)), pin = lf(pinned(p));
  const mutants: [string, string, RegExp][] = [
    ["first wrap dropped", cur.replace(D1_WRAPS[0], "read(p)"), /revertW27 calls|not found exactly once/],
    ["second wrap dropped", cur.replace(D1_WRAPS[1], "read(W10UX_FOUNDATION)"), /revertW27 calls|not found exactly once/],
    ["wrap doubled", cur.replace(D1_WRAPS[0], "revertW27(p, revertW27(p, read(p)))"), /revertW27 calls/],
    ["extra wrap on S6", cur.replace("revertSfux02D1S6(read(S6))", "revertSfux02D1S6(revertW27(S6, read(S6)))"), /revertW27 calls|beyond the two/],
    ["import comment changed", cur.replace("in the two D1 readers below only", "in read()"), /0 revertW27 imports/],
    ["import doubled", cur.replace(/^(import \{ revertW27 \}.*\n)/m, "$1$1"), /2 revertW27 imports/],
    ["weakened assertion", cur.replace(/assert\.equal\(/, "void ("), /beyond the two|assertion count/],
    ["extra assertion", `${cur}\nassert.ok(true);\n`, /beyond the two|assertion count/],
    ["v4 binding reverted to HEAD", cur.replace("blobAt(SFUX02_D1_MAIN, e.path)", 'blobAt("HEAD", e.path)'), /v4 binding not found|"HEAD" literals/],
    ["D1 main constant moved", cur.replace('const SFUX02_D1_MAIN = "10ba180c7e5ccfe0528c6fb188a064d372d67a8c"', 'const SFUX02_D1_MAIN = "e45dd30a006e85727c9994894dcc7a99ccbd98c3"'), /v4 binding not found/],
    ["extra HEAD check", cur.replace('blobAt(SFUX02_D1_RELEASE, "package.json")', 'blobAt("HEAD", "package.json")'), /"HEAD" literals|beyond the two/],
    ["ls-tree back to the working directory", cur.replace('raw(["ls-tree", "--name-only", SFUX02_D1_MAIN, "scripts/"])', 'raw(["ls-tree", "--name-only", "HEAD", "scripts/"])'), /v4 binding not found|"HEAD" literals/],
  ];
  for (const [name, text, why] of mutants) {
    assert.notEqual(text, cur, `${name}: mutation applied`);
    const bad = d1ReaderViolations(text, pin);
    assert.ok(bad.some((b) => why.test(b)), `${name}: ${bad.join("; ") || "not detected"}`);
    assert.ok(d1ReaderViolations(crlf(text), pin).some((b) => why.test(b)), `${name} (CRLF): not detected`);
    assert.throws(() => revertW27(p, text), /not the approved content/, `${name}: revertW27 must refuse it`);
  }
  assert.throws(() => revertW27(p, pin), /not the approved content/, "the unwrapped 10ba180c file is not the approved content");
});

/** Every way an HtmlLang reader can differ from "pin + one import + exactly its one revertW27 wrap" (empty = exact). */
export function htmlLangReaderViolations(path: string, text: string, pin: string): string[] {
  const bad: string[] = [];
  const wrap = ONE_WRAP_READERS[path];
  if (!wrap) return [`${path}: not an HtmlLang reader`];
  const t = lf(text);
  const IMPORT_LINE = path in W27_C1_READERS ? C1_IMPORT : HTMLLANG_IMPORT;
  const imports = t.match(IMPORT_LINE) ?? [];
  if (imports.length !== 1) bad.push(`${path}: ${imports.length} revertW27 imports (expected 1)`);
  let body = t.replace(IMPORT_LINE, "");
  const calls = body.split("revertW27(").length - 1;
  if (calls !== 1) bad.push(`${path}: ${calls} revertW27 calls (expected 1)`);
  if (body.split(wrap).length !== 2) bad.push(`${path}: wrap ${wrap} not found exactly once`);
  else body = body.replace(wrap, wrap.slice(wrap.indexOf(", ") + 2, -1));
  if (body !== lf(pin)) bad.push(`${path}: differs from the released main beyond the one W27 reader wrap`);
  const count = (s: string) => (s.match(ASSERTIONS) ?? []).length;
  if (count(t) !== count(lf(pin))) bad.push(`${path}: assertion count ${count(t)} != ${count(lf(pin))}`);
  return bad;
}

test("D-3 HtmlLang readers: released main plus one import and one wrap each; revertW27 restores them exactly (LF and CRLF)", () => {
  for (const p of Object.keys(ONE_WRAP_READERS)) {
    const cur = lf(read(p)), pin = lf(pinned(p));
    assert.deepEqual(htmlLangReaderViolations(p, cur, pin), [], p);
    assert.deepEqual(htmlLangReaderViolations(p, crlf(cur), pin), [], `${p} (CRLF)`);
    assert.equal(revertW27(p, cur), pin, p);
    assert.equal(revertW27(p, crlf(cur)), crlf(pin), `${p} (CRLF)`);
    assert.throws(() => revertW27(p, pin), /not the approved content/, `${p}: the 10ba180c file is not the approved content`);
  }
  // app/layout.js: the HtmlLang change reverts to the 10ba180c layout byte for byte
  const L = "app/layout.js";
  assert.equal(revertW27(L, lf(read(L))), lf(pinned(L)));
  assert.equal(revertW27(L, crlf(read(L))), crlf(pinned(L)));
  assert.throws(() => revertW27(L, lf(pinned(L))), /not the approved content/);
  assert.throws(() => revertW27(L, lf(read(L)).replace('<HtmlLang className=', '<HtmlLang lang="en" className=')), /not the approved content/);
});

test("D-3 HtmlLang readers negative: wrap dropped, doubled, moved, import changed or doubled, weakened or extra assertion", () => {
  for (const [p, wrap] of Object.entries(ONE_WRAP_READERS)) {
    const cur = lf(read(p)), pin = lf(pinned(p));
    const inner = wrap.slice(wrap.indexOf(", ") + 2, -1);
    const mutants: [string, string, RegExp][] = [
      ["wrap dropped", cur.replace(wrap, inner), /revertW27 calls|not found exactly once/],
      ["wrap doubled", cur.replace(wrap, wrap.replace(inner, wrap)), /revertW27 calls/],
      ["import comment changed", cur.replace(/in the one (?:app\/layout\.js )?reader below only/, "in read()"), /0 revertW27 imports/],
      ["import doubled", cur.replace(/^(import \{ revertW27 \}.*\n)/m, "$1$1"), /2 revertW27 imports/],
      ["weakened assertion", cur.replace(/assert(?:\.\w+)?\(/, "void ("), /beyond the one|assertion count/],
      ["extra assertion", `${cur}\nassert(true, "x");\n`, /beyond the one|assertion count/],
    ];
    for (const [name, text, why] of mutants) {
      assert.notEqual(text, cur, `${p} ${name}: mutation applied`);
      const bad = htmlLangReaderViolations(p, text, pin);
      assert.ok(bad.some((b) => why.test(b)), `${p} ${name}: ${bad.join("; ") || "not detected"}`);
      assert.ok(htmlLangReaderViolations(p, crlf(text), pin).some((b) => why.test(b)), `${p} ${name} (CRLF): not detected`);
      assert.throws(() => revertW27(p, text), /not the approved content/, `${p} ${name}: revertW27 must refuse it`);
    }
  }
});


// OWNER Addendum 1 B–D + Clarification 3 (2eda4fb7). Exercise the actual Round 1 check in isolation:
// run the check source from the pinned/current contract with controlled layout text, no working-tree mutation.
const ROUND1_CONTRACT = "scripts/public-design-foundation-contract.mts";
const ROUND1_LAYOUT = "app/layout.js";
const ROUND1_NAME = "Round 1: app/layout.js changes only the two JSON-LD email values";
const ROUND1_BEFORE = 'revertPublicFirst("app/layout.js", read("app/layout.js").replace(/\\r\\n/g, "\\n"))';
const ROUND1_AFTER = 'revertPublicFirst("app/layout.js", revertW27("app/layout.js", read("app/layout.js")).replace(/\\r\\n/g, "\\n"))';
function round1Source(source: string): string {
  const text = lf(source);
  const start = `check("${ROUND1_NAME}", () => {`;
  const next = '\ncheck("Round 1: API route changes never touch recipients, email sending, persistence RPCs or rate limiting"';
  assert.equal(text.split(start).length, 2, "exactly one Round 1 layout check");
  const a = text.indexOf(start), b = text.indexOf(next, a);
  assert.ok(b > a, "Round 1 check boundary");
  return text.slice(a, b);
}
function round1Detail(source: string, layout: string): string | null {
  const baseLayout = pinned(ROUND1_LAYOUT);
  let calls = 0, detail: string | null = null;
  const check = (name: string, fn: () => void) => {
    assert.equal(name, ROUND1_NAME);
    calls++;
    try { fn(); } catch (error) { detail = (error as Error).message.split("\n")[0]; }
  };
  const git = (args: string[]) => {
    assert.deepEqual(args, ["show", `${W27_PIN}:app/layout.js`]);
    return baseLayout;
  };
  const readLayout = (path: string) => { assert.equal(path, ROUND1_LAYOUT); return layout; };
  // Only the actual check body is evaluated, with the same functions the contract uses and a synthetic read.
  new Function("check", "git", "read", "CONTRACT_BASE", "revertPublicFirst", "revertW27", "assert", round1Source(source))(
    check, git, readLayout, W27_PIN, revertPublicFirst, revertW27, assert);
  assert.equal(calls, 1);
  return detail;
}
function requireRound1Wrapper(source: string, base: string): void {
  const before = round1Source(base);
  assert.equal(before.split(ROUND1_BEFORE).length, 2);
  assert.equal(round1Source(source), before.replace(ROUND1_BEFORE, ROUND1_AFTER), "only the named W27 Round 1 reader wrap is allowed");
}
test("Adendum 1 B/D.1: exact Round 1 wrapper, pinned identity and baseline failure detail (LF and CRLF)", () => {
  const base = pinned(ROUND1_CONTRACT), current = read(ROUND1_CONTRACT);
  const baseLayout = pinned(ROUND1_LAYOUT), currentLayout = read(ROUND1_LAYOUT);
  for (const eol of [lf, crlf]) {
    requireRound1Wrapper(eol(current), base);
    assert.equal(revertW27(ROUND1_CONTRACT, eol(current)), eol(base));
    const expected = round1Detail(base, eol(baseLayout));
    assert.equal(expected, '+  metadataBase: new URL("https://terasuniversal.com.my"),');
    assert.equal(round1Detail(current, eol(currentLayout)), expected);
  }
});
test("Penjelasan 3 D.2(i): an extra non-W27 line at either end fails Round 1 with different rejection detail (LF and CRLF)", () => {
  const base = pinned(ROUND1_CONTRACT), current = read(ROUND1_CONTRACT);
  const layout = lf(read(ROUND1_LAYOUT)), extra = "// W27 negative: unrelated extra line\n";
  for (const eol of [lf, crlf]) {
    const expected = round1Detail(base, eol(pinned(ROUND1_LAYOUT)));
    for (const mutated of [extra + layout, layout + extra]) {
      assert.notEqual(mutated, layout);
      const actual = round1Detail(current, eol(mutated));
      assert.notEqual(actual, null, "must fail Round 1");
      assert.notEqual(actual, expected, "must not hide the mutation behind the baseline detail");
      assert.match(actual!, /W27: app\/layout\.js is not the approved content/);
    }
  }
});
test("Adendum 1 D.2(ii/iii): one HtmlLang byte or a dropped Round 1 wrapper is detected (LF and CRLF)", () => {
  const base = pinned(ROUND1_CONTRACT), current = read(ROUND1_CONTRACT), layout = lf(read(ROUND1_LAYOUT));
  const changedLayout = layout.replace("<HtmlLang className=", "<HtmlLAng className=");
  assert.notEqual(changedLayout, layout);
  const dropped = current.replace(ROUND1_AFTER, ROUND1_BEFORE);
  assert.notEqual(dropped, current);
  for (const eol of [lf, crlf]) {
    assert.throws(() => revertW27(ROUND1_LAYOUT, eol(changedLayout)), /W27: app\/layout\.js is not the approved content/);
    assert.throws(() => requireRound1Wrapper(eol(dropped), base), /only the named W27 Round 1 reader wrap is allowed/);
    assert.throws(() => revertW27(ROUND1_CONTRACT, eol(dropped)), /not the approved content/);
    assert.notEqual(round1Detail(dropped, eol(layout)), round1Detail(base, eol(pinned(ROUND1_LAYOUT))));
  }
});
