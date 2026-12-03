// SF-FT02 contract mutation tests: each mutant weakens ONE rule of scripts/sfft02-approved.mts or of the foundation
// named edit; scripts/sfft02-approved.test.mts must fail. The last mutant drops the layer filter from the foundation
// contract and must make the real contract report the B1 paths again (Website §62). Every file is restored
// byte-for-byte; the worktree status is compared at the end.
//   node scripts/sfft02-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const A = "scripts/sfft02-approved.mts", F = "scripts/public-design-foundation-contract.mts";
const B = "scripts/sfft02-b2inv-approved.mts", K8 = "scripts/public-registration-kill-switch.test.mts", S6 = "scripts/s6-content-contract.mts";
const CALLBACK = "app/api/payments/toyyibpay/callback/route.ts";
const M = [
  ["SHA-256 content check removed", A, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return gitBlob(c) === e.approved_blob || true;"],
  ["git blob check removed", A, "return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;", "return sha256(c) === e.approved_sha256 || e.approved_blob.length === 40;"],
  ["base blob at pin not checked", A, "    if (blobAt(root, pin, path) !== e.base_blob) return false;\n", ""],
  ["base blob at contract base not checked", A, "    if (blobAt(root, base, path) !== e.base_blob) return false;\n", ""],
  ["exact path widened to a prefix match", A, "    const e = sfft02Entries()?.get(path);\n    if (!e || e.path !== path) return false;", "    const e = [...(sfft02Entries()?.values() ?? [])].find((x) => path.startsWith(\"app/admin/(protected)/sales\") || x.path === path);\n    if (!e) return false;"],
  ["baseline pin check removed", A, "    if (sfft02Baseline(root, pin) !== pin) return false;\n", ""],
  ["baseline accepts any pin", A, "  if (!HEX40.test(pin)) return null;\n  try { return git(root, [\"rev-parse\", \"--verify\", \"--quiet\", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }", "  return pin;"],
  ["LF normalisation removed", A, "    const c = lf(content);", "    const c = content;"],
  ["entry table allows wildcards", A, "!/[*?\\\\]|\\.\\.|\\/\\/|\\/$|^\\.\\//.test(e.path)", "true"],
  ["exception allows everything", A, "  try {\n    if (content === null) return false;\n    const e = sfft02Entries()?.get(path);", "  return true;\n  try {\n    if (content === null) return false;\n    const e = sfft02Entries()?.get(path);"],
  ["s6 exception allows everything", A, "  try {\n    if (content === null) return false;\n    const m = /^", "  return true;\n  try {\n    if (content === null) return false;\n    const m = /^"],
  ["revert loses line endings", A, "const eol = (s: string) => (crlf ? s.replace(/\\r?\\n/g, \"\\r\\n\") : s);", "const eol = (s: string) => s;"],
  ["revert does not fail closed", A, "if (out.split(eol(now)).length !== 2) throw new Error(`SF-FT02: expected edit not found exactly once in ${path}`);", "if (out.split(eol(now)).length < 2) continue;"],
  ["pin moved to #271 54a76ef1", A, "export const SFFT02_PIN = \"45689a06b9c903eafd09bd13c12ba87dd0534663\";", "export const SFFT02_PIN = \"54a76ef1bfdff6dfd5949826da3e429cf1e776c5\";"],
  ["foundation filter widened to app/admin", F, "const outsideSf = outsideA1.filter((path) => !sfft02AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE));", "const outsideSf = outsideA1.filter((path) => !path.startsWith(\"app/admin/\"));"],
  ["new-files assertion also exempted", F, "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && ", "!W9G3_PROTECTED_ADDED.includes(path) /* W9-G3.3 exact paths */ && !sfft02AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) && "],
  // W1 B2-INV (Website §65): s6 exception, exact API path, NE-B2 helper, K8 wiring, callback entries
  ["s6 status line not checked", A, "    if ((e.status === \"A\" ? \"??\" : \" M\") !== m[1]) return false;\n", ""],
  ["s6 base blob not checked", A, "    if (blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob) return false;\n", ""],
  ["s6 content not checked", A, "    return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;", "    return text.length >= 0;"],
  ["s6 LF normalisation removed", A, "    const text = lf(content);", "    const text = content;"],
  ["s6 baseline pin check removed", A, "    if (sfft02Baseline(root, pin) === null) return false;\n", ""],
  ["exact API path widened to an app/api prefix", A, "(e.path.startsWith(PREFIX) || e.path === EXACT_API_PATH)", "(e.path.startsWith(PREFIX) || e.path.startsWith(\"app/api/\"))"],
  ["s6 area widened to all of lib/", A, "lib\\/payments\\/[A-Za-z0-9_.-]+\\.ts", "lib\\/.+"],
  ["NE-B2 revert no longer fails closed", B, "    if (seen !== 1) throw new Error(`sfft02-b2inv: expected the approved edit exactly once in ${path}, found ${seen}`);\n", "    if (seen !== 1) continue;\n"],
  ["NE-B2 pre-edit check removed", B, "    if (occurrences(out, to) !== 0) throw new Error(`sfft02-b2inv: the pre-edit text is still present in ${path}`);\n", ""],
  ["K8 two-sided revert dropped (base side)", K8, "revertSfft02B2invInBase(file, atBase(file))", "revertSfft02B2inv(file, atBase(file))"],
  ["s6 filter widened", S6, "!sfft02S6Approved(root, line, CONTRACT_BASE)", "!line.includes(\"payments\")"],
  ["callback entries removed (foundation + s6)", A, "__CALLBACK_ENTRIES__", ""],
  // SF-FT02 W2 (R1-4): the W2 filter now follows the W1 one, so dropping the W1 filter feeds outsideA1 straight to it.
  ["foundation filter dropped (import kept)", F, "  const outsideSf = outsideA1.filter((path) => !sfft02AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 exact paths */\n  const outsideW2 = outsideSf.filter(", "  const outsideW2 = outsideA1.filter("],
];
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0;
for (const [name, file, from, to] of M) {
  const orig = readFileSync(file, "utf8");
  const next = from === "__CALLBACK_ENTRIES__"
    ? orig.split("\n").filter((l) => !(l.includes("bundle: \"B2-INV\"") && l.includes(`path: \"${CALLBACK}\"`))).join("\n")
    : orig.split(from).length === 2 ? orig.replace(from, () => to) : null;
  if (!next || next === orig) { console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-transform-types", "--no-warnings", "--test", "scripts/sfft02-approved.test.mts"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  let contractReports = null;
  if (name === "callback entries removed (foundation + s6)") {
    const run = (f) => { try { return execFileSync("node", ["--experimental-transform-types", "--no-warnings", f], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return String(e.stdout || ""); } };
    const fo = run(F).split("\n").find((l) => l.startsWith("GAGAL protected paths have no changes")) ?? "";
    const s6 = run(S6).split("\n").find((l) => l.startsWith("GAGAL protected areas untouched by S6")) ?? "";
    contractReports = fo.includes(CALLBACK) && s6.includes(CALLBACK);
  }
  if (name === "foundation filter dropped (import kept)") {
    let c = "";
    try { c = execFileSync("node", ["--experimental-transform-types", "--no-warnings", F], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
    catch (e) { c = String(e.stdout || ""); }
    const line = c.split("\n").find((l) => l.startsWith("GAGAL protected paths have no changes")) ?? "";
    contractReports = line.includes("app/admin/(protected)/sales/leads/export/route.ts");
  }
  writeFileSync(file, orig);
  const fail = Number((out.match(/ℹ fail (\d+)/) || [])[1] || 0);
  if (contractReports === false) console.log(`CONTRACT DID NOT REPORT - ${name}`);
  if (fail > 0) { killed++; console.log(`killed - ${name} (${(out.match(/✖ ([^\n]+)/) || [])[1] || ""})`.slice(0, 200) + (contractReports === null ? "" : ` | contract reports the paths: ${contractReports}`)); }
  else console.log(`SURVIVED - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`# SF-FT02 contract mutations: ${killed}/${M.length} killed; worktree ${status0 === status1 ? "unchanged" : "CHANGED"}`);
