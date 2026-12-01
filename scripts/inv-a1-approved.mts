/**
 * INV-A1 (OWNER-CRM-INVOICE-A1-CLOSEOUT-20261130; PREPARATION, local only, requires a separate GO-GIT-INVOICE): the
 * public-design-foundation contract exempts exactly one protected path, the invoice print page
 * app/admin/invoice-pdf/[id]/page.tsx, and only while its content is exactly the approved Invoice A1 content
 * (OWNER-CRM-INVOICE-QA-20261130). Same pattern as CE-1 / F-T1-r1:
 *   - one exact path, compared as a string: no wildcard, directory, prefix or path normalisation;
 *   - status M only: the file must exist with the declared base blob (the released original) both at the pinned
 *     baseline AND at the contract base being compared against, so any other change to the original is never hidden;
 *   - the pinned baseline must resolve to exactly that full commit (no HEAD, short id or merge-base fallback);
 *   - the current content (LF-normalised) must hash to BOTH the approved SHA-256 and the approved git blob;
 *   - anything missing, malformed or different fails closed: the path is simply not exempted, so the contract's
 *     existing protected-path assertion rejects it exactly as before.
 * The "no new files" assertion is NOT given this exception. CE-1 and F-T1-r1 are untouched: A1 is layered on top of
 * them, and revertInvA1() undoes ONLY the A1 named edits, so it must run before revertFt1r1() / revertW10uxFoundation().
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Pinned to the released main commit carrying Training T1 (PR #271 merge 54a76ef1; Production dpl_HCN8B8gx, verified
// 1 Dec 2026). GO-INVOICE-A1 (OWNER-CRM-INVOICE-A1-20261202) regenerated the named edits on this exact tree.
export const INV_A1_PIN = "54a76ef1bfdff6dfd5949826da3e429cf1e776c5";
export const INV_A1_PATH = "app/admin/invoice-pdf/[id]/page.tsx";
export const INV_A1_BASE_BLOB = "883231c011c98d01e5e7ed6ee41625af50632007"; // the released original (main be7cfd29)
export const INV_A1_APPROVED_BLOB = "1a69cf16cae1e2d018e7fc803f123df5f30ce40c";
export const INV_A1_APPROVED_SHA256 = "7421dce6d30ad4526efbeb822d3cf3f51569d9b633df42aa3850208a2a97ebe9";
const HEX40 = /^[0-9a-f]{40}$/;

const lf = (s: string) => s.replace(/\r\n/g, "\n");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const gitBlob = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");

function git(root: URL, args: string[]): string {
  return execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}
const blobAt = (root: URL, rev: string, path: string): string | null => {
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${rev}:${path}`]) || null; } catch { return null; }
};

/** The pinned baseline must exist and be exactly the pinned full commit; otherwise null (fail closed). */
export function invA1Baseline(root: URL, pin: string = INV_A1_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** The exception rule for given content; invA1Approved() supplies the file on disk. Every failure is false. */
export function invA1ContentApproved(root: URL, path: string, base: string, content: string | null, pin: string = INV_A1_PIN): boolean {
  try {
    if (path !== INV_A1_PATH || content === null) return false;
    if (invA1Baseline(root, pin) !== pin) return false;
    if (blobAt(root, pin, path) !== INV_A1_BASE_BLOB) return false;
    if (blobAt(root, base, path) !== INV_A1_BASE_BLOB) return false;
    const c = lf(content);
    return sha256(c) === INV_A1_APPROVED_SHA256 && gitBlob(c) === INV_A1_APPROVED_BLOB;
  } catch { return false; }
}

/** True only for the one approved path whose current content is exactly the approved A1 content (see header). */
export function invA1Approved(root: URL, path: string, base: string, pin: string = INV_A1_PIN): boolean {
  try {
    if (path !== INV_A1_PATH) return false;
    const file = join(fileURLToPath(root), path);
    return invA1ContentApproved(root, path, base, existsSync(file) ? readFileSync(file, "utf8") : null, pin);
  } catch { return false; }
}

/**
 * INV-A1 named edits, as [now, before], per file. The foundation contract gains one import and one filter after the
 * F-T1-r1 filter; the three scripts that undo F-T1-r1 on the foundation contract now undo INV-A1 first. Undoing these
 * edits gives exactly the files at INV_A1_PIN, from which the F-T1-r1, CE-1 and W9-G3 reverts continue unchanged.
 */
export const INV_A1_EDITS: Record<string, [string, string][]> = {
  "scripts/public-design-foundation-contract.mts": [
    [
      "import { ft1r1AdminApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 28 exact Training T1 admin paths, content-gated\nimport { invA1Approved } from \"./inv-a1-approved.mts\"; // INV-A1: the one invoice print page, content-gated\n",
      "import { ft1r1AdminApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 28 exact Training T1 admin paths, content-gated\n",
    ],
    [
      "  const outsideT1 = changed.filter((path) => !ft1r1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* F-T1-r1 exact paths */\n  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\n  assert.deepEqual(outsideA1, [], outsideA1.join(\", \"));\n",
      "  const outsideT1 = changed.filter((path) => !ft1r1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* F-T1-r1 exact paths */\n  assert.deepEqual(outsideT1, [], outsideT1.join(\", \"));\n",
    ],
  ],
  "scripts/w9g3-ebook-contract.mts": [
    [
      "import { revertFt1r1Foundation, t1cAuditServerApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone before it; T1-c: the one Training audit service-role importer, content-gated\nimport { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\n",
      "import { revertFt1r1Foundation, t1cAuditServerApproved } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone before it; T1-c: the one Training audit service-role importer, content-gated\n",
    ],
    [
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(t))) : t; };",
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(revertFt1r1Foundation(t)) : t; };",
    ],
  ],
  "scripts/w9lp-lc.test.mts": [
    [
      "import { revertFt1r1Foundation } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone first\nimport { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\n",
      "import { revertFt1r1Foundation } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than CE-1: undone first\n",
    ],
    [
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(read(W10UX_FOUNDATION)));\n",
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(read(W10UX_FOUNDATION));\n",
    ],
    [
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(read(W10UX_FOUNDATION)));\n",
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(read(W10UX_FOUNDATION));\n",
    ],
  ],
  "scripts/ft1r1-foundation.test.mts": [
    [
      "import { revertW10uxFoundation, w10uxAdminBoundaryApproved, W10UX_ADMIN, W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\nimport { revertInvA1 } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone first\n",
      "import { revertW10uxFoundation, w10uxAdminBoundaryApproved, W10UX_ADMIN, W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\n",
    ],
    [
      "  for (const p of FT1R1_CHANGED) {\n    const now = revertInvA1(p, read(p)); // INV-A1: undo A1 first (fails closed)\n    assert.equal(revertFt1r1(p, now), atPin(p), `${p} LF`);\n",
      "  for (const p of FT1R1_CHANGED) {\n    const now = read(p);\n    assert.equal(revertFt1r1(p, now), atPin(p), `${p} LF`);\n",
    ],
    [
      "  const f = revertInvA1(W10UX_FOUNDATION, read(W10UX_FOUNDATION)); // INV-A1: undo A1 first (fails closed)\n  assert.equal((f.match(/ft1r1AdminApproved/g) || []).length, 2, \"import + one filter\");\n",
      "  const f = read(W10UX_FOUNDATION);\n  assert.equal((f.match(/ft1r1AdminApproved/g) || []).length, 2, \"import + one filter\");\n",
    ],
  ],
};
export const INV_A1_CHANGED = Object.keys(INV_A1_EDITS).sort();

/** Undoes ONLY the INV-A1 edits of one file (fails closed when an edit is not found exactly once); keeps line endings. */
export function revertInvA1(path: string, text: string): string {
  const crlf = text.includes("\r\n");
  const eol = (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
  let out = text;
  for (const [now, before] of INV_A1_EDITS[path] ?? []) {
    if (out.split(eol(now)).length !== 2) throw new Error(`INV-A1: expected edit not found exactly once in ${path}`);
    out = out.replace(eol(now), () => eol(before));
  }
  return out;
}
export const revertInvA1Foundation = (text: string) => revertInvA1("scripts/public-design-foundation-contract.mts", text);
