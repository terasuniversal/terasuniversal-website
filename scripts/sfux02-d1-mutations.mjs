// SF-UX02 D1 mutation tests (OWNER GO N-5): each mutant weakens ONE rule of the D1 contract layer
// (scripts/sfux02-d1-approved.mts) or of its wiring into the s6 and foundation gates, and scripts/sfux02-d1-approved.test.mts
// must then fail (KILLED). Every file is restored byte-for-byte and the worktree status is compared at the end. A mutant
// whose anchor is not found exactly once is reported NOT APPLIED and counts as a failure.
//   node scripts/sfux02-d1-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const L = "scripts/sfux02-d1-approved.mts", F = "scripts/public-design-foundation-contract.mts", S6 = "scripts/s6-content-contract.mts";
const TEST = "scripts/sfux02-d1-approved.test.mts";
// [name, file, from, to]
const M = [
  // --- the content gate ---------------------------------------------------------------------------------------------
  ["SHA-256 content check removed", L, "return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;", "return gitBlob(text) === e.approved_blob || true;"],
  ["git blob check removed", L, "return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;", "return sha256(text) === e.approved_sha256 || e.approved_blob.length === 40;"],
  ["LF normalisation removed", L, "    const text = lf(content);", "    const text = content;"],
  ["status line not compared", L, "if (!e || e.path !== m[2] || lineOf(e) !== line) return false;", "if (!e || e.path !== m[2]) return false;"],
  // No mutant widens the status regex: it is equivalent, since the exact lineOf(e) !== line compare above rejects any other status.
  ["base blob at the pin not checked (M)", L, "e.status === \"M\" ? blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob", "e.status === \"M\" ? blobAt(root, base, e.path) !== e.base_blob"],
  ["base blob at the contract base not checked (M)", L, "e.status === \"M\" ? blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob", "e.status === \"M\" ? blobAt(root, pin, e.path) !== e.base_blob"],
  ["absent-at-pin check removed (A)", L, ": blobAt(root, pin, e.path) !== null || blobAt(root, base, e.path) !== null) return false;", ": blobAt(root, base, e.path) !== null) return false;"],
  ["absent-at-base check removed (A)", L, ": blobAt(root, pin, e.path) !== null || blobAt(root, base, e.path) !== null) return false;", ": blobAt(root, pin, e.path) !== null) return false;"],
  ["contract base need not be a commit", L, "    if (!isCommit(root, base)) return false;\n", ""],
  ["baseline pin check removed", L, "    if (sfux02D1Baseline(root, pin) !== pin) return false;\n    if (!isCommit", "    if (!isCommit"],
  ["baseline accepts any pin", L, "  if (!HEX40.test(pin)) return null;\n  try { return git(root, [\"rev-parse\", \"--verify\", \"--quiet\", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }", "  return pin;"],
  ["pin moved to the D1 HEAD 64623341", L, "export const SFUX02_D1_PIN = \"e45dd30a006e85727c9994894dcc7a99ccbd98c3\";", "export const SFUX02_D1_PIN = \"646233412577d721e1a8716bd8f96f97b4cc861d\";"],
  ["gate allows everything", L, "  try {\n    if (content === null) return false;\n    const m = ", "  return true;\n  try {\n    if (content === null) return false;\n    const m = "],
  ["N-5 scripts exempted by the gates", L, "    const e = validateSfux02D1Entries(SFUX02_D1_ENTRIES)?.get(m[2]);", "    const e = validateSfux02D1Entries([...SFUX02_D1_ENTRIES, ...SFUX02_D1_N5_ENTRIES])?.get(m[2]);"],
  ["new-files rule accepts modified paths", L, "  return !!e && e.status === \"A\" && sfux02D1LineApproved(root, `?? ${path}`, base, pin);", "  return !!e && sfux02D1LineApproved(root, lineOf(e), base, pin);"],
  ["exact path widened to a prefix match", L, "  const e = SFUX02_D1_ENTRIES.find((x) => x.path === path);\n  return !!e && sfux02D1LineApproved(", "  const e = SFUX02_D1_ENTRIES.find((x) => x.path === path || path.startsWith(\"app/admin/(protected)/sponsorships\"));\n  return !!e && sfux02D1LineApproved("],
  ["table allows wildcards and dot-dot", L, "const BAD_PATH = /[*?\\\\]|\\.\\.|\\/\\/|\\/$|^\\.\\//;", "const BAD_PATH = /$^/;"],
  ["table allows any area", L, "&& AREA.test(e.path) && ", "&& "],
  ["an entry removed (sponsorship list page)", L, "__DROP_ENTRY__", ""],
  // --- the manifest -------------------------------------------------------------------------------------------------
  ["manifest ignores an unlisted path", L, "    if (!e) { problems.push(`unlisted path: ${raw}`); continue; }", "    if (!e) continue;"],
  ["manifest ignores a missing path", L, "  for (const p of [...all.keys(), SFUX02_D1_SELF]) if (!seen.has(p)) problems.push(`missing path: ${p}`);", ""],
  ["manifest ignores the status", L, "    if (status !== e.status) { problems.push(`wrong status: ${raw}`); continue; }", ""],
  ["manifest ignores the content", L, "    if (blobOf(path) !== e.approved_blob) problems.push(`different content: ${path}`);", ""],
  ["manifest accepts rename lines", L, "    if (extra !== undefined || !path) { problems.push(`unexpected line: ${raw}`); continue; }", "    if (!path) { problems.push(`unexpected line: ${raw}`); continue; }"],
  ["manifest skips the pin check", L, "  if (sfux02D1Baseline(root, pin) !== pin) return [`pin not found: ${pin}`];\n", ""],
  // --- the revert ---------------------------------------------------------------------------------------------------
  ["revert loses line endings", L, "const eol = (s: string) => (crlf ? s.replace(/\\r?\\n/g, \"\\r\\n\") : s);", "const eol = (s: string) => s;"],
  ["revert does not fail closed", L, "if (out.split(eol(now)).length !== 2) throw new Error(`SF-UX02 D1: expected edit not found exactly once in ${path}`);", "if (out.split(eol(now)).length < 2) continue;"],
  ["revert skips an edit", L, "for (const [now, before] of SFUX02_D1_EDITS[path] ?? []) {", "for (const [now, before] of (SFUX02_D1_EDITS[path] ?? []).slice(1)) {"],
  ["overlap restore without the content check", L, "    if (!e || sha256(c) !== e.approved_sha256 || gitBlob(c) !== e.approved_blob) throw", "    if (!e) throw"],
  // --- the gate wiring ----------------------------------------------------------------------------------------------
  ["foundation filter widened to app/admin", F, "const outsideD1 = outsideW3.filter((path) => !sfux02D1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE));", "const outsideD1 = outsideW3.filter((path) => !path.startsWith(\"app/admin/\"));"],
  ["foundation filter dropped (import kept)", F, "  const outsideD1 = outsideW3.filter((path) => !sfux02D1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-UX02 D1 exact paths */\n  assert.deepEqual(outsideD1, [], outsideD1.join(\", \"));\n", "  assert.deepEqual(outsideW3, [], outsideW3.join(\", \"));\n"],
  ["new-files exemption widened to the sponsorships folder", F, "    && !sfux02D1AddedApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) /* SF-UX02 D1 exact added paths */);", "    && !path.startsWith(\"app/admin/(protected)/sponsorships/\") /* SF-UX02 D1 exact added paths */);"],
  ["new-files exemption uses the changed-files rule", F, "    && !sfux02D1AddedApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) /* SF-UX02 D1 exact added paths */);", "    && !sfux02D1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) /* SF-UX02 D1 exact added paths */);"],
  ["s6 filter widened to supabase/", S6, "    && !sfux02D1S6Approved(root, line, CONTRACT_BASE) /* SF-UX02 D1 exact paths */);", "    && !line.includes(\"supabase/\") /* SF-UX02 D1 exact paths */);"],
  ["s6 filter dropped (import kept)", S6, "\n    && !sfux02D1S6Approved(root, line, CONTRACT_BASE) /* SF-UX02 D1 exact paths */);", ");"],
];
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0, notApplied = 0;
for (const [name, file, from, to] of M) {
  const orig = readFileSync(file, "utf8");
  let next = null;
  if (from === "__DROP_ENTRY__") {
    const lines = orig.split("\n");
    const i = lines.findIndex((l) => l.includes("path: \"app/admin/(protected)/sponsorships/page.tsx\"") && l.includes("approved_sha256"));
    if (i >= 0) { lines.splice(i, 1); next = lines.join("\n"); }
  } else if (orig.split(from).length === 2) {
    next = orig.replace(from, () => to);
  }
  if (!next || next === orig) { notApplied += 1; console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "--test", TEST], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  finally { writeFileSync(file, orig); }
  const failed = /^ℹ fail [1-9]/m.test(out) || /^not ok/m.test(out);
  if (failed) killed += 1;
  console.log(`${failed ? "KILLED  " : "SURVIVED"} - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`\n${killed}/${M.length} mutants killed; ${notApplied} not applied; worktree ${status1 === status0 ? "unchanged" : "CHANGED"}`);
process.exit(killed === M.length && status1 === status0 ? 0 : 1);
