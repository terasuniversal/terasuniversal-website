import { d5 } from "./w27-d6-layer.mts";
/**
 * SF-FT02 W3 contract layer (scripts/sfft02-w3-approved.mts): the six exact W3 admin paths are exempt from the
 * foundation contract's changed-files assertion only with their exact approved content on the W2 release (1b0460f1),
 * the named edits undo to the W2 release exactly, and the earlier layers (W2, SF-FT02, INV-A1) are not changed.
 * Run: node --experimental-transform-types --no-warnings --test scripts/sfft02-w3-approved.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  revertSfft02W3, revertSfft02W3Foundation, SFFT02_W3_ADDED, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_CHANGED, SFFT02_W3_LIB, SFFT02_W3_PIN,
  sfft02W3AdminApproved, sfft02W3Baseline, sfft02W3ContentApproved, validateSfft02W3AdminEntries,
} from "./sfft02-w3-approved.mts";
import { revertSfft02W2Foundation, SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_CHANGED, SFFT02_W2_PIN, SFFT02_W2_S6_ENTRIES, sfft02W2AdminApproved } from "./sfft02-w2-approved.mts";
import { revertSfft02Foundation, SFFT02_PIN } from "./sfft02-approved.mts";
import { INV_A1_PATH, INV_A1_PIN, invA1Approved } from "./inv-a1-approved.mts";
import { W10UX_FOUNDATION } from "./w10ux-approved.mts";
import { revertSfux02D1 } from "./sfux02-d1-approved.mts"; // SF-UX02 D1 is later than W3: undone first, in read()
import { revertW27 } from "./w27-approved.mts"; // W27 P2-a is later than SF-FT02 W3: undone first, in read()

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8", env });
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (p: string) => revertSfux02D1(p, revertW27(p, d6HistoricalInput(p, readFileSync(join(rootPath, p), "utf8")).replace(/\r\n/g, "\n")));
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]).replace(/\r\n/g, "\n");
const blobAt = (rev: string, p: string) => sh(["rev-parse", `${rev}:${p}`]).trim();

const ADMIN_PATHS = [
  "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx",
  "app/admin/(protected)/invoices/[id]/page.tsx",
  "app/admin/(protected)/sales/leads/export/route.ts",
  "app/admin/(protected)/sales/reports/export/route.ts",
  "app/admin/invoice-pdf/[id]/page.tsx",
  "app/admin/receipt-pdf/[id]/page.tsx",
];
const PANEL = "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx";
const QR_ASSET = "public/documents/payment/teras-universal-duitnow-qr-code.png";

test("W3: the pin is the W2 release (main 1b0460f1) as one full commit, and fails closed otherwise", () => {
  assert.equal(SFFT02_W3_PIN, "1b0460f17d9bee6ea9624080ffc7be9b6c87b141");
  assert.equal(sfft02W3Baseline(root), SFFT02_W3_PIN);
  for (const bad of ["1b0460f1", "HEAD", "origin/main", "0".repeat(40), "", SFFT02_W3_PIN.toUpperCase()]) assert.equal(sfft02W3Baseline(root, bad), null, bad || "(empty)");
});

test("W3: exactly the 6 W3 admin paths; each base blob is the file at the W2 release; current content is the approved content", () => {
  assert.deepEqual(SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ADMIN_PATHS);
  for (const e of SFFT02_W3_ADMIN_ENTRIES) {
    assert.equal(e.base_blob, blobAt(SFFT02_W3_PIN, e.path), `${e.path} base = W2 release`);
    assert.equal(sh(["hash-object", "--", e.path]).trim(), e.approved_blob, `${e.path} on disk = approved blob`);
  }
  // The invoice print page starts from the approved Invoice A1 blob, the panel from the approved W2 blob.
  assert.equal(SFFT02_W3_ADMIN_ENTRIES.find((e) => e.path === INV_A1_PATH)?.base_blob, "1a69cf16cae1e2d018e7fc803f123df5f30ce40c");
  assert.equal(SFFT02_W3_ADMIN_ENTRIES.find((e) => e.path === PANEL)?.base_blob, "338f123862d67337f192288c9a245bf1c18895b7");
});

test("W3: the earlier layers, the A1 pin and the original QR asset are not changed (N116-5: a new A1 pin is a CANDIDATE only)", () => {
  for (const p of ["scripts/sfft02-w2-approved.mts", "scripts/sfft02-approved.mts", "scripts/inv-a1-approved.mts", "scripts/ft1r1-approved.mts", "scripts/w10ux-approved.mts", QR_ASSET]) {
    assert.equal(sh(["hash-object", "--", p]).trim(), blobAt(SFFT02_W3_PIN, p), `${p} unchanged`);
  }
  assert.equal(INV_A1_PIN, "54a76ef1bfdff6dfd5949826da3e429cf1e776c5");
});

test("W3: a malformed foundation table is refused as a whole (fail closed)", () => {
  const ok = SFFT02_W3_ADMIN_ENTRIES[0];
  assert.ok(validateSfft02W3AdminEntries(SFFT02_W3_ADMIN_ENTRIES));
  for (const bad of [
    [ok, ok],
    [{ ...ok, path: "app/admin/(protected)/invoices/*/page.tsx" }],
    [{ ...ok, path: "app/admin/../lib/supabase/server.ts" }],
    [{ ...ok, path: "lib/date-time.ts" }],
    [{ ...ok, path: "app/api/payments/toyyibpay/callback/route.ts" }],
    [{ ...ok, path: "./app/admin/invoice-pdf/[id]/page.tsx" }],
    [{ ...ok, base_blob: ok.approved_blob }],
    [{ ...ok, approved_blob: "x".repeat(40) }],
    [{ ...ok, approved_sha256: "0".repeat(63) }],
  ]) assert.equal(validateSfft02W3AdminEntries(bad), null, JSON.stringify(bad[0]).slice(0, 120));
});

test("W3: approved content is exempt; one changed byte, the W2 original, a missing file, a wrong base or a wrong pin is not", () => {
  for (const p of ADMIN_PATHS) {
    const text = read(p);
    assert.equal(sfft02W3AdminApproved(root, p, SFFT02_W3_PIN), true, `${p} approved`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, text.replace(/\n/g, "\r\n")), true, `${p} CRLF normalised`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, text + " "), false, `${p} one byte appended`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, at(SFFT02_W3_PIN, p)), false, `${p} released W2 original`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, null), false, `${p} missing`);
    assert.equal(sfft02W3ContentApproved(root, p, "0".repeat(40), text), false, `${p} unknown contract base`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, text, "0".repeat(40)), false, `${p} missing pin`);
    assert.equal(sfft02W3ContentApproved(root, p, SFFT02_W3_PIN, text, "HEAD"), false, `${p} symbolic pin`);
    assert.equal(sfft02W2AdminApproved(root, p, SFFT02_W3_PIN), false, `${p}: the W2 layer never approves W3 content`);
  }
  // The panel changed in W2: a contract base or pin before W2 (the W1 release) holds a different original, never hidden.
  assert.equal(sfft02W3AdminApproved(root, PANEL, SFFT02_W2_PIN), false, "pre-W2 contract base");
  assert.equal(sfft02W3ContentApproved(root, PANEL, SFFT02_W3_PIN, read(PANEL), SFFT02_W2_PIN), false, "pre-W2 pin");
  // The invoice page is never A1-approved with W3 content.
  assert.equal(invA1Approved(root, INV_A1_PATH, INV_A1_PIN), false, "INV-A1 never approves W3 content");
});

test("W3: exact paths only; no wildcard, directory, prefix, sibling or other layer's path", () => {
  for (const p of ["app/admin/invoice-pdf/[id]/page.tsx/", "./app/admin/invoice-pdf/[id]/page.tsx", "app/admin/invoice-pdf/[id]", "app/admin/invoice-pdf",
    "app/admin/invoice-pdf/*/page.tsx", "app/admin/**", "app/admin", "app/admin/invoice-pdf/[id]/Page.tsx", "app/admin/quotation-pdf/[id]/page.tsx",
    "app/admin/(protected)/invoices/page.tsx", "app/admin/(protected)/invoices/actions.ts", "app/admin/(protected)/sales/quotations/actions.ts",
    "lib/date-time.ts", "lib/sales/invoices.ts", "lib/supabase/database.types.ts", "components/admin/documents/DocumentHeader.tsx",
    "app\\admin\\invoice-pdf\\[id]\\page.tsx"]) {
    assert.equal(sfft02W3AdminApproved(root, p, SFFT02_W3_PIN), false, p);
  }
});

test("W3 named edits: exactly the listed files; reverting restores each at the W2 release exactly (LF and CRLF)", () => {
  assert.deepEqual(SFFT02_W3_CHANGED, [
    "scripts/ft1r1-foundation.test.mts", "scripts/inv-a1-foundation.test.mts", "scripts/public-design-foundation-contract.mts", "scripts/sfft02-approved.test.mts",
    "scripts/sfft02-w2-approved.test.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts",
  ]);
  for (const p of SFFT02_W3_CHANGED) {
    const now = read(p);
    assert.equal(revertSfft02W3(p, now), at(SFFT02_W3_PIN, p), `${p} LF`);
    assert.equal(revertSfft02W3(p, now.replace(/\n/g, "\r\n")), at(SFFT02_W3_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
  }
  assert.equal(revertSfft02W3("app/page.js", "x"), "x", "unrelated paths untouched");
  // Every modified tracked file is a named-edit file, a content-gated admin entry or a listed W3 library file ...
  const modified = sh(["diff", "--name-only", SFFT02_W3_PIN]).trim().split("\n").filter(Boolean);
  const gated = new Set([...SFFT02_W3_CHANGED, ...SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W3_LIB]);
  assert.deepEqual(modified.filter((p) => !gated.has(p)), [], "no unlisted modified file");
  // ... and every new file is a listed W3 addition.
  const untracked = sh(["ls-files", "--others", "--exclude-standard"]).trim().split("\n").filter(Boolean);
  const committedSincePin = sh(["diff", "--name-only", "--diff-filter=A", SFFT02_W3_PIN, "HEAD"]).trim().split("\n").filter(Boolean);
  assert.deepEqual([...untracked, ...committedSincePin].filter((p) => !SFFT02_W3_ADDED.includes(p)).sort(), [], "no unlisted new file");
});

test("W3 named edits fail closed: missing, doubled or altered edits throw", () => {
  for (const p of SFFT02_W3_CHANGED) {
    assert.throws(() => revertSfft02W3(p, at(SFFT02_W3_PIN, p)), /not found exactly once/, `${p} missing`);
    assert.throws(() => revertSfft02W3(p, read(p) + read(p)), /not found exactly once/, `${p} doubled`);
  }
  const f = read(W10UX_FOUNDATION);
  assert.throws(() => revertSfft02W3Foundation(f.replace("/* SF-FT02 W3 exact paths */", "/* SF-FT02 W3 exact paths */ || true")), /not found exactly once/);
  assert.throws(() => revertSfft02W3Foundation(f.replace("!sfft02W3AdminApproved(", "!String(path).startsWith(\"app/admin/\") || !sfft02W3AdminApproved(")), /not found exactly once/);
});

test("W3: only the changed-files assertion is relaxed; the new-files assertion and the PROTECTED list are unchanged", () => {
  const f = read(W10UX_FOUNDATION);
  assert.equal((f.match(/sfft02W3AdminApproved/g) || []).length, 2, "import + one filter");
  assert.ok(f.includes("  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\n  assert.deepEqual(outsideW3, [], outsideW3.join(\", \"));\n"));
  const pin = at(SFFT02_W3_PIN, W10UX_FOUNDATION);
  const newFiles = (t: string) => t.slice(t.indexOf("check(\"protected paths have no new files"), t.indexOf("check(\"header css: no token redefinitions"));
  assert.ok(newFiles(f).length > 100);
  assert.equal(newFiles(f), newFiles(pin), "new-files assertion unchanged");
  const protectedList = (t: string) => t.slice(t.indexOf("const PROTECTED"), t.indexOf("\n", t.indexOf("const PROTECTED")));
  assert.equal(protectedList(f), protectedList(pin), "PROTECTED list unchanged");
});

test("W3 layered revert chain: W3 -> W2 -> SF-FT02 reproduces each earlier foundation contract exactly", () => {
  const f = read(W10UX_FOUNDATION);
  const w2 = revertSfft02W3Foundation(f);
  assert.equal(w2, at(SFFT02_W3_PIN, W10UX_FOUNDATION), "W3 undone = W2 release form (main 1b0460f1)");
  const w1 = revertSfft02W2Foundation(w2);
  assert.equal(w1, at(SFFT02_W2_PIN, W10UX_FOUNDATION), "then W2 undone = W1 release form (main 93cd46a3)");
  assert.equal(revertSfft02Foundation(w1), at(SFFT02_PIN, W10UX_FOUNDATION), "then SF-FT02 undone = INV-A1 form (main 45689a06)");
  assert.throws(() => revertSfft02W2Foundation(f), /not found exactly once/, "W2 alone cannot skip the later W3 layer");
});

test("W3: the real foundation contract accepts the W3 bundle only through this layer, and only on the W2 release", () => {
  const run = (base: string) => {
    let out = "";
    try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", W10UX_FOUNDATION], { cwd: rootPath, encoding: "utf8", env: { ...env, TERAS_CONTRACT_BASE: base }, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
    return out.split("\n").find((l) => l.includes("protected paths have no changes")) ?? "";
  };
  const onW2 = run(SFFT02_W3_PIN);
  assert.ok(onW2.startsWith("LULUS"), onW2.slice(0, 300));
  // On the W1 release the panel's base is the pre-W2 original, so the W3 gate does not apply and the change is reported.
  assert.equal(run(SFFT02_W2_PIN), `GAGAL protected paths have no changes against the contract base except the S5B-1B Round 1 approved files -> ${PANEL}`);
});

test("W3 (N117-9): the W2 named-edits test reports exactly what it reported on the W2 release; W3 hides nothing", () => {
  // Expected: every path committed between the W2 pin and the W3 pin that the W2 layer does not gate (the report the W2
  // test already gives on main 1b0460f1). Actual: the W2 test's own "no unlisted modified file" list, run on this tree.
  const w2Gated = new Set([...SFFT02_W2_CHANGED, ...SFFT02_W2_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W2_S6_ENTRIES.map((e) => e.path),
    "lib/sales/quotation-revision.ts", "lib/sales/quotation-workflow.ts"]);
  const expected = sh(["diff", "--name-only", SFFT02_W2_PIN, SFFT02_W3_PIN]).trim().split("\n").filter((p) => p && !w2Gated.has(p)).sort();
  // A nested `node --test` inherits NODE_TEST_CONTEXT and would report to this runner instead of printing; drop it.
  const { NODE_TEST_CONTEXT: _ctx, ...childEnv } = env;
  let out = "";
  try {
    out = execFileSync(process.execPath, ["--experimental-transform-types", "--no-warnings", "--test", "--test-reporter=spec", "scripts/sfft02-w2-approved.test.mts"], { cwd: rootPath, encoding: "utf8", env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
  const at0 = out.indexOf("no unlisted modified file");
  const listed = at0 < 0 ? [] : [...out.slice(at0).split(/\n\s*- \[\]/)[0].matchAll(/^\s*\+\s+'([^']+)',?$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(listed, expected);
  for (const p of [...SFFT02_W3_CHANGED, ...SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W3_LIB]) {
    if (!expected.includes(p)) assert.ok(!listed.includes(p), `${p}: a W3-only change is never reported`);
  }
});

test("W3: every added file exists", () => {
  for (const p of SFFT02_W3_ADDED) assert.ok(existsSync(join(rootPath, p)), p);
  assert.ok(SFFT02_W3_ADDED.includes("scripts/sfft02-w3-approved.mts"));
});
