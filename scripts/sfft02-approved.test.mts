import { d5 } from "./w27-d6-layer.mts";
/**
 * SF-FT02 (W1 B1, local) tests: the generic content-gated foundation-contract exception layer, layered on INV-A1,
 * F-T1-r1 and CE-1, and its named edits.
 * Run: node --experimental-transform-types --no-warnings --test scripts/sfft02-approved.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { revertSfft02, revertSfft02Foundation, SFFT02_CHANGED, SFFT02_ENTRIES, SFFT02_PIN, SFFT02_S6_ENTRIES, sfft02AdminApproved, sfft02Baseline, sfft02ContentApproved, sfft02Entries, sfft02S6Approved, sfft02S6ContentApproved, validateSfft02Entries, validateSfft02S6Entries } from "./sfft02-approved.mts";
import { revertSfft02B2inv, revertSfft02B2invInBase, SFFT02_B2INV_CHANGED } from "./sfft02-b2inv-approved.mts";
import { revertSfft02W2, SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_PIN } from "./sfft02-w2-approved.mts"; // SF-FT02 W2 (R1-4): the later layer
import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, sfft02W3AdminApproved } from "./sfft02-w3-approved.mts"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it
import { revertSfux02D1, SFUX02_D1_ENTRIES } from "./sfux02-d1-approved.mts"; // SF-UX02 D1 is later than SF-FT02 W3: undone first, in read()
import { INV_A1_PATH, INV_A1_PIN, invA1Approved, revertInvA1Foundation } from "./inv-a1-approved.mts";
import { FT1R1_PIN } from "./ft1r1-approved.mts";
import { W10UX_FOUNDATION } from "./w10ux-approved.mts";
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
const B1 = SFFT02_ENTRIES.filter((e) => e.bundle === "B1").map((e) => e.path);

test("SF-FT02: the pinned baseline is one full commit and fails closed otherwise", () => {
  assert.equal(sfft02Baseline(root), SFFT02_PIN);
  for (const bad of ["HEAD", SFFT02_PIN.slice(0, 8), "0".repeat(40), SFFT02_PIN.replace(/.$/, "0"), "", SFFT02_PIN.toUpperCase()]) assert.equal(sfft02Baseline(root, bad), null, bad);
});

test("SF-FT02: exactly the 9 W1 B1 + 5 W1 B2-INV paths, status M, base blob = file at the pin", () => {
  const m = sfft02Entries();
  assert.ok(m, "entries well formed");
  assert.equal(m!.size, 14);
  assert.deepEqual(SFFT02_ENTRIES.filter((e) => e.bundle === "B2-INV").map((e) => e.path), [
    "app/admin/(protected)/invoices/toyyibpayActions.ts", "app/admin/(protected)/invoices/actions.ts",
    "app/admin/(protected)/invoices/[id]/page.tsx", "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx",
    "app/api/payments/toyyibpay/callback/route.ts"]);
  assert.deepEqual(B1, [
    "app/admin/(protected)/assessors/actions.ts", "app/admin/(protected)/automation/actions.ts",
    "app/admin/(protected)/certificates/download-zip/route.ts", "app/admin/(protected)/certificates/export/route.ts",
    "app/admin/(protected)/companies/export/route.ts", "app/admin/(protected)/feedback/actions.ts",
    "app/admin/(protected)/reports/export/route.ts", "app/admin/(protected)/sales/leads/export/route.ts",
    "app/admin/(protected)/sales/reports/export/route.ts"]);
  for (const e of SFFT02_ENTRIES) assert.equal(sh(["rev-parse", `${SFFT02_PIN}:${e.path}`]).trim(), e.base_blob, e.path);
});

test("SF-FT02: a malformed entry table is refused as a whole (fail closed)", () => {
  const good = SFFT02_ENTRIES[0];
  assert.ok(validateSfft02Entries([good]), "one good entry");
  for (const [label, bad] of [
    ["wildcard", { ...good, path: "app/admin/(protected)/sales/*/export/route.ts" }],
    ["directory", { ...good, path: "app/admin/(protected)/sales/" }],
    ["dot-dot", { ...good, path: "app/admin/(protected)/../layout.js" }],
    ["dot-slash", { ...good, path: "./app/admin/(protected)/sales/leads/export/route.ts" }],
    ["backslash", { ...good, path: "app\\admin\\(protected)\\x.ts" }],
    ["outside admin", { ...good, path: "app/layout.js" }],
    ["unknown bundle", { ...good, bundle: "B9" }],
    ["base = approved", { ...good, base_blob: good.approved_blob }],
    ["short blob", { ...good, approved_blob: good.approved_blob.slice(0, 8) }],
    ["upper-case sha", { ...good, approved_sha256: good.approved_sha256.toUpperCase() }],
  ] as [string, typeof good][]) assert.equal(validateSfft02Entries([good, bad].filter((e, i) => i === 1 || e.path !== bad.path)), null, label);
  assert.equal(validateSfft02Entries([good, { ...good }]), null, "duplicate path");
});

test("SF-FT02: approved content is exempt; one changed byte, a missing file, a wrong base or a wrong pin is not", () => {
  const laterW2 = new Set([...SFFT02_W2_ADMIN_ENTRIES, ...SFFT02_W3_ADMIN_ENTRIES].map((e) => e.path)); // SF-FT02 W2 / W3 change these again: W1 form = W1 release
  for (const p of SFFT02_ENTRIES.map((e) => e.path)) { // B1 and B2-INV admin entries
    const text = laterW2.has(p) ? at(SFFT02_W2_PIN, p) : read(p);
    assert.equal(laterW2.has(p) ? sfft02ContentApproved(root, p, SFFT02_PIN, text) : sfft02AdminApproved(root, p, SFFT02_PIN), true, `${p} approved at the pin`);
    if (laterW2.has(p)) assert.equal(sfft02AdminApproved(root, p, SFFT02_PIN), false, `${p}: the W2 content is never W1-approved`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, text.replace(/\n/g, "\r\n")), true, `${p} CRLF normalised`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, text + " "), false, `${p} one byte appended`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, at(SFFT02_PIN, p)), false, `${p} released original`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, null), false, `${p} missing`);
    assert.equal(sfft02ContentApproved(root, p, "0".repeat(40), text), false, `${p} unknown contract base`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, text, "0".repeat(40)), false, `${p} missing pin`);
    assert.equal(sfft02ContentApproved(root, p, SFFT02_PIN, text, "HEAD"), false, `${p} symbolic pin`);
  }
  // an older contract base whose original differs (T1 changed the assessor actions after be7cfd29) is never hidden
  assert.equal(sfft02AdminApproved(root, "app/admin/(protected)/assessors/actions.ts", FT1R1_PIN), false, "older base with a different original");
  // a real full commit whose original differs is never accepted as the pin (assessor actions changed by T1 after be7cfd29)
  assert.equal(sfft02ContentApproved(root, "app/admin/(protected)/assessors/actions.ts", SFFT02_PIN, read("app/admin/(protected)/assessors/actions.ts"), FT1R1_PIN), false, "pin with a different original");
});

test("SF-FT02: exact paths only; no wildcard, directory, prefix, alias, sibling or other bundle's path", () => {
  for (const p of ["app/admin/(protected)/sales/leads/export/route.ts/", "./app/admin/(protected)/sales/leads/export/route.ts", "app/admin/(protected)/sales/leads/export",
    "app/admin/(protected)/sales/*/export/route.ts", "app/admin/(protected)/sales/**", "app/admin/(protected)", "app/admin/(protected)/Sales/leads/export/route.ts",
    "app/admin/(protected)/sales/leads/export/route.ts.bak", "app/admin/(protected)/sales/leads/page.tsx", "app/admin/(protected)/invoices/page.tsx",
    "app/api/payments/toyyibpay/registration-callback/route.ts", "app/api/registration/payment/route.ts", "app/api/payments/toyyibpay/callback/route.ts/",
    "app/api/payments/toyyibpay/callback", "lib/payments/toyyibpay.ts",
    "app/admin/(protected)/trainers/export/route.ts", INV_A1_PATH, "lib/audit/crm.ts", "lib/audit/server.ts", "app\\admin\\(protected)\\sales\\leads\\export\\route.ts"]) {
    assert.equal(sfft02AdminApproved(root, p, SFFT02_PIN), false, p);
  }
  assert.equal(invA1Approved(root, B1[0], INV_A1_PIN), false, "INV-A1 does not cover SF-FT02 paths");
});

test("SF-FT02 named edits: reverting restores every changed script at the pin exactly (LF and CRLF)", () => {
  assert.deepEqual(SFFT02_CHANGED, ["lib/validation/schemas.ts", "scripts/certificate-render-assets-contract.mjs", "scripts/f1-s6.test.mts", "scripts/ft1r1-approved.mts", "scripts/ft1r1-foundation.test.mts",
    "scripts/inv-a1-foundation.test.mts", "scripts/inv-a1-mutations.mjs", "scripts/public-design-foundation-contract.mts", "scripts/public-first-launch-contract.mts",
    "scripts/public-registration-kill-switch.test.mts", "scripts/s6-content-contract.mts", "scripts/sales-csv-export-safety-contract.mts", "scripts/w9g1-ebook-lead-contract.mts",
    "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts"]);
  for (const p of SFFT02_CHANGED) {
    const now = read(p);
    assert.equal(revertSfft02(p, now), at(SFFT02_PIN, p), `${p} LF`);
    assert.equal(revertSfft02(p, now.replace(/\n/g, "\r\n")), at(SFFT02_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
  }
  assert.equal(revertSfft02("app/page.js", "x"), "x", "unrelated paths untouched");
});

test("SF-FT02 named edits fail closed: missing, doubled or altered edits throw", () => {
  for (const p of SFFT02_CHANGED) {
    assert.throws(() => revertSfft02(p, at(SFFT02_PIN, p)), /not found exactly once/, `${p} missing`);
    assert.throws(() => revertSfft02(p, read(p) + read(p)), /not found exactly once/, `${p} doubled`);
  }
  const f = read(W10UX_FOUNDATION);
  assert.throws(() => revertSfft02Foundation(f.replace("/* SF-FT02 exact paths */", "/* SF-FT02 exact paths */ || true")), /not found exactly once/);
  assert.throws(() => revertSfft02Foundation(f.replace("!sfft02AdminApproved(", "!String(path).startsWith(\"app/admin/(protected)/sales\") || !sfft02AdminApproved(")), /not found exactly once/);
});

test("SF-FT02: only the changed-files assertion is relaxed; the new-files assertion and the PROTECTED list are unchanged", () => {
  const f = read(W10UX_FOUNDATION);
  assert.equal((f.match(/sfft02AdminApproved/g) || []).length, 2, "import + one filter");
  const added = f.split("\n").find((l) => l.includes("const added = changedSinceBase(PROTECTED)"))!;
  assert.ok(added && !/sfft02|SF-FT02/.test(added), "new protected files are never exempted");
  assert.ok(f.includes('const PROTECTED = ["app/globals.css", "app/layout.js", "app/admin", "components/admin", "app/verify", "app/registration", "app/api", "lib/supabase", "middleware.ts", "next.config.mjs"];'));
  assert.ok(f.includes("  const outsideSf = outsideA1.filter((path) => !sfft02AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 exact paths */\n  assert.deepEqual(outsideSf, [], outsideSf.join(\", \"));\n"));
});

test("SF-FT02 layered revert chain: SF-FT02 -> INV-A1 reproduces each earlier contract exactly", () => {
  const f = read(W10UX_FOUNDATION);
  const a1 = revertSfft02Foundation(f);
  assert.equal(a1, at(SFFT02_PIN, W10UX_FOUNDATION), "SF-FT02 undone = INV-A1 form (main 45689a06)");
  assert.equal(revertInvA1Foundation(a1), at(INV_A1_PIN, W10UX_FOUNDATION), "then INV-A1 undone = F-T1-r1 form (#271)");
  assert.throws(() => revertInvA1Foundation(f), /not found exactly once/, "INV-A1 alone cannot skip the later SF-FT02 layer");
});

test("SF-FT02: the real foundation contract exempts the B1 paths only while their contract base holds the original", () => {
  const base = process.env.TERAS_CONTRACT_BASE?.trim() || sh(["merge-base", "HEAD", "origin/main"]).trim();
  const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "scripts/public-design-foundation-contract.mts"], { cwd: rootPath, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
  const line = out.split("\n").find((l) => l.startsWith("GAGAL protected paths have no changes")) ?? "";
  const reported = (line.split(" -> ")[1] ?? "").split(", ");
  for (const p of B1) {
    let baseBlob = "";
    try { baseBlob = sh(["rev-parse", "--verify", "--quiet", `${base}:${p}`]).trim(); } catch { baseBlob = ""; }
    const entry = SFFT02_ENTRIES.find((e) => e.path === p)!;
    const changed = baseBlob !== "" && sh(["hash-object", "--", p]).trim() !== baseBlob;
    if (baseBlob === entry.base_blob) assert.equal(reported.includes(p), changed && !sfft02AdminApproved(root, p, base), `${p} @ ${base}`);
    // SF-FT02 W3: the later W3 layer may exempt a B1 path, but only through its own exact content gate on the W2 release.
    else if (changed) assert.equal(reported.includes(p), !sfft02W3AdminApproved(root, p, base), `${p}: base ${base} holds a different original; never hidden unless the W3 content gate exempts it`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// W1 B2-INV: s6 protected-area exception (D1) and the NE-B2-1 / NE-B2-2 payment-file edits (N-B2a)
test("SF-FT02 s6: exactly the 8 B2-INV protected-area paths, each approved only with its exact status line and content", () => {
  const m = validateSfft02S6Entries(SFFT02_S6_ENTRIES);
  assert.ok(m, "s6 entries well formed");
  assert.deepEqual([...m!.keys()], ["app/api/payments/toyyibpay/callback/route.ts", "lib/payments/toyyibpay-transaction-select.ts",
    "supabase/migrations/20261202110000_invoice_payment_reconciliation.sql", "supabase/tests/crm_rbac/66_sfft02_b2inv.sql",
    "supabase/tests/crm_rbac/30_checks.sql", "lib/payments/toyyibpay-closure.ts",
    "supabase/migrations/20261202120000_invoice_payment_closure_amend.sql", "supabase/tests/crm_rbac/67_sfft02_b2inv_amend.sql"]);
  // SF-UX02 D1 changes 30_checks.sql again: its SF-FT02 form is the e45dd30a content (read() undoes D1), checked as
  // content; the D1 file on disk is never SF-FT02-approved.
  const laterD1 = new Set(SFUX02_D1_ENTRIES.map((e) => e.path));
  for (const e of SFFT02_S6_ENTRIES) {
    const line = `${e.status === "A" ? "??" : " M"} ${e.path}`;
    const s6 = (l: string, b: string, pin?: string) => (laterD1.has(e.path) ? sfft02S6ContentApproved(root, l, b, read(e.path), pin) : sfft02S6Approved(root, l, b, pin));
    assert.equal(s6(line, SFFT02_PIN), true, line);
    if (laterD1.has(e.path)) assert.equal(sfft02S6Approved(root, line, SFFT02_PIN), false, `${e.path}: the D1 content is never SF-FT02-approved`);
    assert.equal(s6(`${e.status === "A" ? " M" : "??"} ${e.path}`, SFFT02_PIN), false, `${e.path} wrong status`);
    assert.equal(s6(line, SFFT02_PIN, "0".repeat(40)), false, `${e.path} missing pin`);
    if (e.status === "M") assert.equal(s6(line, "0".repeat(40)), false, `${e.path}: a contract base without the declared original is never exempt`);
    const text = read(e.path);
    assert.equal(sfft02S6ContentApproved(root, line, SFFT02_PIN, text.replace(/\n/g, "\r\n")), true, `${e.path} CRLF normalised`);
    assert.equal(sfft02S6ContentApproved(root, line, SFFT02_PIN, text + " "), false, `${e.path} one byte appended`);
    assert.equal(sfft02S6ContentApproved(root, line, SFFT02_PIN, null), false, `${e.path} missing`);
  }
  for (const line of [" M lib/payments/toyyibpay.ts", " M app/api/payments/toyyibpay/registration-callback/route.ts", " M app/api/registration/payment/route.ts",
    "?? supabase/migrations/20261202110000_invoice_payment_reconciliation.sql.bak", "?? lib/payments/toyyibpay-decision.ts", "M  app/api/payments/toyyibpay/callback/route.ts", ""]) {
    assert.equal(sfft02S6Approved(root, line, SFFT02_PIN), false, line);
  }
  const good = SFFT02_S6_ENTRIES[1];
  for (const bad of [{ ...good, path: "lib/payments/../supabase/x.ts" }, { ...good, path: "app/api/registration/payment/route.ts" }, { ...good, status: "M" as const },
    { ...good, base_blob: "0".repeat(40) }, { ...good, bundle: "B9" }, { ...good, path: "lib/payments/*.ts" }]) assert.equal(validateSfft02S6Entries([bad]), null, JSON.stringify(bad).slice(0, 80));
  assert.equal(validateSfft02S6Entries([good, { ...good }]), null, "duplicate");
  // D1: the foundation table admits the ONE exact callback path and no other app/api path
  const cb = SFFT02_ENTRIES.find((e) => e.path === "app/api/payments/toyyibpay/callback/route.ts")!;
  assert.ok(validateSfft02Entries([cb]), "exact callback path");
  for (const p of ["app/api/payments/toyyibpay/registration-callback/route.ts", "app/api/registration/payment/route.ts", "app/api/payments/toyyibpay/callback/other.ts", "app/api/x.ts"]) {
    assert.equal(validateSfft02Entries([{ ...cb, path: p }]), null, p);
  }
});

test("NE-B2: exactly the two payment files; reverting restores them at the pin (LF and CRLF); fails closed", () => {
  assert.deepEqual(SFFT02_B2INV_CHANGED, ["app/admin/(protected)/invoices/toyyibpayActions.ts", "app/api/payments/toyyibpay/callback/route.ts"]);
  for (const p of SFFT02_B2INV_CHANGED) {
    assert.equal(revertSfft02B2inv(p, read(p)), at(SFFT02_PIN, p), `${p} LF`);
    assert.equal(revertSfft02B2inv(p, read(p).replace(/\n/g, "\r\n")), at(SFFT02_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
    assert.equal(revertSfft02B2invInBase(p, at(SFFT02_PIN, p)), at(SFFT02_PIN, p), `${p} an older base is left as it is`);
    assert.equal(revertSfft02B2invInBase(p, read(p)), at(SFFT02_PIN, p), `${p} a base carrying the edits is reverted`);
    assert.throws(() => revertSfft02B2inv(p, at(SFFT02_PIN, p)), /exactly once/, `${p} missing`);
    assert.throws(() => revertSfft02B2inv(p, read(p) + read(p)), /exactly once/, `${p} doubled`);
    assert.throws(() => revertSfft02B2inv(p, read(p) + at(SFFT02_PIN, p)), /pre-edit text is still present/, `${p} old text alongside the new`);
    assert.throws(() => revertSfft02B2inv(p, read(p).replace("selectVerifiedTransaction(transactions", "selectVerifiedTransaction( transactions")), /exactly once/, `${p} altered`);
  }
  for (const p of ["lib/payments/toyyibpay.ts", "app/api/payments/toyyibpay/registration-callback/route.ts", "app/api/registration/payment/route.ts", "app/api/registration/status/route.ts"]) {
    assert.equal(revertSfft02B2inv(p, read(p)), read(p), `${p} untouched (identity)`);
    assert.equal(read(p), at(SFFT02_PIN, p), `${p} not modified by B2-INV`);
  }
});

test("K8 / public-first keep K7 and the decision-module check; the only change is the two-sided NE-B2 revert", () => {
  const k8 = read("scripts/public-registration-kill-switch.test.mts");
  assert.ok(k8.includes("else assert.equal(revertSfft02B2inv(file, current), revertSfft02B2invInBase(file, atBase(file)), file);"));
  assert.ok(k8.includes('assert.equal(existsSync(path.join(root, "lib/payments/toyyibpay-decision.ts")), false'));
  assert.ok(k8.includes('scenario("K7"'));
  const pf = read("scripts/public-first-launch-contract.mts");
  assert.ok(pf.includes("else assert.equal(revertSfft02B2inv(path, current), revertSfft02B2invInBase(path, base), `${path} must equal the release base`);"));
  assert.ok(pf.includes('assert.equal(existsSync(new URL("lib/payments/toyyibpay-decision.ts", root)), false'));
});
