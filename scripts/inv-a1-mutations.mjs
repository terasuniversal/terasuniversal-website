// INV-A1 contract mutation tests: each mutant weakens ONE rule of scripts/inv-a1-approved.mts or of the foundation
// named edit; scripts/inv-a1-foundation.test.mts must fail. Every file is restored byte-for-byte; the worktree status is
// compared at the end.
//   node scripts/inv-a1-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const A = "scripts/inv-a1-approved.mts", F = "scripts/public-design-foundation-contract.mts";
const M = [
  ["SHA-256 content check removed", A, "return sha256(c) === INV_A1_APPROVED_SHA256 && gitBlob(c) === INV_A1_APPROVED_BLOB;", "return gitBlob(c) === INV_A1_APPROVED_BLOB || true;"],
  ["git blob check removed", A, "return sha256(c) === INV_A1_APPROVED_SHA256 && gitBlob(c) === INV_A1_APPROVED_BLOB;", "return sha256(c) === INV_A1_APPROVED_SHA256 || INV_A1_APPROVED_BLOB.length === 40;"],
  ["base blob at pin not checked", A, "    if (blobAt(root, pin, path) !== INV_A1_BASE_BLOB) return false;\n", ""],
  ["base blob at contract base not checked", A, "    if (blobAt(root, base, path) !== INV_A1_BASE_BLOB) return false;\n", ""],
  // git resolves "./app/admin/invoice-pdf/[id]/page.tsx" to the same blob, so a suffix match would admit that alias
  ["exact path widened to a suffix match", A, "if (path !== INV_A1_PATH || content === null) return false;", "if (!path.endsWith(\"invoice-pdf/[id]/page.tsx\") || content === null) return false;"],
  ["baseline pin check removed", A, "    if (invA1Baseline(root, pin) !== pin) return false;\n", ""],
  ["baseline accepts any pin", A, "  if (!HEX40.test(pin)) return null;\n  try { return git(root, [\"rev-parse\", \"--verify\", \"--quiet\", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }", "  return pin;"],
  ["LF normalisation removed", A, "    const c = lf(content);", "    const c = content;"],
  ["exception allows everything", A, "  try {\n    if (path !== INV_A1_PATH || content === null) return false;", "  return true;\n  try {\n    if (path !== INV_A1_PATH || content === null) return false;"],
  ["revert loses line endings", A, "const eol = (s: string) => (crlf ? s.replace(/\\r?\\n/g, \"\\r\\n\") : s);", "const eol = (s: string) => s;"],
  ["revert does not fail closed", A, "if (out.split(eol(now)).length !== 2) throw new Error(`INV-A1: expected edit not found exactly once in ${path}`);", "if (out.split(eol(now)).length < 2) continue;"],
  ["pin moved to main be7cfd29", A, "export const INV_A1_PIN = \"54a76ef1bfdff6dfd5949826da3e429cf1e776c5\";", "export const INV_A1_PIN = \"be7cfd29008d0664b0334ec38ceb9fc401521773\";"],
  ["foundation filter widened to app/admin", F, "const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE));", "const outsideA1 = outsideT1.filter((path) => !path.startsWith(\"app/admin/\"));"],
  ["foundation assertion skips the A1 filter", F, "  const outsideSf = outsideA1.filter(", "  const outsideSf = outsideT1.filter("], // SF-FT02 W1 B1: anchor moved (the assertion now reads the SF-FT02 filter)
  ["new-files assertion also exempted", F, "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && ", "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) && "],
  ["foundation filter dropped (import kept)", F, "  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\n  const outsideSf = outsideA1.filter(", "  const outsideSf = outsideT1.filter("], // SF-FT02 W1 B1: anchor moved
];
// N-2 (Website review, GO-INVOICE-A1): the two ft1r1-foundation named edits sit on base lines 63 and 131 of 54a76ef1.
// The same statements also occur on base lines 71 and 75 (fail-closed tests). Moving an edit to that wrong occurrence
// must be killed: revertInvA1 then no longer finds the exact edit and throws.
{
  const T = "scripts/ft1r1-foundation.test.mts", t0 = readFileSync(T, "utf8").replace(/\r\n/g, "\n");
  const A1 = " // INV-A1: undo A1 first (fails closed)";
  const at63 = "    const now = revertInvA1(p, revertSfft02(p, read(p)));" + A1 + /* SF-FT02 W1 B1 anchor */ "\n    assert.equal(revertFt1r1(p, now), atPin(p), `${p} LF`);";
  const at71 = "    const now = read(p);\n    assert.throws(() => revertFt1r1(p, atPin(p)), /not found exactly once/, `${p} missing`);";
  const at131 = "  const f = revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));" + A1 + /* SF-FT02 W1 B1 anchor */ "\n  assert.equal((f.match(/ft1r1AdminApproved/g) || []).length, 2, \"import + one filter\");";
  const at75 = "  const f = read(W10UX_FOUNDATION);\n  assert.throws(() => revertFt1r1(W10UX_FOUNDATION, f.replace(";
  const one = (t, a, b) => { if (t.split(a).length !== 2) throw new Error(`N-2 anchor not exactly once: ${a.slice(0, 60)}`); return t.replace(a, () => b); };
  const moved71 = one(one(t0, at63, at63.replace("revertInvA1(p, revertSfft02(p, read(p)));" + A1, "read(p);")), at71, at71.replace("const now = read(p);", "const now = revertInvA1(p, revertSfft02(p, read(p)));" + A1));
  const moved75 = one(one(t0, at131, at131.replace("revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));" + A1, "read(W10UX_FOUNDATION);")), at75, at75.replace("const f = read(W10UX_FOUNDATION);", "const f = revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));" + A1));
  M.push(["ft1r1 edit moved to the wrong occurrence (base line 71)", T, t0, moved71]);
  M.push(["ft1r1 edit moved to the wrong occurrence (base line 75)", T, t0, moved75]);
}
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0;
for (const [name, file, from, to] of M) {
  const orig = readFileSync(file, "utf8");
  const next = orig.split(from).length === 2 ? orig.replace(from, () => to) : null;
  if (!next || next === orig) { console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "--test", "scripts/inv-a1-foundation.test.mts"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  finally { writeFileSync(file, orig); }
  const fail = Number((out.match(/ℹ fail (\d+)/) || [])[1] || 0);
  if (fail > 0) { killed++; console.log(`killed - ${name} (${(out.match(/✖ ([^\n]+)/) || [])[1] || ""})`.slice(0, 200)); }
  else console.log(`SURVIVED - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`# INV-A1 contract mutations: ${killed}/${M.length} killed; worktree ${status0 === status1 ? "unchanged" : "CHANGED"}`);
