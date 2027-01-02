import { d5 } from "./w27-d6-layer.mts";
/**
 * SF-FT02 W2 (R1-4, local) tests: the content-gated W2 exception layer on the W1 release, its named edits and the
 * revert chain W2 -> SF-FT02 -> INV-A1. Mutation tests: scripts/sfft02-w2-mutations.mjs.
 * Run: node --experimental-transform-types --no-warnings --test scripts/sfft02-w2-approved.test.mts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  revertSfft02W2, revertSfft02W2Foundation, SFFT02_W2_ADDED, SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_CHANGED, SFFT02_W2_PIN,
  SFFT02_W2_S6_ENTRIES, sfft02W2AdminApproved, sfft02W2Baseline, sfft02W2ContentApproved, sfft02W2S6Approved,
  sfft02W2S6ContentApproved, validateSfft02W2AdminEntries, validateSfft02W2S6Entries,
} from "./sfft02-w2-approved.mts";
import { revertSfft02Foundation, SFFT02_ENTRIES, SFFT02_PIN, SFFT02_S6_ENTRIES, sfft02AdminApproved } from "./sfft02-approved.mts";
import { INV_A1_PIN, revertInvA1Foundation } from "./inv-a1-approved.mts";
import { W10UX_FOUNDATION } from "./w10ux-approved.mts";
import { revertW27 } from "./w27-approved.mts"; // W27 P2-a is later than SF-FT02 W3: undone first, in read()
import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_CHANGED, SFFT02_W3_LIB, SFFT02_W3_PIN } from "./sfft02-w3-approved.mts"; // SF-FT02 W3 is later than W2: undone first, in read()
import { revertSfux02D1 } from "./sfux02-d1-approved.mts"; // SF-UX02 D1 is later than W3: undone before it, in read()

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8", env });
// SF-FT02 W3: the W3 named edits are undone first, so every check below sees exactly the W2-release form (identity for
// a file W3 does not edit); the W3 layer itself is tested in scripts/sfft02-w3-approved.test.mts.
// Only this historical reader sees the verified parent. No replacement of global reads.
const priorInputs = new Set(["scripts/s6-content-contract.mts","scripts/w8h-homepage-contract.mts","scripts/premium-footer-contract.mts","scripts/premium-header-pilot-contract.mts","scripts/inv-a1-foundation.test.mts","scripts/public-design-foundation-contract.mts","scripts/public-first-launch-contract.mts","scripts/r2-s2-0-recognition-contract.mts","scripts/s5b1b-round3-contract.mts","scripts/s5c-visual-contract.mts","scripts/ft1r1-foundation.test.mts","scripts/sfft02-approved.test.mts","scripts/sfft02-w2-approved.test.mts","scripts/w27-layer-order.test.mts","scripts/sfft02-w3-approved.test.mts","scripts/w9g1-ebook-lead-contract.mts","scripts/w9g3-ebook-contract.mts","scripts/w9lp-lc.test.mts","scripts/f1-s6.test.mts","scripts/sfux02-d1-approved.test.mts"]);
const d6HistoricalInput = (file: string, current: string) => priorInputs.has(file) ? d5(file, current) : current;
const read = (p: string) => revertSfft02W3(p, revertSfux02D1(p, revertW27(p, d6HistoricalInput(p, readFileSync(join(rootPath, p), "utf8")).replace(/\r\n/g, "\n"))));
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]).replace(/\r\n/g, "\n");
const blobAt = (rev: string, p: string) => { try { return sh(["rev-parse", "--verify", "--quiet", `${rev}:${p}`]).trim(); } catch { return ""; } };
const S6 = "scripts/s6-content-contract.mts";
const INVOICE_ACTIONS = "app/admin/(protected)/invoices/actions.ts";
const INVOICE_PANEL = "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx";
const ADMIN_PATHS = [
  INVOICE_PANEL, INVOICE_ACTIONS,
  "app/admin/(protected)/sales/leads/actions.ts", "app/admin/(protected)/sales/opportunities/actions.ts",
  "app/admin/(protected)/sales/quotations/QuotationItemsEditor.tsx", "app/admin/(protected)/sales/quotations/[id]/QuotationActionsPanel.tsx",
  "app/admin/(protected)/sales/quotations/[id]/page.tsx", "app/admin/(protected)/sales/quotations/actions.ts",
  "app/admin/(protected)/sales/quotations/new/page.tsx", "app/admin/(protected)/sales/tasks/actions.ts",
  "lib/supabase/database.types.ts",
];
const S6_LINES = [
  " M lib/supabase/database.types.ts",
  "?? supabase/migrations/20261203100000_w2_m1_quotation_atomic_rpcs.sql",
  "?? supabase/migrations/20261203110000_w2_m2_accept_quotation_expiry.sql",
  "?? supabase/migrations/20261203120000_w2_m3_is_test_propagation_audit.sql",
  "?? supabase/migrations/20261203130000_w2_m4_invoice_cancel_issued_admin.sql",
  " M supabase/post_baseline_drafts/README.md",
  " M supabase/tests/crm_rbac/20_matrix.sql",
  "?? supabase/tests/crm_rbac/68_sfft02_w2.sql",
  " M supabase/tests/quotation_atomic_rpcs_behavior_test.sql",
  " M supabase/tests/quotation_atomic_rpcs_isolation_test.sql",
];

test("W2: the pin is the W1 release (main 93cd46a3) as one full commit, and fails closed otherwise", () => {
  assert.equal(sfft02W2Baseline(root), SFFT02_W2_PIN);
  assert.equal(SFFT02_W2_PIN, "93cd46a3046c2d90530b5e5f8f2e544f4a697ce4");
  for (const bad of ["HEAD", SFFT02_W2_PIN.slice(0, 8), "0".repeat(40), SFFT02_W2_PIN.replace(/.$/, "0"), "", SFFT02_W2_PIN.toUpperCase()]) {
    assert.equal(sfft02W2Baseline(root, bad), null, bad);
  }
});

test("W2 R1-4: exactly the 11 W2 foundation paths; base blob = file at the W1 release; the two W1 files start from their W1-approved blob", () => {
  const m = validateSfft02W2AdminEntries(SFFT02_W2_ADMIN_ENTRIES);
  assert.ok(m, "entries well formed");
  assert.deepEqual([...m!.keys()], ADMIN_PATHS);
  for (const e of SFFT02_W2_ADMIN_ENTRIES) assert.equal(blobAt(SFFT02_W2_PIN, e.path), e.base_blob, e.path);
  for (const p of [INVOICE_ACTIONS, INVOICE_PANEL]) {
    const w1 = SFFT02_ENTRIES.find((e) => e.path === p)!;
    assert.equal(m!.get(p)!.base_blob, w1.approved_blob, `${p}: W2 base = W1 approved blob`);
  }
});

test("W2 R1-4: the W1 layer is not changed (entries, named edits and logic)", () => {
  assert.equal(SFFT02_ENTRIES.length, 14);
  assert.equal(SFFT02_S6_ENTRIES.length, 8);
  for (const p of ["scripts/sfft02-approved.mts", "scripts/sfft02-b2inv-approved.mts", "scripts/inv-a1-approved.mts", "scripts/ft1r1-approved.mts"]) {
    assert.equal(read(p), at(SFFT02_W2_PIN, p), `${p} unchanged`);
  }
});

test("W2: a malformed foundation table is refused as a whole (fail closed)", () => {
  const good = SFFT02_W2_ADMIN_ENTRIES[2];
  assert.ok(validateSfft02W2AdminEntries([good]), "one good entry");
  for (const [label, bad] of [
    ["wildcard", { ...good, path: "app/admin/(protected)/sales/*/actions.ts" }],
    ["directory", { ...good, path: "app/admin/(protected)/sales/" }],
    ["dot-dot", { ...good, path: "app/admin/(protected)/../layout.js" }],
    ["dot-slash", { ...good, path: "./app/admin/(protected)/sales/leads/actions.ts" }],
    ["backslash", { ...good, path: "app\\admin\\(protected)\\x.ts" }],
    ["outside admin", { ...good, path: "app/layout.js" }],
    ["other lib/supabase file", { ...good, path: "lib/supabase/server.ts" }],
    ["base = approved", { ...good, base_blob: good.approved_blob }],
    ["short blob", { ...good, approved_blob: good.approved_blob.slice(0, 8) }],
    ["upper-case sha", { ...good, approved_sha256: good.approved_sha256.toUpperCase() }],
  ] as [string, typeof good][]) assert.equal(validateSfft02W2AdminEntries([bad]), null, label);
  assert.equal(validateSfft02W2AdminEntries([good, { ...good }]), null, "duplicate path");
});

test("W2: approved content is exempt; one changed byte, the W1 original, a missing file, a wrong base or a wrong pin is not", () => {
  const laterW3 = new Set(SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path)); // SF-FT02 W3 changes these again: W2 form = W2 release
  for (const p of ADMIN_PATHS) {
    const text = laterW3.has(p) ? at(SFFT02_W3_PIN, p) : read(p);
    assert.equal(laterW3.has(p) ? sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text) : sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), true, `${p} approved`);
    if (laterW3.has(p)) assert.equal(sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), false, `${p}: the W3 content is never W2-approved`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text.replace(/\n/g, "\r\n")), true, `${p} CRLF normalised`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text + " "), false, `${p} one byte appended`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, at(SFFT02_W2_PIN, p)), false, `${p} released W1 original`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, null), false, `${p} missing`);
    assert.equal(sfft02W2ContentApproved(root, p, "0".repeat(40), text), false, `${p} unknown contract base`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text, "0".repeat(40)), false, `${p} missing pin`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text, "HEAD"), false, `${p} symbolic pin`);
  }
  // The two W1 files: a contract base or pin before W1 (45689a06) holds a different original, which is never hidden.
  for (const p of [INVOICE_ACTIONS, INVOICE_PANEL]) {
    assert.equal(sfft02W2AdminApproved(root, p, SFFT02_PIN), false, `${p}: pre-W1 contract base`);
    assert.equal(sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, read(p), SFFT02_PIN), false, `${p}: pre-W1 pin`);
    assert.equal(sfft02AdminApproved(root, p, SFFT02_W2_PIN), false, `${p}: the W1 layer never approves W2 content`);
  }
});

test("W2: exact paths only; no wildcard, directory, prefix, sibling or other layer's path", () => {
  for (const p of ["app/admin/(protected)/sales/quotations/actions.ts/", "./app/admin/(protected)/sales/quotations/actions.ts", "app/admin/(protected)/sales/quotations",
    "app/admin/(protected)/sales/*/actions.ts", "app/admin/(protected)/sales/**", "app/admin/(protected)", "app/admin/(protected)/Sales/tasks/actions.ts",
    "app/admin/(protected)/sales/tasks/actions.ts.bak", "app/admin/(protected)/sales/tasks/page.tsx", "app/admin/(protected)/invoices/page.tsx",
    "app/admin/(protected)/invoices/toyyibpayActions.ts", "app/admin/(protected)/invoices/[id]/page.tsx", "app/api/payments/toyyibpay/callback/route.ts",
    "lib/supabase/server.ts", "lib/supabase/database.types.ts.bak", "lib/sales/quotation-workflow.ts", "app\\admin\\(protected)\\sales\\tasks\\actions.ts"]) {
    assert.equal(sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), false, p);
  }
});

test("W2 s6: exactly the 10 W2 protected-area paths, each approved only with its exact status line and content", () => {
  const m = validateSfft02W2S6Entries(SFFT02_W2_S6_ENTRIES);
  assert.ok(m, "s6 entries well formed");
  assert.deepEqual(SFFT02_W2_S6_ENTRIES.map((e) => `${e.status === "A" ? "??" : " M"} ${e.path}`), S6_LINES);
  for (const e of SFFT02_W2_S6_ENTRIES) {
    const line = `${e.status === "A" ? "??" : " M"} ${e.path}`;
    assert.equal(sfft02W2S6Approved(root, line, SFFT02_W2_PIN), true, line);
    assert.equal(e.base_blob, blobAt(SFFT02_W2_PIN, e.path) || null, `${e.path} base = W1 release`);
    assert.equal(sfft02W2S6Approved(root, `${e.status === "A" ? " M" : "??"} ${e.path}`, SFFT02_W2_PIN), false, `${e.path} wrong status`);
    assert.equal(sfft02W2S6Approved(root, line, SFFT02_W2_PIN, "0".repeat(40)), false, `${e.path} missing pin`);
    if (e.status === "M") assert.equal(sfft02W2S6Approved(root, line, "0".repeat(40)), false, `${e.path}: a contract base without the declared original`);
    const text = read(e.path);
    assert.equal(sfft02W2S6ContentApproved(root, line, SFFT02_W2_PIN, text.replace(/\n/g, "\r\n")), true, `${e.path} CRLF normalised`);
    assert.equal(sfft02W2S6ContentApproved(root, line, SFFT02_W2_PIN, text + " "), false, `${e.path} one byte appended`);
    assert.equal(sfft02W2S6ContentApproved(root, line, SFFT02_W2_PIN, null), false, `${e.path} missing`);
  }
  for (const line of [" M lib/supabase/server.ts", " M lib/supabase/middleware.ts", "?? supabase/migrations/20261203140000_w2_m5.sql",
    "?? supabase/tests/crm_rbac/69_sfft02_w3.sql", " M supabase/tests/quotation_atomic_rpcs_other_test.sql", "?? supabase/post_baseline_drafts/x.sql",
    " M supabase/post_baseline_drafts/20260913090000_quotation_atomic_rpcs.sql", "?? docs/security/crm-rbac/20261203100000_w2_m1_quotation_atomic_rpcs.rollback.sql",
    "M  lib/supabase/database.types.ts", " M lib/payments/toyyibpay.ts", ""]) {
    assert.equal(sfft02W2S6Approved(root, line, SFFT02_W2_PIN), false, line);
  }
  const good = SFFT02_W2_S6_ENTRIES[1];
  for (const bad of [{ ...good, path: "supabase/migrations/../x.sql" }, { ...good, path: "supabase/migrations/*.sql" }, { ...good, path: "lib/supabase/server.ts" },
    { ...good, status: "M" as const }, { ...good, base_blob: "0".repeat(40) }, { ...good, path: "supabase/seed.sql" }]) {
    assert.equal(validateSfft02W2S6Entries([bad]), null, JSON.stringify(bad).slice(0, 80));
  }
  assert.equal(validateSfft02W2S6Entries([good, { ...good }]), null, "duplicate");
});

test("W2 named edits: exactly the listed files; reverting restores each at the W1 release exactly (LF and CRLF)", () => {
  assert.deepEqual(SFFT02_W2_CHANGED, [
    "lib/validation/schemas.ts", "scripts/crm-module-edit-enforcement-contract.mts", "scripts/f1-s6.test.mts", "scripts/fpay1-cancel-invoice-real-lib.test.mts",
    "scripts/fpay1-cancel-invoice-toyyibpay.test.mts", "scripts/ft1r1-foundation.test.mts", "scripts/g1-manual-payment-action.test.mts", "scripts/g3-manual-payment-feedback.test.mts",
    "scripts/inv-a1-foundation.test.mts", "scripts/public-design-foundation-contract.mts", "scripts/s6-content-contract.mts", "scripts/sales-quotation-expiry-guard-contract.mts",
    "scripts/sales-quotation-revision-order-contract.mts", "scripts/sfft02-approved.test.mts", "scripts/sfft02-b2inv-amend.test.mts", "scripts/sfft02-b2inv.test.mts",
    "scripts/sfft02-mutations.mjs", "scripts/sst-revision-snapshot.test.mts", "scripts/toyyibpay-inactive-bill-classifier.test.mts", "scripts/w9g1-ebook-lead-contract.mts",
    "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts",
  ]);
  for (const p of SFFT02_W2_CHANGED) {
    const now = read(p);
    assert.equal(revertSfft02W2(p, now), at(SFFT02_W2_PIN, p), `${p} LF`);
    assert.equal(revertSfft02W2(p, now.replace(/\n/g, "\r\n")), at(SFFT02_W2_PIN, p).replace(/\n/g, "\r\n"), `${p} CRLF`);
  }
  assert.equal(revertSfft02W2("app/page.js", "x"), "x", "unrelated paths untouched");
  // Every other modified file in the worktree is either a content-gated entry above or an approved added file.
  const modified = sh(["diff", "--name-only", SFFT02_W2_PIN]).trim().split("\n").filter(Boolean);
  const gated = new Set([...SFFT02_W2_CHANGED, ...SFFT02_W2_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W2_S6_ENTRIES.map((e) => e.path),
    "lib/sales/quotation-revision.ts", "lib/sales/quotation-workflow.ts",
    // SF-FT02 W3 (N117-9): W3 exempts only a path whose W3-release content equals its W2-release content (the change is W3's
    // alone); a path already changed between the two releases is still reported exactly as before W3. Fails closed.
    ...[...SFFT02_W3_CHANGED, ...SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W3_LIB].filter((p) => { try { return at(SFFT02_W3_PIN, p) === at(SFFT02_W2_PIN, p); } catch { return false; } })]);
  assert.deepEqual(modified.filter((p) => !gated.has(p)), [], "no unlisted modified file");
});

test("W2 named edits fail closed: missing, doubled or altered edits throw", () => {
  for (const p of SFFT02_W2_CHANGED) {
    assert.throws(() => revertSfft02W2(p, at(SFFT02_W2_PIN, p)), /not found exactly once/, `${p} missing`);
    assert.throws(() => revertSfft02W2(p, read(p) + read(p)), /not found exactly once/, `${p} doubled`);
  }
  const f = read(W10UX_FOUNDATION);
  assert.throws(() => revertSfft02W2Foundation(f.replace("/* SF-FT02 W2 exact paths */", "/* SF-FT02 W2 exact paths */ || true")), /not found exactly once/);
  assert.throws(() => revertSfft02W2Foundation(f.replace("!sfft02W2AdminApproved(", "!String(path).startsWith(\"app/admin/(protected)/sales\") || !sfft02W2AdminApproved(")), /not found exactly once/);
});

test("W2: only the changed-files assertion is relaxed; the new-files assertion and the PROTECTED list are unchanged", () => {
  const f = read(W10UX_FOUNDATION);
  assert.equal((f.match(/sfft02W2AdminApproved/g) || []).length, 2, "import + one filter");
  const added = f.split("\n").find((l) => l.includes("const added = changedSinceBase(PROTECTED)"))!;
  assert.ok(added && !/sfft02|SF-FT02/.test(added), "new protected files are never exempted");
  assert.ok(f.includes('const PROTECTED = ["app/globals.css", "app/layout.js", "app/admin", "components/admin", "app/verify", "app/registration", "app/api", "lib/supabase", "middleware.ts", "next.config.mjs"];'));
  assert.ok(f.includes("  const outsideW2 = outsideSf.filter((path) => !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W2 exact paths */\n  assert.deepEqual(outsideW2, [], outsideW2.join(\", \"));\n"));
  const s6 = read(S6);
  assert.equal((s6.match(/sfft02W2S6Approved/g) || []).length, 2, "s6: import + one filter");
  assert.ok(s6.includes("&& !sfft02S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 exact paths */\n    && !sfft02W2S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 W2 exact paths */);\n"));
});

test("W2 layered revert chain: W2 -> SF-FT02 -> INV-A1 reproduces each earlier foundation contract exactly", () => {
  const f = read(W10UX_FOUNDATION);
  const w1 = revertSfft02W2Foundation(f);
  assert.equal(w1, at(SFFT02_W2_PIN, W10UX_FOUNDATION), "W2 undone = W1 release form (main 93cd46a3)");
  const a1 = revertSfft02Foundation(w1);
  assert.equal(a1, at(SFFT02_PIN, W10UX_FOUNDATION), "then SF-FT02 undone = INV-A1 form (main 45689a06)");
  assert.equal(revertInvA1Foundation(a1), at(INV_A1_PIN, W10UX_FOUNDATION), "then INV-A1 undone = F-T1-r1 form (#271)");
  assert.throws(() => revertSfft02Foundation(f), /not found exactly once/, "SF-FT02 alone cannot skip the later W2 layer");
});

test("W2: the real foundation and s6 contracts accept the W2 bundle only through this layer", () => {
  const run = (file: string, base: string) => {
    try { return execFileSync("node", ["--experimental-transform-types", "--no-warnings", file], { cwd: rootPath, encoding: "utf8", env: { ...env, TERAS_CONTRACT_BASE: base }, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { return String((e as { stdout?: string }).stdout ?? ""); }
  };
  const fo = run(W10UX_FOUNDATION, SFFT02_W2_PIN).split("\n").find((l) => l.includes("protected paths have no changes")) ?? "";
  // SF-FT02 W3: a W2 file that W3 changes again holds W3 content, which only the W3 layer exempts and only on the W2
  // release as contract base; on this W1-release base it is reported, and it is the only report.
  const againW3 = ADMIN_PATHS.filter((p) => SFFT02_W3_ADMIN_ENTRIES.some((e) => e.path === p));
  if (againW3.length === 0) assert.ok(fo.startsWith("LULUS"), fo.slice(0, 300));
  else assert.equal(fo, `GAGAL protected paths have no changes against the contract base except the S5B-1B Round 1 approved files -> ${againW3.join(", ")}`);
  const s6 = run(S6, SFFT02_W2_PIN).split("\n").find((l) => l.includes("protected areas untouched by S6")) ?? "";
  assert.ok(s6.startsWith("LULUS"), s6.slice(0, 300));
});

test("W2: every added file exists", () => {
  for (const p of SFFT02_W2_ADDED) assert.ok(existsSync(join(rootPath, p)), p);
  assert.ok(SFFT02_W2_ADDED.includes("scripts/sfft02-w2-approved.mts"));
});
