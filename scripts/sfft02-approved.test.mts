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
import { revertSfft02, revertSfft02Foundation, SFFT02_CHANGED, SFFT02_ENTRIES, SFFT02_PIN, sfft02AdminApproved, sfft02Baseline, sfft02ContentApproved, sfft02Entries, validateSfft02Entries } from "./sfft02-approved.mts";
import { INV_A1_PATH, INV_A1_PIN, invA1Approved, revertInvA1Foundation } from "./inv-a1-approved.mts";
import { FT1R1_PIN } from "./ft1r1-approved.mts";
import { W10UX_FOUNDATION } from "./w10ux-approved.mts";

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const sh = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8" });
const read = (p: string) => readFileSync(join(rootPath, p), "utf8").replace(/\r\n/g, "\n");
const at = (rev: string, p: string) => sh(["show", `${rev}:${p}`]).replace(/\r\n/g, "\n");
const B1 = SFFT02_ENTRIES.filter((e) => e.bundle === "B1").map((e) => e.path);

test("SF-FT02: the pinned baseline is one full commit and fails closed otherwise", () => {
  assert.equal(sfft02Baseline(root), SFFT02_PIN);
  for (const bad of ["HEAD", SFFT02_PIN.slice(0, 8), "0".repeat(40), SFFT02_PIN.replace(/.$/, "0"), "", SFFT02_PIN.toUpperCase()]) assert.equal(sfft02Baseline(root, bad), null, bad);
});

test("SF-FT02: exactly the 9 W1 B1 admin paths, status M, base blob = file at the pin", () => {
  const m = sfft02Entries();
  assert.ok(m, "entries well formed");
  assert.equal(m!.size, 9);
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
  for (const p of B1) {
    const text = read(p);
    assert.equal(sfft02AdminApproved(root, p, SFFT02_PIN), true, `${p} approved at the pin`);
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
    "app/admin/(protected)/sales/leads/export/route.ts.bak", "app/admin/(protected)/sales/leads/page.tsx", "app/admin/(protected)/invoices/actions.ts",
    "app/admin/(protected)/trainers/export/route.ts", INV_A1_PATH, "lib/audit/crm.ts", "lib/audit/server.ts", "app\\admin\\(protected)\\sales\\leads\\export\\route.ts"]) {
    assert.equal(sfft02AdminApproved(root, p, SFFT02_PIN), false, p);
  }
  assert.equal(invA1Approved(root, B1[0], INV_A1_PIN), false, "INV-A1 does not cover SF-FT02 paths");
});

test("SF-FT02 named edits: reverting restores every changed script at the pin exactly (LF and CRLF)", () => {
  assert.deepEqual(SFFT02_CHANGED, ["scripts/certificate-render-assets-contract.mjs", "scripts/ft1r1-approved.mts", "scripts/ft1r1-foundation.test.mts", "scripts/inv-a1-foundation.test.mts",
    "scripts/inv-a1-mutations.mjs", "scripts/public-design-foundation-contract.mts", "scripts/sales-csv-export-safety-contract.mts", "scripts/w9g3-ebook-contract.mts", "scripts/w9lp-lc.test.mts"]);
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
    else if (changed) assert.equal(reported.includes(p), true, `${p}: base ${base} holds a different original; never hidden`);
  }
});
