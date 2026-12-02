/**
 * F-T1-r1 (PROPOSAL, local only; requires a separate Owner decision before use): the public-design-foundation contract
 * exempts exactly the 29 app/admin/(protected) files that CRM Training T1 (OWNER-TRAINING-T1-20261125) modifies, and
 * only while each file's content is exactly the approved T1 content. This is the CE-1 pattern applied to a fixed list:
 *   - no wildcard, no directory entry, no new / deleted / renamed file: only status "M" paths listed in the manifest;
 *   - the manifest (scripts/ft1r1-admin-manifest.json) is pinned by SHA-256 and must declare the pinned baseline;
 *   - the baseline a03b8062 must resolve to exactly that commit (no HEAD, no merge-base fallback);
 *   - per path: the file at the pinned baseline must be the manifest's base_blob, and the file now must hash
 *     (LF-normalised) to approved_sha256 and approved_blob;
 *   - anything missing, malformed or different fails closed: the path is simply not exempted, so the contract's
 *     existing protected-path assertion rejects it exactly as before.
 * The "no new files" assertion is NOT given this exception (T1 adds no protected file), and CE-1 is untouched.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FT1R1_PIN = "be7cfd29008d0664b0334ec38ceb9fc401521773";
// One CRM manifest for all 43 paths (F-T1-r1_43_PATHS_r6_OPTB.json; re-pinned to main be7cfd29 after Sales Timeline F1,
// OWNER-CRM-T1-RECONCILIATION-20261129: all 43 base_blob values unchanged); each contract uses only its own entries.
// r6 (Owner Option B, 2026-11-27) adds exactly one foundation path: app/admin/(protected)/participants/ParticipantForm.tsx.
export const FT1R1_MANIFEST = "scripts/ft1r1-manifest.json";
// r8 (T1-c, OWNER-CRM-T1-REMEDIATION-20261201): +6 foundation paths (Training export/import audit, SF-16), 3 foundation
// entries re-approved (schedules/new, schedules/actions, participants/import) and +2 supabase/ paths (T1-c migration,
// 63_t1c test). All base_blob values still pinned to be7cfd29; every pre-existing entry otherwise unchanged.
// r9 (T1-d, OWNER-CRM-G6F7-LOCAL-20261201): +2 supabase/ paths only (T1-d migration, 64_t1d test); every r8 entry unchanged.
// r10 (SF-FT02 W1 B1, OWNER-CRM-SF-FT02-20261202): +2 supabase/ paths only (O-1 migration, 65_sfft02_b1 test), provenance
// "SF-FT02 W1 B1" (this manifest is the inventory container, not T1 ownership); every r9 entry unchanged.
export const FT1R1_MANIFEST_SHA256 = "8bc45fee5c48cd5e1fe4c15049540d336f2b6cf8bf720513e4e01434120510d0"; // r10; r9 was 08ad503b, r8 abe4cd41, r7 d0acd8d0, r6 088745a0
export const FT1R1_COUNT = 35; // foundation entries (r7: 29)
export const FT1R1_TOTAL = 55; // r10 (r9: 53, r8: 51, r7: 43)
const PREFIX = "app/admin/(protected)/";
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;

type Entry = { path: string; status: string; base_blob: string; approved_blob: string; approved_sha256: string; eol: string };
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const gitBlob = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

function git(root: URL, args: string[]): string {
  return execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** The pinned baseline must exist and be exactly the pinned commit; otherwise null (fail closed). */
export function ft1r1Baseline(root: URL, pin: string = FT1R1_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** The approved manifest, validated in full; null on any problem (fail closed). */
export function ft1r1Manifest(root: URL, pin: string = FT1R1_PIN): Map<string, Entry> | null {
  try {
    const file = join(fileURLToPath(root), FT1R1_MANIFEST);
    if (!existsSync(file)) return null;
    const text = lf(readFileSync(file, "utf8"));
    if (sha256(text) !== FT1R1_MANIFEST_SHA256) return null;
    const m = JSON.parse(text);
    if (m.baseline !== pin || m.count !== FT1R1_TOTAL || !Array.isArray(m.files) || m.files.length !== FT1R1_TOTAL) return null;
    if (m.by_contract?.foundation !== FT1R1_COUNT || m.by_contract?.w9g1 !== 1 || m.by_contract?.s6 !== 19) return null;
    const out = new Map<string, Entry>();
    for (const e of (m.files as (Entry & { contract: string })[]).filter((x) => /^public-design-foundation-contract /.test(x.contract))) {
      const ok = typeof e.path === "string" && e.path.startsWith(PREFIX) && !/[*?\\]|\.\.|\/\/|\/$/.test(e.path)
        && e.status === "M" && e.eol === "LF" && HEX40.test(e.base_blob) && HEX40.test(e.approved_blob) && HEX64.test(e.approved_sha256)
        && e.base_blob !== e.approved_blob && !out.has(e.path);
      if (!ok) return null;
      out.set(e.path, e);
    }
    return out.size === FT1R1_COUNT ? out : null;
  } catch { return null; }
}

/**
 * True only for one of the 29 approved paths whose current content is exactly the approved T1 content, whose
 * pinned-baseline blob is the declared base, AND whose blob at the contract base being compared against is that same
 * declared base. The last condition keeps the exception to exactly the T1 delta: against an older contract base, any
 * earlier change to the same file is still reported exactly as it was before (the path is then not exempted).
 * Every other path, and every failure, is false.
 */
export function ft1r1AdminApproved(root: URL, path: string, base: string, pin: string = FT1R1_PIN): boolean {
  try {
    if (ft1r1Baseline(root, pin) !== pin) return false;
    const entry = ft1r1Manifest(root, pin)?.get(path);
    if (!entry) return false;
    if (git(root, ["rev-parse", "--verify", "--quiet", `${pin}:${path}`]) !== entry.base_blob) return false;
    if (git(root, ["rev-parse", "--verify", "--quiet", `${base}:${path}`]) !== entry.base_blob) return false;
    const file = join(fileURLToPath(root), path);
    if (!existsSync(file)) return false;
    const content = lf(readFileSync(file, "utf8"));
    return sha256(content) === entry.approved_sha256 && gitBlob(content) === entry.approved_blob;
  } catch { return false; }
}

// ---------------------------------------------------------------------------------------------------------------------
// Owner GO F-T1-r1 43 paths (r6): 14 more T1 paths in two more Website contracts.
//   lib/validation/schemas.ts   -> scripts/w9g1-ebook-lead-contract.mts (named-edit integrity, BEFORE pin)
//   13 supabase/ paths          -> scripts/s6-content-contract.mts (protected areas: Supabase)
// Same rules: manifest pinned by SHA-256 and bound to the pinned baseline; exact paths; content-gated; fail closed.
export const FT1R1_ADDENDUM = FT1R1_MANIFEST; // same combined manifest (its w9g1 and s6 entries)
export const FT1R1_ADDENDUM_SHA256 = FT1R1_MANIFEST_SHA256;
export const FT1R1_SCHEMAS = "lib/validation/schemas.ts";
type AEntry = { path: string; status: string; base_blob: string | null; approved_blob: string; approved_sha256: string; eol: string; contract: string };

export function ft1r1Addendum(root: URL, pin: string = FT1R1_PIN): Map<string, AEntry> | null {
  try {
    if (ft1r1Baseline(root, pin) !== pin) return null;
    const file = join(fileURLToPath(root), FT1R1_ADDENDUM);
    if (!existsSync(file)) return null;
    const text = lf(readFileSync(file, "utf8"));
    if (sha256(text) !== FT1R1_ADDENDUM_SHA256) return null;
    const m = JSON.parse(text);
    if (m.baseline !== pin || m.count !== FT1R1_TOTAL || !Array.isArray(m.files) || m.files.length !== FT1R1_TOTAL) return null;
    const out = new Map<string, AEntry>();
    for (const e of (m.files as AEntry[]).filter((x) => !/^public-design-foundation-contract /.test(x.contract))) {
      const isSchemas = e.path === FT1R1_SCHEMAS && e.status === "M" && /^w9g1-ebook-lead-contract /.test(e.contract);
      const isSupabase = typeof e.path === "string" && /^supabase\/(migrations|tests\/crm_rbac)\/[A-Za-z0-9_.-]+$/.test(e.path)
        && (e.status === "A" || e.status === "M") && /^s6-content-contract /.test(e.contract);
      const blobs = e.status === "A" ? e.base_blob === null : HEX40.test(e.base_blob ?? "");
      const ok = (isSchemas || isSupabase) && blobs && e.eol === "LF" && HEX40.test(e.approved_blob) && HEX64.test(e.approved_sha256) && !out.has(e.path);
      if (!ok) return null;
      out.set(e.path, e);
    }
    if (out.size !== 20 || [...out.values()].filter((e) => e.path.startsWith("supabase/")).length !== 19 || !out.has(FT1R1_SCHEMAS)) return null;
    return out;
  } catch { return null; }
}

const blobAt = (root: URL, rev: string, path: string): string | null => { try { return git(root, ["rev-parse", "--verify", "--quiet", `${rev}:${path}`]) || null; } catch { return null; } };
const contentOk = (root: URL, e: AEntry): boolean => {
  const file = join(fileURLToPath(root), e.path);
  if (!existsSync(file)) return false;
  const c = lf(readFileSync(file, "utf8"));
  return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;
};

/** The two T1 named edits to lib/validation/schemas.ts, as [now, before]. */
const SCHEMAS_EDITS: [string, string][] = [
  [
    "    trainer_name: z.string().trim().max(160).optional().or(z.literal(\"\")),\n    // T1: optional link to a trainer record (app.t1_guard_schedule_trainer requires it to be active when set or\n    // changed). trainer_name stays free text for legacy schedules and display.\n    trainer_id: z.string().trim().uuid(\"Select an active trainer\").optional().or(z.literal(\"\")),\n",
    "    trainer_name: z.string().trim().max(160).optional().or(z.literal(\"\")),\n",
  ],
  [
    "export type WahFailedCorrectionInput = z.infer<typeof wahFailedCorrectionSchema>;\n\n// T1 assessment accountability: the qualified Assessor who actually assessed the participant (public.assessors,\n// active and assigned to the schedule or the participant's group) and a reference to the retained evidence. Limits\n// mirror app.t1_assert_assessment_evidence, which re-checks them (and the assignment) in the database.\nexport const assessmentEvidenceSchema = z.object({\n  evidence_assessor_id: z.string().trim().uuid(\"Select the Assessor who assessed this participant.\"),\n  evidence_reference: z.string().trim().min(3, \"Enter an evidence reference of at least 3 characters.\").max(200),\n});\nexport type AssessmentEvidenceInput = z.infer<typeof assessmentEvidenceSchema>;\n",
    "export type WahFailedCorrectionInput = z.infer<typeof wahFailedCorrectionSchema>;\n",
  ],
];

/**
 * For the w9g1 integrity check: when (and only when) lib/validation/schemas.ts is exactly the approved T1 content,
 * undo the two T1 named edits (each must be found exactly once) so the existing W9-G3 / W9-G1 reverts and the BEFORE
 * pin see the pre-T1 file. Any other content is returned unchanged, so a third edit, a changed edit or a missing
 * manifest/baseline still fails the pin exactly as before. Other paths are untouched.
 */
export function revertFt1r1Schemas(root: URL, path: string, text: string, pin: string = FT1R1_PIN): string {
  if (path !== FT1R1_SCHEMAS) return text;
  const e = ft1r1Addendum(root, pin)?.get(FT1R1_SCHEMAS);
  if (!e || blobAt(root, pin, FT1R1_SCHEMAS) !== e.base_blob || sha256(lf(text)) !== e.approved_sha256) return text;
  let out = lf(text);
  for (const [now, before] of SCHEMAS_EDITS) {
    if (out.split(now).length !== 2) throw new Error("F-T1-r1: schemas.ts T1 edit not found exactly once");
    out = out.replace(now, () => before);
  }
  if (gitBlob(out) !== e.base_blob) throw new Error("F-T1-r1: schemas.ts revert does not reproduce the pinned base");
  return out;
}

/**
 * For the s6 protected-areas check: true only for a status line of one of the 11 approved supabase/ paths whose status
 * matches the manifest (A -> "?? path", M -> " M path"), whose content is exactly the approved T1 content, and whose
 * base is right (A: absent at the pinned baseline AND at the contract base; M: base_blob at both). Deletions, renames,
 * other paths and every failure are false.
 */
export function ft1r1S6Approved(root: URL, line: string, base: string, pin: string = FT1R1_PIN): boolean {
  try {
    const m = /^( M|\?\?) (supabase\/.+)$/.exec(line);
    if (!m) return false;
    const e = ft1r1Addendum(root, pin)?.get(m[2]);
    if (!e || !e.path.startsWith("supabase/")) return false;
    if ((e.status === "A" ? "??" : " M") !== m[1]) return false;
    const want = e.status === "A" ? null : e.base_blob;
    if (blobAt(root, pin, e.path) !== want || blobAt(root, base, e.path) !== want) return false;
    return contentOk(root, e);
  } catch { return false; }
}

/** F-T1-r1 named edits, as [now, before], per file. revertFt1r1(path, text) undoes ONLY these (fails closed). */
export const FT1R1_EDITS: Record<string, [string, string][]> = {
  "scripts/public-design-foundation-contract.mts": [
    [
      "import { w10uxAdminBoundaryApproved } from \"./w10ux-approved.mts\"; // CE-1: the one admin loading boundary, content-gated\nimport { ft1r1AdminApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 28 exact Training T1 admin paths, content-gated\n",
      "import { w10uxAdminBoundaryApproved } from \"./w10ux-approved.mts\"; // CE-1: the one admin loading boundary, content-gated\n",
    ],
    [
      "  const outsideT1 = changed.filter((path) => !ft1r1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* F-T1-r1 exact paths */\n  assert.deepEqual(outsideT1, [], outsideT1.join(\", \"));\n",
      "  assert.deepEqual(changed, [], changed.join(\", \"));\n",
    ],
  ],
  "scripts/w9g3-ebook-contract.mts": [
    [
      "import { revertW10uxFoundation, W10UX_FOUNDATION } from \"./w10ux-approved.mts\"; // CE-1 is later than W9-G3: undone first\nimport { revertFt1r1Foundation, t1cAuditServerApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone before it; T1-c: the one Training audit service-role importer, content-gated\n",
      "import { revertW10uxFoundation, W10UX_FOUNDATION } from \"./w10ux-approved.mts\"; // CE-1 is later than W9-G3: undone first\n",
    ],
    [
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(revertFt1r1Foundation(t)) : t; };",
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(t) : t; };",
    ],
    [
      "  const added = importers.filter((f) => !SERVICE_ROLE_BASELINE.includes(f) && !t1cAuditServerApproved(new URL(\"../\", import.meta.url), f)); /* T1-c R2: lib/audit/server.ts only, content-gated */\n",
      "  const added = importers.filter((f) => !SERVICE_ROLE_BASELINE.includes(f));\n",
    ],
  ],
  "scripts/w9g1-ebook-lead-contract.mts": [
    [
      "import { revertW9g3 } from \"./w9g3-approved.mts\";\nimport { revertFt1r1Schemas } from \"./ft1r1-approved.mts\"; // F-T1-r1: T1's two schemas.ts named edits, content-gated, undone first\n",
      "import { revertW9g3 } from \"./w9g3-approved.mts\";\n",
    ],
    [
      "assert(sha256(revertW9g1(p, revertW9g3(p, revertFt1r1Schemas(new URL(\"../\", import.meta.url), p, read(p))))) === hash, p);",
      "assert(sha256(revertW9g1(p, revertW9g3(p, read(p)))) === hash, p);",
    ],
  ],
  // Layered on the released S6-F1-R1 form (main be7cfd29): undoing these two edits leaves exactly the F1 contract,
  // which revertF1S6 (scripts/f1-approved.mts) then takes back to b7ea35f2. Order: F-T1-r1 first, then S6-F1-R1.
  "scripts/s6-content-contract.mts": [
    [
      "import { f1S6Approved } from \"./f1-approved.mts\"; // S6-F1-R1: the four exact Sales Timeline F1 supabase/ paths, content-gated\nimport { ft1r1S6Approved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 11 exact T1 supabase/ paths, content-gated\n",
      "import { f1S6Approved } from \"./f1-approved.mts\"; // S6-F1-R1: the four exact Sales Timeline F1 supabase/ paths, content-gated\n",
    ],
    [
      "!f1S6Approved(root, line, CONTRACT_BASE) && !ft1r1S6Approved(root, line, CONTRACT_BASE) /* F-T1-r1 exact paths */);",
      "!f1S6Approved(root, line, CONTRACT_BASE));",
    ],
  ],
  // The S6-F1-R1 integrity test must see the F1 form of the S6 contract, so it undoes the T1 edits above first.
  "scripts/f1-s6.test.mts": [
    [
      "} from \"./f1-approved.mts\";\nimport { revertFt1r1 } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than S6-F1-R1: undone first\n",
      "} from \"./f1-approved.mts\";\n",
    ],
    [
      "restores s6-content-contract.mts at the pin exactly\", () => {\n  const read = (p: string) => revertFt1r1(p, lf(readFileSync(join(rootPath, p), \"utf8\"))); // F-T1-r1: undo T1 first (fails closed)\n",
      "restores s6-content-contract.mts at the pin exactly\", () => {\n",
    ],
  ],
  "scripts/w9lp-lc.test.mts": [
    [
      "} from \"./w10ux-approved.mts\";\nimport { revertFt1r1Foundation } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone first\n",
      "} from \"./w10ux-approved.mts\";\n",
    ],
    [
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(read(W10UX_FOUNDATION));\n",
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = read(W10UX_FOUNDATION);\n",
    ],
    [
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(read(W10UX_FOUNDATION));\n",
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = read(W10UX_FOUNDATION);\n",
    ],
  ],
};
export const FT1R1_CHANGED = Object.keys(FT1R1_EDITS).sort();

// T1-c R2 (OWNER-CRM-T1-REMEDIATION-20261201): lib/audit/server.ts is the one new service-role importer (the Training
// export/import audit entry point; server-only, fixed log_event_as_service call, actor from the verified session).
// The W9-G3 "exactly one new importer" check exempts it only while it is absent at the pinned baseline AND its content
// is exactly the approved T1-c content; any other path or any change fails closed (it is then reported as before).
export const T1C_AUDIT_SERVER = "lib/audit/server.ts";
export const T1C_AUDIT_SERVER_SHA256 = "874508ba9d6c7807945833d8d55cc957c7be04c8a5534d9b65d0a1eaf3712c93";
export function t1cAuditServerApproved(root: URL, path: string, pin: string = FT1R1_PIN): boolean {
  try {
    if (path !== T1C_AUDIT_SERVER || ft1r1Baseline(root, pin) !== pin || blobAt(root, pin, path) !== null) return false;
    const file = join(fileURLToPath(root), path);
    return existsSync(file) && sha256(lf(readFileSync(file, "utf8"))) === T1C_AUDIT_SERVER_SHA256;
  } catch { return false; }
}

export function revertFt1r1(path: string, text: string): string {
  const crlf = text.includes("\r\n");
  const eol = (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
  let out = text;
  for (const [now, before] of FT1R1_EDITS[path] ?? []) {
    if (out.split(eol(now)).length !== 2) throw new Error(`F-T1-r1: expected edit not found exactly once in ${path}`);
    out = out.replace(eol(now), () => eol(before));
  }
  return out;
}
export const revertFt1r1Foundation = (text: string) => revertFt1r1("scripts/public-design-foundation-contract.mts", text);
