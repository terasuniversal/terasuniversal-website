// SF-FT02 W2 (R1-4) contract mutation tests: each mutant weakens ONE rule of scripts/sfft02-w2-approved.mts or of its
// wiring into the foundation and s6 contracts; scripts/sfft02-w2-approved.test.mts must then fail (KILLED). Every file
// is restored byte-for-byte and the worktree status is compared at the end. A mutant whose anchor is not found exactly
// once is reported NOT APPLIED and counts as a failure of this script.
//   node scripts/sfft02-w2-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const L = "scripts/sfft02-w2-approved.mts", F = "scripts/public-design-foundation-contract.mts", S6 = "scripts/s6-content-contract.mts";
const ADMIN_FN = "export function sfft02W2ContentApproved(", S6_FN = "export function sfft02W2S6ContentApproved(";
// [name, file, from, to, scope]: when scope is given, `from` must occur exactly once in the text after that marker.
const M = [
  ["SHA-256 content check removed", L, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return gitBlob(c) === e.approved_blob || true;"],
  ["git blob check removed", L, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return sha256(c) === e.approved_sha256 || e.approved_blob.length === 40;"],
  ["base blob at pin not checked", L, "    if (blobAt(root, pin, path) !== e.base_blob) return false;\n", ""],
  ["base blob at contract base not checked", L, "    if (blobAt(root, base, path) !== e.base_blob) return false;\n", ""],
  ["exact path widened to a prefix match", L, "    const e = validateSfft02W2AdminEntries(SFFT02_W2_ADMIN_ENTRIES)?.get(path);\n    if (!e || e.path !== path) return false;", "    const e = [...(validateSfft02W2AdminEntries(SFFT02_W2_ADMIN_ENTRIES)?.values() ?? [])].find((x) => path.startsWith(\"app/admin/(protected)/sales\") || x.path === path);\n    if (!e) return false;"],
  ["baseline pin check removed (foundation)", L, "    if (sfft02W2Baseline(root, pin) !== pin) return false;\n", "", ADMIN_FN],
  ["baseline accepts any pin", L, "  if (!HEX40.test(pin)) return null;\n  try { return git(root, [\"rev-parse\", \"--verify\", \"--quiet\", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }", "  return pin;"],
  ["LF normalisation removed (foundation)", L, "    const c = lf(content);", "    const c = content;"],
  ["entry tables allow wildcards and dot-dot", L, "const BAD_PATH = /[*?\\\\]|\\.\\.|\\/\\/|\\/$|^\\.\\//;", "const BAD_PATH = /$^/;"],
  ["foundation exception allows everything", L, "  try {\n    if (content === null) return false;\n    const e = validateSfft02W2AdminEntries(", "  return true;\n  try {\n    if (content === null) return false;\n    const e = validateSfft02W2AdminEntries("],
  ["s6 exception allows everything", L, "  try {\n    if (content === null) return false;\n    const m = /^", "  return true;\n  try {\n    if (content === null) return false;\n    const m = /^"],
  ["revert loses line endings", L, "const eol = (s: string) => (crlf ? s.replace(/\\r?\\n/g, \"\\r\\n\") : s);", "const eol = (s: string) => s;"],
  ["revert does not fail closed", L, "if (out.split(eol(now)).length !== 2) throw new Error(`SF-FT02 W2: expected edit not found exactly once in ${path}`);", "if (out.split(eol(now)).length < 2) continue;"],
  ["revert skips an edit", L, "for (const [now, before] of SFFT02_W2_EDITS[path] ?? []) {", "for (const [now, before] of (SFFT02_W2_EDITS[path] ?? []).slice(1)) {"],
  ["pin moved back to the W1 pin 45689a06", L, "export const SFFT02_W2_PIN = \"93cd46a3046c2d90530b5e5f8f2e544f4a697ce4\";", "export const SFFT02_W2_PIN = \"45689a06b9c903eafd09bd13c12ba87dd0534663\";"],
  ["types path widened to lib/supabase", L, "e.path === EXACT_TYPES_PATH)", "e.path.startsWith(\"lib/supabase/\"))"],
  ["s6 area widened to all of supabase/", L, "supabase\\/(migrations|tests\\/crm_rbac)\\/[A-Za-z0-9_.-]+\\.sql", "supabase\\/.+"],
  ["s6 status line not checked", L, "    if ((e.status === \"A\" ? \"??\" : \" M\") !== m[1]) return false;\n", ""],
  ["s6 base blob not checked", L, "    if (blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob) return false;\n", ""],
  ["s6 content not checked", L, "    return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;", "    return text.length >= 0;"],
  ["s6 baseline pin check removed", L, "    if (sfft02W2Baseline(root, pin) !== pin) return false;\n", "", S6_FN],
  ["s6 LF normalisation removed", L, "    const text = lf(content);", "    const text = content;"],
  ["an entry removed (tasks actions)", L, "__DROP_ENTRY__", ""],
  ["foundation filter widened to app/admin", F, "const outsideW2 = outsideSf.filter((path) => !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE));", "const outsideW2 = outsideSf.filter((path) => !path.startsWith(\"app/admin/\"));"],
  ["new-files assertion also exempted", F, "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && ", "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) && "],
  ["foundation filter dropped (import kept)", F, "  const outsideW2 = outsideSf.filter((path) => !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W2 exact paths */\n  assert.deepEqual(outsideW2, [], outsideW2.join(\", \"));\n", "  assert.deepEqual(outsideSf, [], outsideSf.join(\", \"));\n"],
  ["s6 filter widened", S6, "!sfft02W2S6Approved(root, line, CONTRACT_BASE)", "!line.includes(\"supabase\")"],
];
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0, notApplied = 0;
for (const [name, file, from, to, scope] of M) {
  const orig = readFileSync(file, "utf8");
  let next = null;
  if (from === "__DROP_ENTRY__") {
    const lines = orig.split("\n");
    const i = lines.findIndex((l) => l.includes("path: \"app/admin/(protected)/sales/tasks/actions.ts\"") && l.includes("approved_sha256"));
    if (i >= 0) { lines.splice(i, 1); next = lines.join("\n"); }
  } else {
    const at = scope ? orig.indexOf(scope) : 0;
    const tail = at >= 0 ? orig.slice(at) : "";
    if (at >= 0 && tail.split(from).length >= 2 && (scope ? true : orig.split(from).length === 2)) {
      const i = at + tail.indexOf(from);
      next = orig.slice(0, i) + to + orig.slice(i + from.length);
    }
  }
  if (!next || next === orig) { notApplied += 1; console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "--test", "scripts/sfft02-w2-approved.test.mts"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  finally { writeFileSync(file, orig); }
  const failed = /^ℹ fail [1-9]/m.test(out) || /^not ok/m.test(out);
  if (failed) killed += 1;
  console.log(`${failed ? "KILLED  " : "SURVIVED"} - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`\n${killed}/${M.length} mutants killed; ${notApplied} not applied; worktree ${status1 === status0 ? "unchanged" : "CHANGED"}`);
process.exit(killed === M.length && status1 === status0 ? 0 : 1);
