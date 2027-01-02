import { d5 } from "./w27-d6-layer.mts";
/**
 * S6-F1-R1 tests (OWNER-CRM-F1-S6-R1-20261129): the S6 protected-areas exception for exactly the four Sales Timeline F1
 * supabase/ files. Positive and negative cases run against the REAL s6-content-contract.mts; every temporary change is
 * restored byte-for-byte and the worktree status is compared before and after.
 *   node --experimental-strip-types --no-warnings --test scripts/f1-s6.test.mts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  F1_MANIFEST, F1_MANIFEST_SHA256, F1_PATHS, F1_PIN, F1_S6_EDITS, f1Baseline, f1LineOk, f1Manifest, f1ParseManifest,
  f1S6Approved, gitBlob, lf, revertF1S6, sha256,
} from "./f1-approved.mts";
import { revertFt1r1 } from "./ft1r1-approved.mts"; // F-T1-r1 is later than S6-F1-R1: undone first
import { revertSfft02, SFFT02_S6_ENTRIES } from "./sfft02-approved.mts"; // SF-FT02 is later than F-T1-r1: undone before it
import { revertSfft02W2, SFFT02_W2_S6_ENTRIES } from "./sfft02-w2-approved.mts"; // SF-FT02 W2 is later than SF-FT02: undone first
import { revertSfux02D1 } from "./sfux02-d1-approved.mts"; // SF-UX02 D1 is later than SF-FT02 W2: undone before it

const root = new URL("../", import.meta.url);
const rootPath = fileURLToPath(root);
const S6 = "scripts/s6-content-contract.mts";
const PROTECTED_TITLE = "protected areas untouched by S6";
const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false", TERAS_CONTRACT_BASE: F1_PIN };
const git = (args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: rootPath, encoding: "utf8", env }).trim();
const read = (p: string) => lf(readFileSync(join(rootPath, p), "utf8"));
// SF-FT02 W1 B2-INV modifies 30_checks.sql, which also changed between F1_PIN and the SF-FT02 base (45689a06). The
// SF-FT02 s6 exception therefore (correctly, fail closed) never exempts it while the contract base is F1_PIN, as these
// probes pin it. Exactly that line is filtered from every S6 result here; the last test proves it is the only one.
const SFFT02_AT_F1 = [" M supabase/tests/crm_rbac/30_checks.sql"];
// SF-FT02 W2 final hardening amends 20_matrix.sql, which also changed between F1_PIN and the W2 pin (93cd46a3): the W2 s6
// exception likewise never exempts it while the contract base is F1_PIN. The same filtering and proof apply.
const SFFT02_W2_AT_F1 = [" M supabase/tests/crm_rbac/20_matrix.sql"];
/** The S6 protected-areas result line from the real contract, with the list of rejected lines it reports. */
const s6 = (): { pass: boolean; rejected: string[] } => {
  let out: string;
  try { out = execFileSync("node", ["--experimental-strip-types", "--no-warnings", S6], { cwd: rootPath, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = String((e as { stdout?: string }).stdout ?? ""); }
  const line = out.split("\n").find((l) => l.includes(PROTECTED_TITLE)) ?? "";
  if (line.startsWith("LULUS")) return { pass: true, rejected: [] };
  const list = line.includes(" -> ") ? line.split(" -> ")[1] : "";
  const rejected = list.split(", ").filter(Boolean).filter((l) => !SFFT02_AT_F1.includes(l) && !SFFT02_W2_AT_F1.includes(l));
  return { pass: line !== "" && rejected.length === 0, rejected };
};
/** Run fn with a temporary change, always restoring the file byte-for-byte (or removing a created file). */
const withChange = (p: string, change: (s: string | null) => string | null, fn: () => void) => {
  const file = join(rootPath, p);
  const orig = existsSync(file) ? readFileSync(file) : null;
  try {
    const next = change(orig === null ? null : orig.toString("utf8"));
    if (next === null) rmSync(file, { force: true }); else writeFileSync(file, next);
    fn();
  } finally {
    if (orig === null) rmSync(file, { force: true }); else writeFileSync(file, orig);
  }
};
const status0 = git(["status", "--porcelain"]);

test("S6-F1-R1: baseline pin resolves to exactly b7ea35f2 and fails closed otherwise", () => {
  assert.equal(f1Baseline(root), F1_PIN);
  for (const bad of ["HEAD", "b7ea35f2", "0".repeat(40), F1_PIN.replace(/.$/, "0"), ""]) assert.equal(f1Baseline(root, bad), null, bad);
});

test("S6-F1-R1: the manifest is SHA-pinned, bound to the baseline and lists exactly the four paths, status A", () => {
  assert.equal(sha256(read(F1_MANIFEST)), F1_MANIFEST_SHA256);
  const m = f1Manifest(root);
  assert.ok(m, "manifest accepted");
  assert.deepEqual([...m!.keys()].sort(), [...F1_PATHS].sort());
  for (const e of m!.values()) {
    assert.equal(e.status, "A");
    assert.equal(e.approved_sha256, sha256(read(e.path)), e.path);
    assert.equal(e.approved_blob, gitBlob(read(e.path)), e.path);
  }
  assert.equal(f1Manifest(root, "0".repeat(40)), null, "bound to the pin");
  assert.equal(f1Manifest(root, F1_PIN, "0".repeat(64)), null, "bound to the manifest hash");
});

test("S6-F1-R1 positive: exactly the four approved paths are exempt and the real S6 contract passes", () => {
  for (const p of F1_PATHS) assert.equal(f1S6Approved(root, `?? ${p}`, F1_PIN), true, p);
  assert.deepEqual(s6(), { pass: true, rejected: [] });
});

test("S6-F1-R1 negative: an unexpected fifth supabase/ path is rejected and listed (alone)", () => {
  const extra = "supabase/tests/crm_rbac/zz_f1_extra.sql";
  withChange(extra, () => "-- not approved\n", () => {
    assert.equal(f1S6Approved(root, `?? ${extra}`, F1_PIN), false);
    assert.deepEqual(s6(), { pass: false, rejected: [`?? ${extra}`] });
  });
  const mig = "supabase/migrations/20261201170000_f1_second.sql";
  withChange(mig, () => "select 1;\n", () => assert.deepEqual(s6(), { pass: false, rejected: [`?? ${mig}`] }));
});

test("S6-F1-R1 negative: a byte change in any approved file is rejected (that path only)", () => {
  for (const p of F1_PATHS) {
    withChange(p, (s) => s + "\n", () => {
      assert.equal(f1S6Approved(root, `?? ${p}`, F1_PIN), false, p);
      assert.deepEqual(s6(), { pass: false, rejected: [`?? ${p}`] }, p);
    });
  }
});

test("S6-F1-R1 negative: wrong git blob or SHA-256 in an entry is never exempt", () => {
  const p = F1_PATHS[0], c = read(p);
  const good = { path: p, status: "A", approved_sha256: sha256(c), approved_blob: gitBlob(c), eol: "LF" };
  assert.equal(f1LineOk(`?? ${p}`, good, c, null, null), true);
  assert.equal(f1LineOk(`?? ${p}`, { ...good, approved_blob: "0".repeat(40) }, c, null, null), false, "blob");
  assert.equal(f1LineOk(`?? ${p}`, { ...good, approved_sha256: "0".repeat(64) }, c, null, null), false, "sha256");
  assert.equal(f1LineOk(`?? ${p}`, good, null, null, null), false, "missing file");
});

test("S6-F1-R1 negative: manifest tampering, a fifth entry, a wildcard or a wrong status invalidates the manifest", () => {
  withChange(F1_MANIFEST, (s) => s!.replace('"count": 4', '"count": 5'), () => {
    assert.equal(f1Manifest(root), null);
    const r = s6();
    assert.equal(r.pass, false);
    assert.deepEqual(r.rejected.sort(), F1_PATHS.map((p) => `?? ${p}`).sort(), "all four rejected once the manifest is invalid");
  });
  withChange(F1_MANIFEST, () => null, () => assert.equal(f1Manifest(root), null, "missing manifest"));
  const m = JSON.parse(read(F1_MANIFEST));
  const variants: [string, (x: typeof m) => void][] = [
    ["fifth entry", (x) => { x.files.push({ ...x.files[0], path: "supabase/tests/crm_rbac/zz.sql" }); x.count = 5; }],
    ["wildcard path", (x) => { x.files[1].path = "supabase/tests/crm_rbac/*"; }],
    ["directory path", (x) => { x.files[1].path = "supabase/tests/crm_rbac/"; }],
    ["status M", (x) => { x.files[2].status = "M"; }],
    ["duplicate path", (x) => { x.files[3].path = x.files[0].path; }],
    ["wrong baseline", (x) => { x.baseline = "0".repeat(40); }],
    ["CRLF eol", (x) => { x.files[0].eol = "CRLF"; }],
  ];
  for (const [name, mutate] of variants) {
    const x = JSON.parse(JSON.stringify(m)); mutate(x);
    assert.equal(f1ParseManifest(JSON.stringify(x, null, 2) + "\n"), null, name);
  }
});

test("S6-F1-R1 negative: wrong status line, an existing file at the baseline/contract base, or baseline drift is never exempt", () => {
  const p = F1_PATHS[1], c = read(p);
  const e = { path: p, status: "A", approved_sha256: sha256(c), approved_blob: gitBlob(c), eol: "LF" };
  for (const line of [` M ${p}`, ` D ${p}`, `R  ${p}`, `?? ${p} `, `?? ./${p}`]) {
    assert.equal(f1LineOk(line, e, c, null, null), false, line);
    assert.equal(f1S6Approved(root, line, F1_PIN), false, line);
  }
  assert.equal(f1LineOk(`?? ${p}`, e, c, "a".repeat(40), null), false, "file existed at the pinned baseline (modification, not A)");
  assert.equal(f1LineOk(`?? ${p}`, e, c, null, "a".repeat(40)), false, "file exists at the contract base");
  assert.equal(f1S6Approved(root, `?? ${p}`, F1_PIN, "0".repeat(40)), false, "unknown pin");
  assert.equal(f1S6Approved(root, `?? ${p}`, F1_PIN, "HEAD"), false, "HEAD is not a pin");
  for (const line of ["?? supabase/tests/crm_rbac/", "?? supabase/migrations/*", "?? supabase/", "?? docs/security/crm-rbac/x.sql"]) {
    assert.equal(f1S6Approved(root, line, F1_PIN), false, line);
  }
});

test("S6-F1-R1 contract integrity: undoing the two named edits restores s6-content-contract.mts at the pin exactly", () => {
  const restore = (p: string, input: string) => revertFt1r1(p, revertSfft02(p, revertSfft02W2(p, revertSfux02D1(p, lf(input)))));
  const current = readFileSync(join(rootPath, S6), "utf8");
  const verified = d5(S6, current);
  const read = (p: string) => { assert.equal(p, S6); return restore(p, verified); };
  const before = lf(git(["show", `${F1_PIN}:${S6}`]) + "\n");
  assert.equal(revertF1S6(read(S6)), before);
  assert.equal(F1_S6_EDITS.length, 2);
  // An extra or changed edit is not hidden: the revert no longer reproduces the pinned file, or it throws.
  const tampered = read(S6).replace("Semua semakan LULUS", "Semua semakan LULUS!");
  assert.notEqual(revertF1S6(tampered), before, "extra change survives the revert");
  assert.throws(() => revertF1S6(read(S6).replace(F1_S6_EDITS[1][0], "")), /exactly once/, "missing edit");
  assert.throws(() => revertF1S6(read(S6) + F1_S6_EDITS[0][0]), /exactly once/, "doubled edit");
  const weaken = (value: string) => value.replace("!f1S6Approved(root, line, CONTRACT_BASE)", "true");
  assert.notEqual(weaken(verified), verified);
  assert.notEqual(weaken(current), current);
  assert.throws(() => d5(S6, weaken(current)), "changed live S6 is never projected");
  assert.throws(() => revertF1S6(restore(S6, weaken(verified))), /exactly once/, "a weakened exception is detected");
});

test("S6-F1-R1: the worktree is unchanged after all probes", () => {
  assert.equal(git(["status", "--porcelain"]), status0);
});

test("SF-FT02 W1 B2-INV at F1_PIN: the only filtered line is an SF-FT02 M entry whose F1_PIN blob is not its declared base", () => {
  const atF1 = SFFT02_S6_ENTRIES.filter((e) => e.status === "M" && git(["rev-parse", `${F1_PIN}:${e.path}`]) !== e.base_blob)
    .map((e) => ` M ${e.path}`);
  assert.deepEqual(atF1, SFFT02_AT_F1);
  for (const e of SFFT02_S6_ENTRIES.filter((x) => !SFFT02_AT_F1.includes(` M ${x.path}`) && x.status === "M"))
    assert.equal(git(["rev-parse", `${F1_PIN}:${e.path}`]), e.base_blob, `${e.path} is exempt at F1_PIN too`);
});

test("SF-FT02 W2 at F1_PIN: the only filtered W2 line is a W2 M entry whose F1_PIN blob is not its declared base", () => {
  const atF1 = SFFT02_W2_S6_ENTRIES.filter((e) => e.status === "M" && git(["rev-parse", `${F1_PIN}:${e.path}`]) !== e.base_blob)
    .map((e) => ` M ${e.path}`);
  assert.deepEqual(atF1, SFFT02_W2_AT_F1);
});
