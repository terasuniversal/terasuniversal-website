/**
 * S6-F1-R1 (OWNER-CRM-F1-S6-R1-20261129): the S6 "protected areas" contract exempts exactly the four supabase/ files
 * that the Sales Timeline F1 hotfix (OWNER-CRM-SALES-TIMELINE-20261129) adds, and only while each is exactly the
 * approved F1 content. Same rules as F-T1-r1, in its own manifest:
 *   - no wildcard, no directory entry: only the four paths in F1_PATHS, each status "A" (a new file);
 *   - the manifest (scripts/f1-manifest.json) is pinned by SHA-256, must declare the pinned baseline and exactly F1_PATHS;
 *   - the baseline b7ea35f2 must resolve to exactly that commit (no HEAD or merge-base fallback);
 *   - per path: absent at the pinned baseline AND at the contract base, and the file now hashes (LF-normalised) to
 *     approved_sha256 and approved_blob;
 *   - deletions, renames, modifications ("D", " M"), any other path and every failure are never exempt (fail closed).
 * revertF1S6() undoes the two named edits this approval makes to scripts/s6-content-contract.mts, so a test can prove
 * the rest of that contract is byte-for-byte the pinned baseline.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const F1_PIN = "b7ea35f2cf7bcf53ede34cbbf477bb85d5251d85";
export const F1_MANIFEST = "scripts/f1-manifest.json";
export const F1_MANIFEST_SHA256 = "d55d89c30f18392c2070253cbb1d7354569b5528b43d75a37509f805372fd29b";
export const F1_PATHS = [
  "supabase/migrations/20261201160000_sales_activity_insert_module_parity.sql",
  "supabase/tests/crm_rbac/70_f1.sql",
  "supabase/tests/crm_rbac/mutations_f1.sh",
  "supabase/tests/crm_rbac/run_f1.sh",
] as const;
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;

export type F1Entry = { path: string; status: string; approved_sha256: string; approved_blob: string; eol: string };
export const lf = (s: string) => s.replace(/\r\n/g, "\n");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const gitBlob = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

function git(root: URL, args: string[]): string {
  return execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}
const blobAt = (root: URL, rev: string, path: string): string | null => {
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${rev}:${path}`]) || null; } catch { return null; }
};

/** The pinned baseline must exist and be exactly the pinned commit; otherwise null (fail closed). */
export function f1Baseline(root: URL, pin: string = F1_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** The manifest JSON validated in full against F1_PATHS (no pin or file checks); null on any problem. */
export function f1ParseManifest(text: string, pin: string = F1_PIN): Map<string, F1Entry> | null {
  try {
    const m = JSON.parse(text);
    if (m.baseline !== pin || m.count !== F1_PATHS.length || !Array.isArray(m.files) || m.files.length !== F1_PATHS.length) return null;
    const out = new Map<string, F1Entry>();
    for (const e of m.files as F1Entry[]) {
      const ok = typeof e.path === "string" && (F1_PATHS as readonly string[]).includes(e.path) && e.status === "A" && e.eol === "LF"
        && HEX64.test(e.approved_sha256) && HEX40.test(e.approved_blob) && !out.has(e.path);
      if (!ok) return null;
      out.set(e.path, e);
    }
    return out.size === F1_PATHS.length ? out : null;
  } catch { return null; }
}

/** The pinned manifest (SHA-256 of its LF text, then f1ParseManifest); null on any problem. */
export function f1Manifest(root: URL, pin: string = F1_PIN, expectedSha: string = F1_MANIFEST_SHA256): Map<string, F1Entry> | null {
  try {
    const file = join(fileURLToPath(root), F1_MANIFEST);
    if (!existsSync(file)) return null;
    const text = lf(readFileSync(file, "utf8"));
    if (sha256(text) !== expectedSha) return null;
    return f1ParseManifest(text, pin);
  } catch { return null; }
}

/**
 * Pure decision for one S6 status line: exempt only "?? <path>" for a manifest entry whose file was absent at the pinned
 * baseline and at the contract base, and whose current LF content has the approved SHA-256 and git blob.
 */
export function f1LineOk(line: string, entry: F1Entry | undefined, content: string | null, blobAtPin: string | null, blobAtBase: string | null): boolean {
  if (!entry || line !== `?? ${entry.path}` || entry.status !== "A") return false;
  if (blobAtPin !== null || blobAtBase !== null || content === null) return false;
  const c = lf(content);
  return sha256(c) === entry.approved_sha256 && gitBlob(c) === entry.approved_blob;
}

/** For the s6 protected-areas check: true only for an approved F1 line (see header); every failure is false. */
export function f1S6Approved(root: URL, line: string, base: string, pin: string = F1_PIN): boolean {
  try {
    if (f1Baseline(root, pin) !== pin) return false;
    const m = /^\?\? (supabase\/.+)$/.exec(line);
    if (!m) return false;
    const entry = f1Manifest(root, pin)?.get(m[1]);
    if (!entry) return false;
    const file = join(fileURLToPath(root), entry.path);
    const content = existsSync(file) ? readFileSync(file, "utf8") : null;
    return f1LineOk(line, entry, content, blobAt(root, pin, entry.path), blobAt(root, base, entry.path));
  } catch { return false; }
}

/** The two S6-F1-R1 named edits to scripts/s6-content-contract.mts, as [now, before]. */
export const F1_S6_EDITS: [string, string][] = [
  [
    "import { CONTRACT_BASE, changedSinceBase } from \"./contract-base.mts\";\nimport { f1S6Approved } from \"./f1-approved.mts\"; // S6-F1-R1: the four exact Sales Timeline F1 supabase/ paths, content-gated\n",
    "import { changedSinceBase } from \"./contract-base.mts\";\n",
  ],
  [
    "  // S6-F1-R1: every rejected line is listed (not only the first), and only the four exact F1 paths are exempt (f1-approved.mts).\n  const rejected = changed.split(\"\\n\").filter(Boolean).filter((line) => !allowed.has(line) && !f1S6Approved(root, line, CONTRACT_BASE));\n  assert.deepEqual(rejected, [], rejected.join(\", \"));\n",
    "  for (const line of changed.split(\"\\n\").filter(Boolean)) assert.ok(allowed.has(line), line);\n",
  ],
];

/** Undo the S6-F1-R1 named edits; each must be found exactly once, otherwise this throws (fail closed). */
export function revertF1S6(text: string): string {
  let out = lf(text);
  for (const [now, before] of F1_S6_EDITS) {
    if (out.split(now).length !== 2) throw new Error("S6-F1-R1: named edit not found exactly once");
    out = out.replace(now, () => before);
  }
  return out;
}
