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

const rootPath = fileURLToPath(new URL("../", import.meta.url));
const read = (p: string) => readFileSync(new URL(p, new URL("../", import.meta.url)), "utf8");
const pinned = (p: string) => execFileSync("git", ["show", `${W27_PIN}:${p}`], { cwd: rootPath, encoding: "utf8" });
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const crlf = (s: string) => lf(s).replace(/\n/g, "\r\n");

// The seven layer readers (the B-5 A-items A1 and A3-A7 carry their own reviewed checks and are not in this list).
export const W27_LAYER_READERS = Object.freeze([
  "scripts/ft1r1-foundation.test.mts", "scripts/inv-a1-foundation.test.mts", "scripts/sfft02-approved.test.mts",
  "scripts/sfft02-w2-approved.test.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts",
]);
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

test("D-1 scope: exactly seven layer readers, all covered by the content-gated W27 table; 13 scripts = 6 A-items + 7 readers", () => {
  assert.equal(W27_LAYER_READERS.length, 7);
  const scripts = W27_CHANGED.filter((p) => p.startsWith("scripts/"));
  assert.deepEqual(scripts, [...A_ITEMS, ...W27_LAYER_READERS].sort());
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
  const reversed = lf(read(g)).replace("revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertW27(W10UX_FOUNDATION, t)))))))",
    "revertW27(W10UX_FOUNDATION, revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(t)))))))");
  assert.notEqual(reversed, lf(read(g)));
  assert.ok(layerOrderViolations(g, reversed, pinned(g)).some((b) => /not applied first/.test(b)));
  assert.throws(() => revertW27(g, reversed), /not the approved content/);
});
