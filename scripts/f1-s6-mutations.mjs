// S6-F1-R1 contract mutation tests: each mutant weakens ONE rule of scripts/f1-approved.mts or the S6 named edit;
// scripts/f1-s6.test.mts must fail. Every file is restored byte-for-byte; the worktree status is compared at the end.
//   node scripts/f1-s6-mutations.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const env = { ...process.env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" };
const A = "scripts/f1-approved.mts", S6 = "scripts/s6-content-contract.mts";
const M = [
  ["SHA-256 content check removed", A, "return sha256(c) === entry.approved_sha256 && gitBlob(c) === entry.approved_blob;", "return gitBlob(c) === entry.approved_blob || true;"],
  ["git blob check removed", A, "return sha256(c) === entry.approved_sha256 && gitBlob(c) === entry.approved_blob;", "return sha256(c) === entry.approved_sha256 || entry.approved_blob.length === 40;"],
  ["absent-at-baseline/base check removed", A, "if (blobAtPin !== null || blobAtBase !== null || content === null) return false;", "if (content === null) return false;"],
  ["status A requirement removed (line)", A, "if (!entry || line !== `?? ${entry.path}` || entry.status !== \"A\") return false;", "if (!entry || !line.endsWith(entry.path)) return false;"],
  ["status line regex accepts any status", A, "const m = /^\\?\\? (supabase\\/.+)$/.exec(line);", "const m = /^.. (supabase\\/.+)$/.exec(line);"],
  ["manifest path allow-list removed", A, "(F1_PATHS as readonly string[]).includes(e.path)", "e.path.startsWith(\"supabase/\")"],
  ["manifest status A requirement removed", A, "&& e.status === \"A\" && e.eol === \"LF\"", "&& e.eol === \"LF\""],
  ["manifest SHA-256 pin removed", A, "if (sha256(text) !== expectedSha) return null;", ""],
  ["baseline pin check removed", A, "if (f1Baseline(root, pin) !== pin) return false;\n    const m = ", "const m = "],
  ["exception allows everything", A, "  } catch { return false; }\n}\n\n/** The two S6-F1-R1", "  } catch { return false; }\n}\nexport const __m = 1;\n/** The two S6-F1-R1"],
  ["S6 exception widened to all supabase/ lines", S6, "!f1S6Approved(root, line, CONTRACT_BASE)", "!line.startsWith(\"?? supabase/\")"],
  ["S6 back to stop-at-first diagnostics", S6, "  assert.deepEqual(rejected, [], rejected.join(\", \"));\n", "  assert.ok(rejected.length === 0, rejected[0]);\n"],
];
// "exception allows everything": also short-circuit f1S6Approved to true.
const special = { "exception allows everything": (s) => s.replace("export function f1S6Approved(root: URL, line: string, base: string, pin: string = F1_PIN): boolean {\n  try {", "export function f1S6Approved(root: URL, line: string, base: string, pin: string = F1_PIN): boolean {\n  return true;\n  try {") };
const status0 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
let killed = 0;
for (const [name, file, from, to] of M) {
  const orig = readFileSync(file, "utf8");
  let next = special[name] ? special[name](orig) : (orig.split(from).length === 2 ? orig.replace(from, () => to) : null);
  if (!next || next === orig) { console.log(`NOT APPLIED - ${name}`); continue; }
  writeFileSync(file, next);
  let out = "";
  try { out = execFileSync("node", ["--experimental-strip-types", "--no-warnings", "--test", "scripts/f1-s6.test.mts"], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
  finally { writeFileSync(file, orig); }
  const fail = Number((out.match(/ℹ fail (\d+)/) || [])[1] || 0);
  if (fail > 0) { killed++; console.log(`killed - ${name} (${(out.match(/✖ ([^\n]+)/) || [])[1] || ""})`.slice(0, 200)); }
  else console.log(`SURVIVED - ${name}`);
}
const status1 = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8", env });
console.log(`# S6-F1-R1 contract mutations: ${killed}/${M.length} killed; worktree ${status0 === status1 ? "unchanged" : "CHANGED"}`);
