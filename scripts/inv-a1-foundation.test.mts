import { d5 } from "./w27-d6-layer.mts";
/**
 * INV-A1 (PREPARATION, local only) tests: the content-gated foundation-contract exception for the one invoice print
 * page, layered on F-T1-r1 and CE-1.
 * Run: node --experimental-transform-types --no-warnings --test scripts/inv-a1-foundation.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { INV_A1_APPROVED_BLOB, INV_A1_APPROVED_SHA256, INV_A1_BASE_BLOB, INV_A1_CHANGED, INV_A1_PATH, INV_A1_PIN, invA1Approved, invA1Baseline, invA1ContentApproved, revertInvA1, revertInvA1Foundation } from "./inv-a1-approved.mts";
import { FT1R1_PIN, ft1r1AdminApproved, revertFt1r1Foundation } from "./ft1r1-approved.mts";
import { revertW10uxFoundation, W10UX_ADMIN, W10UX_FOUNDATION } from "./w10ux-approved.mts";
import { revertSfft02, revertSfft02Foundation } from "./sfft02-approved.mts"; // SF-FT02 is later than INV-A1: undone first
import { revertSfft02W2 } from "./sfft02-w2-approved.mts"; // SF-FT02 W2 is later than SF-FT02: undone before it, in read()
import { revertSfft02W3, sfft02W3AdminApproved } from "./sfft02-w3-approved.mts"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it
import { revertSfux02D1, sfux02D1AdminApproved } from "./sfux02-d1-approved.mts"; // SF-UX02 D1 is later than SF-FT02 W3: undone before it
import { revertW27 } from "./w27-approved.mts"; // W27 P2-a is later than SF-FT02 W3: undone first, in read()

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8" });
// SF-FT02 W2 (R1-4): the W2 named edits are undone first, so every check below sees exactly the W1-release form
// (identity for a file W2 does not edit); the W2 layer itself is tested in scripts/sfft02-w2-approved.test.mts.
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, revertSfux02D1(p, revertW27(p, d6HistoricalInput(p, readFileSync(join(rootPath, p), "utf8")).replace(/\r\n/g, "\n")))));
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]).replace(/\r\n/g, "\n");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const PRE_W10UX = "08721bd5f617c65ecd30bf20bc435dfeb06f4565"; // the CE-1 / L-C lane pin (scripts/w9lp-lc.test.mts)
const page = () => readFileSync(join(rootPath, INV_A1_PATH), "utf8");
const isApproved = () => sha(page().replace(/\r\n/g, "\n")) === INV_A1_APPROVED_SHA256;
const ADDED_AT = sh(["log", "--format=%H", "--diff-filter=A", "--", INV_A1_PATH]).trim().split("\n").pop()!;

test("INV-A1: the pinned baseline is one full commit and fails closed otherwise (no HEAD or short-id fallback)", () => {
  assert.equal(invA1Baseline(root), INV_A1_PIN);
  for (const bad of ["HEAD", INV_A1_PIN.slice(0, 8), "0".repeat(40), INV_A1_PIN.replace(/.$/, "0"), "", INV_A1_PIN.toUpperCase()]) assert.equal(invA1Baseline(root, bad), null, bad);
  assert.equal(sh(["rev-parse", `${INV_A1_PIN}:${INV_A1_PATH}`]).trim(), INV_A1_BASE_BLOB, "released original at the pin");
  assert.notEqual(INV_A1_BASE_BLOB, INV_A1_APPROVED_BLOB);
});

test("INV-A1: the approved content is exempt; one changed byte, a missing file or a wrong base is not", () => {
  const approved = page();
  if (isApproved()) {
    assert.equal(invA1Approved(root, INV_A1_PATH, INV_A1_PIN), true, "approved content at the pin");
    assert.equal(invA1Approved(root, INV_A1_PATH, FT1R1_PIN), true, "approved content against main be7cfd29");
    assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, approved.replace(/\r?\n/g, "\r\n")), true, "CRLF is normalised");
  }
  const lfText = approved.replace(/\r\n/g, "\n");
  const i = lfText.indexOf("Payment Instructions");
  assert.ok(i > 0, "fixture: QR section present");
  for (const [label, text] of [
    ["one byte changed", lfText.slice(0, i) + "Payment instructions" + lfText.slice(i + 20)],
    ["one byte appended", lfText + " "],
    ["released original", at(INV_A1_PIN, INV_A1_PATH)],
    ["empty", ""],
  ] as [string, string][]) assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, text), false, label);
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, null), false, "missing file");
  // the original must be the declared base at the contract base too: an earlier change is never hidden
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, "b4f9275", lfText), false, "older contract base with a different original");
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, `${ADDED_AT}~1`, lfText), false, "base where the file did not exist (status A)");
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, "0".repeat(40), lfText), false, "unknown contract base");
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, lfText, "0".repeat(40)), false, "missing pin");
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, lfText, "HEAD"), false, "symbolic pin");
  // a real full commit whose original differs is never accepted as the pin, even when the contract base is right
  const older = sh(["rev-parse", "b4f9275^{commit}"]).trim();
  assert.equal(invA1ContentApproved(root, INV_A1_PATH, INV_A1_PIN, lfText, older), false, "pin with a different original");
});

test("INV-A1: exactly one path; no wildcard, directory, case, prefix or sibling document route", () => {
  const lfText = page().replace(/\r\n/g, "\n");
  for (const p of ["app/admin/invoice-pdf/[id]/page.tsx/", "./app/admin/invoice-pdf/[id]/page.tsx", "app/admin/invoice-pdf/[id]", "app/admin/invoice-pdf",
    "app/admin/invoice-pdf/*/page.tsx", "app/admin/invoice-pdf/[id]/*", "app/admin/invoice-pdf/**", "app/admin/invoice-pdf/[id]/Page.tsx", "App/admin/invoice-pdf/[id]/page.tsx",
    "app/admin/invoice-pdf/[id]/page.tsx.bak", "app/admin/invoice-pdf/[id]/layout.tsx", "app/admin/quotation-pdf/[id]/page.tsx", "app/admin/receipt-pdf/[id]/page.tsx",
    "app/admin/cert-pdf/[id]/page.tsx", "app/admin", "app/admin/", W10UX_ADMIN, "app/admin/(protected)/invoices/page.tsx", "lib/documents/invoice-layout.ts", "app\\admin\\invoice-pdf\\[id]\\page.tsx"]) {
    assert.equal(invA1Approved(root, p, INV_A1_PIN), false, p);
    assert.equal(invA1ContentApproved(root, p, INV_A1_PIN, lfText), false, `${p} (content)`);
  }
  assert.equal(ft1r1AdminApproved(root, INV_A1_PATH, FT1R1_PIN), false, "F-T1-r1 does not cover the invoice page");
});

test("INV-A1: only the changed-files assertion is relaxed; the new-files assertion and the PROTECTED list are unchanged", () => {
  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)
  assert.equal((f.match(/invA1Approved/g) || []).length, 2, "import + one filter");
  const added = f.split("\n").find((l) => l.includes("const added = changedSinceBase(PROTECTED)"))!;
  assert.ok(added && !/invA1|INV-A1/.test(added), "new protected files are never exempted");
  assert.ok(f.includes('const PROTECTED = ["app/globals.css", "app/layout.js", "app/admin", "components/admin", "app/verify", "app/registration", "app/api", "lib/supabase", "middleware.ts", "next.config.mjs"];'));
  assert.ok(f.includes("  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\n  assert.deepEqual(outsideA1, [], outsideA1.join(\", \"));\n"), "filter applies after F-T1-r1, before the assertion");
});

test("INV-A1 named edits: reverting restores the four scripts at the pin exactly (LF and CRLF)", () => {
  assert.deepEqual(INV_A1_CHANGED, ["scripts/ft1r1-foundation.test.mts", "scripts/public-design-foundation-contract.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts"]);
  for (const p of INV_A1_CHANGED) {
    const now = revertSfft02(p, read(p)); // SF-FT02: undo the later layer first (fails closed)
    assert.equal(revertInvA1(p, now), at(INV_A1_PIN, p), `${p} LF`);
    assert.equal(revertInvA1(p, now.replace(/\n/g, "\r\n")), at(INV_A1_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
  }
  assert.equal(revertInvA1("app/page.js", "x"), "x", "unrelated paths untouched");
});

test("INV-A1 named edits fail closed: missing, doubled or altered edits throw", () => {
  for (const p of INV_A1_CHANGED) {
    assert.throws(() => revertInvA1(p, at(INV_A1_PIN, p)), /not found exactly once/, `${p} missing`);
    assert.throws(() => revertInvA1(p, read(p) + read(p)), /not found exactly once/, `${p} doubled`);
  }
  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)
  assert.throws(() => revertInvA1Foundation(f.replace("/* INV-A1 exact path */", "/* INV-A1 exact path */ || true")), /not found exactly once/);
  assert.throws(() => revertInvA1Foundation(f.replace("!invA1Approved(", "!String(path).startsWith(\"app/admin/invoice-pdf\") || !invA1Approved(")), /not found exactly once/);
});

test("INV-A1 layered revert chain: A1 -> F-T1-r1 -> CE-1 reproduces each earlier contract exactly", () => {
  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)
  const t1 = revertInvA1Foundation(f);
  assert.equal(t1, at(INV_A1_PIN, W10UX_FOUNDATION), "A1 undone = F-T1-r1 form (#271)");
  const ce1 = revertFt1r1Foundation(t1);
  assert.equal(ce1, at(FT1R1_PIN, W10UX_FOUNDATION), "then F-T1-r1 undone = CE-1 form (main be7cfd29)");
  assert.equal(revertW10uxFoundation(ce1), at(PRE_W10UX, W10UX_FOUNDATION), "then CE-1 undone = pre-L-C form");
  assert.throws(() => revertFt1r1Foundation(f), /not found exactly once/, "F-T1-r1 alone cannot skip the later A1 layer");
});

test("INV-A1: the foundation contract exempts the invoice page only when its contract base holds the released original", () => {
  // Same base the contract itself uses (scripts/contract-base.mts): TERAS_CONTRACT_BASE, else merge-base with origin/main.
  const base = process.env.TERAS_CONTRACT_BASE?.trim() || sh(["merge-base", "HEAD", "origin/main"]).trim();
  let baseBlob = "";
  try { baseBlob = sh(["rev-parse", "--verify", "--quiet", `${base}:${INV_A1_PATH}`]).trim(); } catch { baseBlob = ""; }
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "scripts/public-design-foundation-contract.mts"], { cwd: rootPath, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
  const line = out.split("\n").find((l) => l.startsWith("GAGAL protected paths have no changes")) ?? "";
  const reported = (line.split(" -> ")[1] ?? "").split(", ").includes(INV_A1_PATH);
  const pageChanged = baseBlob !== "" && sh(["hash-object", "--", INV_A1_PATH]).trim() !== baseBlob;
  if (baseBlob === INV_A1_BASE_BLOB) assert.equal(reported, pageChanged && !isApproved(), `base ${base}: approved A1 content exempt, anything else reported`);
  // SF-FT02 W3: the later W3 layer may exempt the page, but only through its own exact content gate on the W2 release.
  // SF-UX02 D1 (N-5): the later D1 layer may also exempt the page, but only through its own exact content gate on e45dd30a.
  else if (pageChanged) assert.equal(reported, !sfft02W3AdminApproved(root, INV_A1_PATH, base) && !sfux02D1AdminApproved(root, INV_A1_PATH, base), `base ${base} holds a different original: never hidden unless the W3 or D1 content gate exempts it`);
});
