/**
 * SF-FT02 (OWNER-CRM-SF-FT02-20261202; W1 B1 LOCAL, requires a separate GO-GIT-W1): the public-design-foundation
 * contract exempts exactly the protected admin paths that an approved SF-FT02 bundle modifies, and only while each
 * file's content is exactly the approved bundle content. One generic layer for the whole Sales & Finance Fast-Track
 * (Website §62): later bundles (B2-INV, W2, W3) only add reviewed ENTRIES rows; the chain of named edits below stays.
 * Same rules as CE-1 / F-T1-r1 / INV-A1:
 *   - exact paths compared as strings: no wildcard, directory, prefix or path normalisation; status M only;
 *   - the pinned baseline must resolve to exactly that full commit (no HEAD, short id or merge-base fallback);
 *   - the file must hold the declared base blob both at the pin AND at the contract base being compared against, so
 *     any other change to the original is never hidden;
 *   - the current content (LF-normalised) must hash to BOTH the approved SHA-256 and the approved git blob;
 *   - anything missing, malformed or different fails closed: the path is simply not exempted, and the contract's
 *     existing protected-path assertion rejects it exactly as before.
 * The "no new files" assertion is NOT given this exception. CE-1, F-T1-r1 and INV-A1 are untouched: SF-FT02 is layered
 * on top of INV-A1, and revertSfft02() undoes ONLY the SF-FT02 named edits, so it must run BEFORE revertInvA1() /
 * revertFt1r1() / revertW10uxFoundation().
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Pinned to released main carrying Invoice A1 (PR #273 merge; Production dpl_BUWU4xQp, verified 1 Dec 2026 UTC).
export const SFFT02_PIN = "45689a06b9c903eafd09bd13c12ba87dd0534663";
export type Sfft02Entry = { bundle: string; path: string; base_blob: string; approved_blob: string; approved_sha256: string };
export const SFFT02_ENTRIES: readonly Sfft02Entry[] = Object.freeze([
  { bundle: "B1", path: "app/admin/(protected)/assessors/actions.ts", base_blob: "d7764dbb73cc6467e88581105be82b12265681ff", approved_blob: "aef4575d67b2e5e19839e2d0caa6c49d631931cf", approved_sha256: "0acf0f7de5a565d4afe274d4976dbc227c4cebf5513763cae207b66cbc2c706a" },
  { bundle: "B1", path: "app/admin/(protected)/automation/actions.ts", base_blob: "693bcf27d8b26c52779bbf822915cd1dab32631a", approved_blob: "a0fc053d84e28ee6e23f9859e2401cacfa135549", approved_sha256: "ea0991a10202f5ac850b75462ca0615085aa5045f21507a26af5d57aa8bf5821" },
  { bundle: "B1", path: "app/admin/(protected)/certificates/download-zip/route.ts", base_blob: "d8a0a64bf8b93e5158983100e26f79844a3b28a2", approved_blob: "c3a0cf96973af4bed0ba9c9104e7c041f119aece", approved_sha256: "2554d47a09b7d6c910e300cd5feb9d0a85636d3281652aad628249896dce7341" },
  { bundle: "B1", path: "app/admin/(protected)/certificates/export/route.ts", base_blob: "179db8f45e55d7609d37eb2a82a3cada57a58065", approved_blob: "385074647477642685985bd2afb6609c434e8bbf", approved_sha256: "97b85820ee5f4f2954c5802e3f02ad33e23961127f160b61eb9ef6e2b8978ee4" },
  { bundle: "B1", path: "app/admin/(protected)/companies/export/route.ts", base_blob: "86ee1da1d34e4de2e5de5318209b3bec06f39dff", approved_blob: "d4e6b2a8c63cf935c07e0a1fceb3a9149b85d64b", approved_sha256: "11779c60d6580632c10b869b1e10159effa1091b99e25b161b843d42eb05b1ca" },
  { bundle: "B1", path: "app/admin/(protected)/feedback/actions.ts", base_blob: "8cae694bf25ebde225ec3a99cd66a7b32d7061b6", approved_blob: "16e48efb5b13e33912ab064ff7799cf8828d184d", approved_sha256: "cb606b910a54f9e3c7548ae3e56d3affd11508285ddde698ac5d14c8b742e6fa" },
  { bundle: "B1", path: "app/admin/(protected)/reports/export/route.ts", base_blob: "ef6e17686c747a8d1b34ac40a8e944363ab5eb72", approved_blob: "8b0717ca0b5ff9538afb231814f036a3c6b79e06", approved_sha256: "2dc1df8204fd58d091b1777f93d917968d9f3567bf0b750522387012787b68a0" },
  { bundle: "B1", path: "app/admin/(protected)/sales/leads/export/route.ts", base_blob: "b32f1d5f88c810d6d1e1632ec7df283145e80860", approved_blob: "a81af7f2c667884cb3eab4a35ceeec213e019edf", approved_sha256: "db226e26a5a55edf0fd1f650ba2b88b5032bc9c34132996de9f80cf0e5bd8dd6" },
  { bundle: "B1", path: "app/admin/(protected)/sales/reports/export/route.ts", base_blob: "5040b58d56000dca8ba4333ab18c0b10c62ccc00", approved_blob: "bb1d32f978fcb7628bf62a57bdcce15652153e34", approved_sha256: "0dd704067634d15c186dcdaf9bdbb1063fe2a498ce460623fbd6dd01a13fcb0a" },
  { bundle: "B2-INV", path: "app/admin/(protected)/invoices/toyyibpayActions.ts", base_blob: "c3447ecd8930fdbf3447db66b7fababb80b8540b", approved_blob: "8fc3e3566608f79407236a448dec208318adbfe7", approved_sha256: "e5ed65a1455ed1cf3a9fafd741cc9760ff701452e9027a5ba602470f156d42e1" },
  { bundle: "B2-INV", path: "app/admin/(protected)/invoices/actions.ts", base_blob: "65a6eca3c352be9fd37e656faba26f95bdbc0edb", approved_blob: "958c01a10dea32e6f8eac52cc2ddd529778734ad", approved_sha256: "875442e8b188c58bed7b86274aef7f662d54a6c26ca006069fdd2eda793962f8" },
  { bundle: "B2-INV", path: "app/admin/(protected)/invoices/[id]/page.tsx", base_blob: "6118d496fe3b3c11db86497f72803f6b43fae2ad", approved_blob: "fc4f040c7cd898aad8878d428e9336af404c8f2e", approved_sha256: "4212477d5237086baa7b1bfcccbcbcf36a9a6491cb5f7609d2eb6016d93b91c2" },
  { bundle: "B2-INV", path: "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx", base_blob: "2def82f609438a2475de2f4275c1f2d492b4621e", approved_blob: "788f4459035c278a403555a5ceb9420a337b9ea9", approved_sha256: "cdc3a7149a888fd2750248915e5ee7982a40e439469643edbcac82256606583c" },
  { bundle: "B2-INV", path: "app/api/payments/toyyibpay/callback/route.ts", base_blob: "bac54689e66e65936539e90523a63056d179d8c5", approved_blob: "6ce153448b8e25832c6d4aa290e63f1c53d9ec8a", approved_sha256: "cac145fc38f2cf8ceb766579b92870570531a2ab3c782623bafbeb7628b6b6da" },
]);
const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const PREFIX = "app/admin/(protected)/";
// D1 (Website §65): the ONE exact app/api path an entry may name; no other app/api path, no prefix.
const EXACT_API_PATH = "app/api/payments/toyyibpay/callback/route.ts";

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
export function sfft02Baseline(root: URL, pin: string = SFFT02_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** An entry table must be well formed (exact admin paths, unique, hex values, base differs from approved); else null. */
export function validateSfft02Entries(list: readonly Sfft02Entry[]): Map<string, Sfft02Entry> | null {
  const out = new Map<string, Sfft02Entry>();
  for (const e of list) {
    const ok = typeof e.path === "string" && (e.path.startsWith(PREFIX) || e.path === EXACT_API_PATH) && !/[*?\\]|\.\.|\/\/|\/$|^\.\//.test(e.path)
      && /^(B1|B2-INV|B3|B4|B5|B6|B7)$/.test(e.bundle) && HEX40.test(e.base_blob) && HEX40.test(e.approved_blob)
      && HEX64.test(e.approved_sha256) && e.base_blob !== e.approved_blob && !out.has(e.path);
    if (!ok) return null;
    out.set(e.path, e);
  }
  return out;
}
/**
 * D1 (Website §65): s6-content-contract protected areas (app/api, lib/payments, supabase, ...). Same rule shape as
 * ft1r1S6Approved: a git-status line " M <path>" needs the declared base blob at the pin AND at the contract base; a line
 * "?? <path>" is a new file that must be absent at both; in every case the content must hash (LF) to the approved
 * SHA-256 and blob. Exact paths only; anything else fails closed (the line stays rejected).
 */
export type Sfft02S6Entry = { bundle: string; path: string; status: "A" | "M"; base_blob: string | null; approved_blob: string; approved_sha256: string };
export const SFFT02_S6_ENTRIES: readonly Sfft02S6Entry[] = Object.freeze([
  { bundle: "B2-INV", path: "app/api/payments/toyyibpay/callback/route.ts", status: "M", base_blob: "bac54689e66e65936539e90523a63056d179d8c5", approved_blob: "6ce153448b8e25832c6d4aa290e63f1c53d9ec8a", approved_sha256: "cac145fc38f2cf8ceb766579b92870570531a2ab3c782623bafbeb7628b6b6da" },
  { bundle: "B2-INV", path: "lib/payments/toyyibpay-transaction-select.ts", status: "A", base_blob: null, approved_blob: "c80232da3724f27351dcd24b30522922608c6dea", approved_sha256: "95a0f8c24e262fe6ee9efdcef9ae4f97a364b8f4a82a6bbc2deb31660ad899ab" },
  { bundle: "B2-INV", path: "supabase/migrations/20261202110000_invoice_payment_reconciliation.sql", status: "A", base_blob: null, approved_blob: "22b843a83010afe6a35fe7e2d177603de023eb38", approved_sha256: "bbc18347fd6888acb654ecf9e9d2bac36eb23991a2041d2558708e24fb463646" },
  { bundle: "B2-INV", path: "supabase/tests/crm_rbac/66_sfft02_b2inv.sql", status: "A", base_blob: null, approved_blob: "647a4c5ff37bdf7474ba79627b7454fe3e29761d", approved_sha256: "af820b3a7053b072fded7163beb40dc7251991b9ec13a19b6e4eae27a202c063" },
  { bundle: "B2-INV", path: "supabase/tests/crm_rbac/30_checks.sql", status: "M", base_blob: "46b065486f7ae3a020dcf629286312df35525556", approved_blob: "92a7bdcde6da298b5e80ca2382a1d4d8fecd0920", approved_sha256: "d041833d4f6ce15898f5d9492217bfcd6babafebd2507c5bbe870d3a5e133591" },
  { bundle: "B2-INV", path: "lib/payments/toyyibpay-closure.ts", status: "A", base_blob: null, approved_blob: "eea5848024a914523486fd9b4d204954780fa5ef", approved_sha256: "28d9ca16a49f4c75f16b460092088be7496efbfcee19bd28df2e8752589c965f" },
  { bundle: "B2-INV", path: "supabase/migrations/20261202120000_invoice_payment_closure_amend.sql", status: "A", base_blob: null, approved_blob: "ee4174d6c4ac239c0915b38ee347d699c0cb3ccf", approved_sha256: "1fbde606ce8560d1e98a47278f43ddf68ca839e05cb3c89988f1db759e97c9c3" },
  { bundle: "B2-INV", path: "supabase/tests/crm_rbac/67_sfft02_b2inv_amend.sql", status: "A", base_blob: null, approved_blob: "cd4f48115a4e8cd343810695d576c00637bef6ca", approved_sha256: "2cb9d5bc65ae1c809aae0ebaf6bf594268a511e5f921094d8a66b91776dc7958" },
]);
const S6_AREA = /^(app\/api\/payments\/toyyibpay\/callback\/route\.ts|lib\/payments\/[A-Za-z0-9_.-]+\.ts|supabase\/(migrations|tests\/crm_rbac)\/[A-Za-z0-9_.-]+)$/;

/** An s6 entry table must be well formed (exact paths in the allowed areas, unique, consistent status/base); else null. */
export function validateSfft02S6Entries(list: readonly Sfft02S6Entry[]): Map<string, Sfft02S6Entry> | null {
  const out = new Map<string, Sfft02S6Entry>();
  for (const e of list) {
    const ok = typeof e.path === "string" && S6_AREA.test(e.path) && /^(B1|B2-INV|B3|B4|B5|B6|B7)$/.test(e.bundle)
      && (e.status === "A" ? e.base_blob === null : e.status === "M" && HEX40.test(e.base_blob ?? "") && e.base_blob !== e.approved_blob)
      && HEX40.test(e.approved_blob) && HEX64.test(e.approved_sha256) && !out.has(e.path);
    if (!ok) return null;
    out.set(e.path, e);
  }
  return out;
}

/** The s6 exception rule for given content; sfft02S6Approved() supplies the file on disk. Every failure is false. */
export function sfft02S6ContentApproved(root: URL, line: string, base: string, content: string | null, pin: string = SFFT02_PIN): boolean {
  try {
    if (content === null) return false;
    const m = /^( M|\?\?) (.+)$/.exec(line);
    if (!m) return false;
    const e = validateSfft02S6Entries(SFFT02_S6_ENTRIES)?.get(m[2]);
    if (!e || e.path !== m[2]) return false;
    if ((e.status === "A" ? "??" : " M") !== m[1]) return false;
    if (sfft02Baseline(root, pin) === null) return false;
    if (blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob) return false;
    const text = lf(content);
    return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;
  } catch { return false; }
}

/** True only for an approved s6 status line whose file is exactly the approved bundle content. Every failure is false. */
export function sfft02S6Approved(root: URL, line: string, base: string, pin: string = SFFT02_PIN): boolean {
  try {
    const path = line.slice(3);
    const file = join(fileURLToPath(root), path);
    return sfft02S6ContentApproved(root, line, base, path && existsSync(file) ? readFileSync(file, "utf8") : null, pin);
  } catch { return false; }
}

/** The approved table, validated (fail closed). */
export const sfft02Entries = (): Map<string, Sfft02Entry> | null => validateSfft02Entries(SFFT02_ENTRIES);

/** The exception rule for given content; sfft02AdminApproved() supplies the file on disk. Every failure is false. */
export function sfft02ContentApproved(root: URL, path: string, base: string, content: string | null, pin: string = SFFT02_PIN): boolean {
  try {
    if (content === null) return false;
    const e = sfft02Entries()?.get(path);
    if (!e || e.path !== path) return false;
    if (sfft02Baseline(root, pin) !== pin) return false;
    if (blobAt(root, pin, path) !== e.base_blob) return false;
    if (blobAt(root, base, path) !== e.base_blob) return false;
    const c = lf(content);
    return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;
  } catch { return false; }
}

/** True only for an approved path whose current content is exactly the approved bundle content (see header). */
export function sfft02AdminApproved(root: URL, path: string, base: string, pin: string = SFFT02_PIN): boolean {
  try {
    // The exact-path entry lookup is done once, in sfft02ContentApproved; this wrapper only supplies the file.
    const file = join(fileURLToPath(root), path);
    return sfft02ContentApproved(root, path, base, existsSync(file) ? readFileSync(file, "utf8") : null, pin);
  } catch { return false; }
}

/**
 * SF-FT02 named edits, as [now, before], per file. Undoing them gives exactly the files at SFFT02_PIN, from which the
 * INV-A1, F-T1-r1, CE-1 and W9-G3 reverts continue unchanged. Includes the two tightened audit assertions (Website
 * §62 (1)(2)), the ft1r1 r10 counters (§62 (a)), the foundation layer filter and the anchors of the INV-A1 mutations.
 * The manifest data file scripts/ft1r1-manifest.json (r10) is pinned by its SHA-256 in ft1r1-approved.mts instead.
 */
export const SFFT02_EDITS: Record<string, [string, string][]> = {
  "scripts/certificate-render-assets-contract.mjs": [
    [
      "guard < route.indexOf(\"recordCrmAudit(\") /* SF-FT02 W1 B1: audit via lib/audit/crm */",
      "guard < route.indexOf('rpc(\"log_event\"')",
    ],
  ],
  "scripts/ft1r1-approved.mts": [
    [
      "// r9 (T1-d, OWNER-CRM-G6F7-LOCAL-20261201): +2 supabase/ paths only (T1-d migration, 64_t1d test); every r8 entry unchanged.\n// r10 (SF-FT02 W1 B1, OWNER-CRM-SF-FT02-20261202): +2 supabase/ paths only (O-1 migration, 65_sfft02_b1 test), provenance\n// \"SF-FT02 W1 B1\" (this manifest is the inventory container, not T1 ownership); every r9 entry unchanged.\n",
      "// r9 (T1-d, OWNER-CRM-G6F7-LOCAL-20261201): +2 supabase/ paths only (T1-d migration, 64_t1d test); every r8 entry unchanged.\n",
    ],
    [
      "export const FT1R1_MANIFEST_SHA256 = \"8bc45fee5c48cd5e1fe4c15049540d336f2b6cf8bf720513e4e01434120510d0\"; // r10; r9 was 08ad503b, r8 abe4cd41, r7 d0acd8d0, r6 088745a0\n",
      "export const FT1R1_MANIFEST_SHA256 = \"08ad503b4bb9daa19627aa279faf98897c104176c5bbfca9852b73d8b766a001\"; // r9; r8 was abe4cd41, r7 d0acd8d0, r6 088745a0\n",
    ],
    [
      "export const FT1R1_TOTAL = 55; // r10 (r9: 53, r8: 51, r7: 43)\n",
      "export const FT1R1_TOTAL = 53; // r8: 51, r7: 43\n",
    ],
    [
      "m.by_contract?.s6 !== 19) return null;",
      "m.by_contract?.s6 !== 17) return null;",
    ],
    [
      "if (out.size !== 20 || [...out.values()].filter((e) => e.path.startsWith(\"supabase/\")).length !== 19 || !out.has(FT1R1_SCHEMAS)) return null;",
      "if (out.size !== 18 || [...out.values()].filter((e) => e.path.startsWith(\"supabase/\")).length !== 17 || !out.has(FT1R1_SCHEMAS)) return null;",
    ],
  ],
  "scripts/ft1r1-foundation.test.mts": [
    [
      "test(\"F-T1-r1 addendum: manifest pinned, 1 schemas.ts + 19 supabase/ paths (r10), bound to the baseline, no wildcard\", () => {\n",
      "test(\"F-T1-r1 addendum: manifest pinned, 1 schemas.ts + 17 supabase/ paths (r9), bound to the baseline, no wildcard\", () => {\n",
    ],
    [
      "  assert.equal(a!.size, 20);\n",
      "  assert.equal(a!.size, 18);\n",
    ],
    [
      "  assert.equal(supa.length, 19);\n",
      "  assert.equal(supa.length, 17);\n",
    ],
    [
      "import { revertInvA1 } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone first\nimport { revertSfft02 } from \"./sfft02-approved.mts\"; // SF-FT02 is later than INV-A1: undone before it\n",
      "import { revertInvA1 } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone first\n",
    ],
    [
      "    const now = revertInvA1(p, revertSfft02(p, read(p))); // INV-A1: undo A1 first (fails closed)\n    assert.equal(revertFt1r1(p, now), atPin(p), `${p} LF`);\n",
      "    const now = revertInvA1(p, read(p)); // INV-A1: undo A1 first (fails closed)\n    assert.equal(revertFt1r1(p, now), atPin(p), `${p} LF`);\n",
    ],
    [
      "  const f = revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION))); // INV-A1: undo A1 first (fails closed)\n  assert.equal((f.match(/ft1r1AdminApproved/g) || []).length, 2, \"import + one filter\");\n",
      "  const f = revertInvA1(W10UX_FOUNDATION, read(W10UX_FOUNDATION)); // INV-A1: undo A1 first (fails closed)\n  assert.equal((f.match(/ft1r1AdminApproved/g) || []).length, 2, \"import + one filter\");\n",
    ],
  ],
  "scripts/inv-a1-foundation.test.mts": [
    [
      "import { revertW10uxFoundation, W10UX_ADMIN, W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\nimport { revertSfft02, revertSfft02Foundation } from \"./sfft02-approved.mts\"; // SF-FT02 is later than INV-A1: undone first\n",
      "import { revertW10uxFoundation, W10UX_ADMIN, W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\n",
    ],
    [
      "  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)\n  assert.equal((f.match(/invA1Approved/g) || []).length, 2, \"import + one filter\");\n",
      "  const f = read(W10UX_FOUNDATION);\n  assert.equal((f.match(/invA1Approved/g) || []).length, 2, \"import + one filter\");\n",
    ],
    [
      "    const now = revertSfft02(p, read(p)); // SF-FT02: undo the later layer first (fails closed)\n    assert.equal(revertInvA1(p, now), at(INV_A1_PIN, p), `${p} LF`);\n",
      "    const now = read(p);\n    assert.equal(revertInvA1(p, now), at(INV_A1_PIN, p), `${p} LF`);\n",
    ],
    [
      "  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)\n  assert.throws(() => revertInvA1Foundation(f.replace(\"/* INV-A1 exact path */\"",
      "  const f = read(W10UX_FOUNDATION);\n  assert.throws(() => revertInvA1Foundation(f.replace(\"/* INV-A1 exact path */\"",
    ],
    [
      "  const f = revertSfft02Foundation(read(W10UX_FOUNDATION)); // SF-FT02: undo the later layer first (fails closed)\n  const t1 = revertInvA1Foundation(f);\n",
      "  const f = read(W10UX_FOUNDATION);\n  const t1 = revertInvA1Foundation(f);\n",
    ],
  ],
  "scripts/inv-a1-mutations.mjs": [
    [
      "  [\"foundation assertion skips the A1 filter\", F, \"  const outsideSf = outsideA1.filter(\", \"  const outsideSf = outsideT1.filter(\"], // SF-FT02 W1 B1: anchor moved (the assertion now reads the SF-FT02 filter)\n",
      "  [\"foundation assertion skips the A1 filter\", F, \"  assert.deepEqual(outsideA1, [], outsideA1.join(\\\", \\\"));\\n\", \"  assert.deepEqual(outsideT1.filter((p) => !p.includes(\\\"x\\\")), outsideT1.filter((p) => !p.includes(\\\"x\\\")));\\n\"],\n",
    ],
    [
      "  [\"foundation filter dropped (import kept)\", F, \"  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\\\"../\\\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\\n  const outsideSf = outsideA1.filter(\", \"  const outsideSf = outsideT1.filter(\"], // SF-FT02 W1 B1: anchor moved\n",
      "  [\"foundation filter dropped (import kept)\", F, \"  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\\\"../\\\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\\n  assert.deepEqual(outsideA1, [], outsideA1.join(\\\", \\\"));\\n\", \"  assert.deepEqual(outsideT1, [], outsideT1.join(\\\", \\\"));\\n\"],\n",
    ],
    [
      "  const at63 = \"    const now = revertInvA1(p, revertSfft02(p, read(p)));\" + A1 + /* SF-FT02 W1 B1 anchor */",
      "  const at63 = \"    const now = revertInvA1(p, read(p));\" + A1 +",
    ],
    [
      "  const at131 = \"  const f = revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));\" + A1 + /* SF-FT02 W1 B1 anchor */",
      "  const at131 = \"  const f = revertInvA1(W10UX_FOUNDATION, read(W10UX_FOUNDATION));\" + A1 +",
    ],
    [
      "at63.replace(\"revertInvA1(p, revertSfft02(p, read(p)));\" + A1, \"read(p);\")), at71, at71.replace(\"const now = read(p);\", \"const now = revertInvA1(p, revertSfft02(p, read(p)));\" + A1));",
      "at63.replace(\"revertInvA1(p, read(p));\" + A1, \"read(p);\")), at71, at71.replace(\"const now = read(p);\", \"const now = revertInvA1(p, read(p));\" + A1));",
    ],
    [
      "at131.replace(\"revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));\" + A1, \"read(W10UX_FOUNDATION);\")), at75, at75.replace(\"const f = read(W10UX_FOUNDATION);\", \"const f = revertInvA1(W10UX_FOUNDATION, revertSfft02(W10UX_FOUNDATION, read(W10UX_FOUNDATION)));\" + A1));",
      "at131.replace(\"revertInvA1(W10UX_FOUNDATION, read(W10UX_FOUNDATION));\" + A1, \"read(W10UX_FOUNDATION);\")), at75, at75.replace(\"const f = read(W10UX_FOUNDATION);\", \"const f = revertInvA1(W10UX_FOUNDATION, read(W10UX_FOUNDATION));\" + A1));",
    ],
  ],
  "scripts/public-design-foundation-contract.mts": [
    [
      "import { invA1Approved } from \"./inv-a1-approved.mts\"; // INV-A1: the one invoice print page, content-gated\nimport { sfft02AdminApproved } from \"./sfft02-approved.mts\"; // SF-FT02: exact per-bundle admin paths (W1 B1), content-gated\n",
      "import { invA1Approved } from \"./inv-a1-approved.mts\"; // INV-A1: the one invoice print page, content-gated\n",
    ],
    [
      "  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\n  const outsideSf = outsideA1.filter((path) => !sfft02AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 exact paths */\n  assert.deepEqual(outsideSf, [], outsideSf.join(\", \"));\n",
      "  const outsideA1 = outsideT1.filter((path) => !invA1Approved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* INV-A1 exact path */\n  assert.deepEqual(outsideA1, [], outsideA1.join(\", \"));\n",
    ],
  ],
  "scripts/sales-csv-export-safety-contract.mts": [
    [
      "// SF-FT02 W1 B1 (SF-16): the session rpc(\"log_event\") call never wrote (authenticated has no EXECUTE on log_event). The\n// export is audited through the server-only CRM entry point (lib/audit/crm -> lib/audit/server), before the CSV is sent,\n// and fails closed.\nassert.match(route, /recordCrmAudit\\(\\{ action: \"export\", entityType: \"sales_leads\"/, \"the export is still audit-logged\");\nassert.ok(route.includes(\"if (!audit.ok) return new NextResponse(AUDIT_UNAVAILABLE_EXPORT, { status: 503 });\"), \"no audit record, no export\");\nassert.ok(route.indexOf(\"recordCrmAudit(\") < route.indexOf('new NextResponse(\"﻿\" + csv'), \"audited before the CSV is sent\");\nassert.ok(!route.includes('rpc(\"log_event\"'), \"no session log_event call\");\n",
      "assert.match(route, /p_action: \"export\"/, \"the export is still audit-logged\");\n",
    ],
  ],
  "scripts/w9g3-ebook-contract.mts": [
    [
      "import { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\nimport { revertSfft02Foundation } from \"./sfft02-approved.mts\"; // SF-FT02 is later than INV-A1: undone before it\n",
      "import { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\n",
    ],
    [
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(t)))) : t; };",
      "return p === W10UX_FOUNDATION ? revertW10uxFoundation(revertFt1r1Foundation(revertInvA1Foundation(t))) : t; };",
    ],
  ],
  "scripts/w9lp-lc.test.mts": [
    [
      "import { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\nimport { revertSfft02Foundation } from \"./sfft02-approved.mts\"; // SF-FT02 is later than INV-A1: undone before it\n",
      "import { revertInvA1Foundation } from \"./inv-a1-approved.mts\"; // INV-A1 is later than F-T1-r1: undone before it\n",
    ],
    [
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(read(W10UX_FOUNDATION))));\n",
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(read(W10UX_FOUNDATION)));\n",
    ],
    [
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(read(W10UX_FOUNDATION))));\n",
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(read(W10UX_FOUNDATION)));\n",
    ],
  ],
  "scripts/public-first-launch-contract.mts": [
    [
      "import { revertToyyibpayInactiveBill, revertToyyibpayInactiveBillInBase } from \"./toyyibpay-inactivebill-approved.mts\";\nimport { revertSfft02B2inv, revertSfft02B2invInBase } from \"./sfft02-b2inv-approved.mts\"; // SF-FT02 W1 B2-INV: NE-B2-1 / NE-B2-2, content-gated\n",
      "import { revertToyyibpayInactiveBill, revertToyyibpayInactiveBillInBase } from \"./toyyibpay-inactivebill-approved.mts\";\n",
    ],
    [
      "    else assert.equal(revertSfft02B2inv(path, current), revertSfft02B2invInBase(path, base), `${path} must equal the release base`); /* SF-FT02 W1 B2-INV: NE-B2-1 / NE-B2-2 undone on both sides; identity elsewhere */\n",
      "    else assert.equal(current, base, `${path} must equal the release base`);\n",
    ],
  ],
  "scripts/public-registration-kill-switch.test.mts": [
    [
      "import { CONTRACT_BASE } from \"./contract-base.mts\";\nimport { revertSfft02B2inv, revertSfft02B2invInBase } from \"./sfft02-b2inv-approved.mts\"; // SF-FT02 W1 B2-INV: NE-B2-1 / NE-B2-2, content-gated\n",
      "import { CONTRACT_BASE } from \"./contract-base.mts\";\n",
    ],
    [
      "    else assert.equal(revertSfft02B2inv(file, current), revertSfft02B2invInBase(file, atBase(file)), file); /* SF-FT02 W1 B2-INV: NE-B2-1 undone on both sides; identity elsewhere */\n",
      "    else assert.equal(current, atBase(file), file);\n",
    ],
  ],
  "scripts/s6-content-contract.mts": [
    [
      "import { ft1r1S6Approved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 11 exact T1 supabase/ paths, content-gated\nimport { sfft02S6Approved } from \"./sfft02-approved.mts\"; // SF-FT02: exact per-bundle protected-area paths (W1 B2-INV), content-gated\n",
      "import { ft1r1S6Approved } from \"./ft1r1-approved.mts\"; // F-T1-r1: the 11 exact T1 supabase/ paths, content-gated\n",
    ],
    [
      "!ft1r1S6Approved(root, line, CONTRACT_BASE) /* F-T1-r1 exact paths */ && !sfft02S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 exact paths */",
      "!ft1r1S6Approved(root, line, CONTRACT_BASE) /* F-T1-r1 exact paths */",
    ],
  ],
  "lib/validation/schemas.ts": [
    [
      "    idempotency_key: z.string().uuid(\"This payment form has expired. Reload the page and try again.\"),\n    // SF-FT02 W1 B2-INV amendment: explicit acknowledgement, required by the action only when ToyyibPay lists an\n    // unfinished transaction on the invoice's payment link.\n    link_opened_ack: z.enum([\"yes\"]).optional(),\n",
      "    idempotency_key: z.string().uuid(\"This payment form has expired. Reload the page and try again.\"),\n",
    ],
    [
      "export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;\n\n/** SF-FT02 W1 B2-INV amendment (D-SBX1-5): Super Admin attested close of a ToyyibPay link. The database re-checks both lengths. */\nexport const attestCloseSchema = z.object({\n  reason: z.string().trim().min(10, \"Give the reason in at least 10 characters\").max(500),\n  evidence_ref: z.string().trim().min(3, \"An evidence reference is required\").max(200),\n});\nexport type AttestCloseInput = z.infer<typeof attestCloseSchema>;\n",
      "export type RecordManualPaymentInput = z.infer<typeof recordManualPaymentSchema>;\n",
    ],
  ],
  "scripts/w9g1-ebook-lead-contract.mts": [
    [
      "import { revertFt1r1Schemas } from \"./ft1r1-approved.mts\"; // F-T1-r1: T1's two schemas.ts named edits, content-gated, undone first\nimport { revertSfft02 } from \"./sfft02-approved.mts\"; // SF-FT02 is later than F-T1-r1: its schemas.ts named edits are undone before it\n",
      "import { revertFt1r1Schemas } from \"./ft1r1-approved.mts\"; // F-T1-r1: T1's two schemas.ts named edits, content-gated, undone first\n",
    ],
    [
      "  for (const [p, hash] of Object.entries(BEFORE)) assert(sha256(revertW9g1(p, revertW9g3(p, revertFt1r1Schemas(new URL(\"../\", import.meta.url), p, revertSfft02(p, read(p)))))) === hash, p);\n",
      "  for (const [p, hash] of Object.entries(BEFORE)) assert(sha256(revertW9g1(p, revertW9g3(p, revertFt1r1Schemas(new URL(\"../\", import.meta.url), p, read(p))))) === hash, p);\n",
    ],
  ],
  "scripts/f1-s6.test.mts": [
    [
      "import { revertFt1r1 } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than S6-F1-R1: undone first\nimport { revertSfft02, SFFT02_S6_ENTRIES } from \"./sfft02-approved.mts\"; // SF-FT02 is later than F-T1-r1: undone before it\n",
      "import { revertFt1r1 } from \"./ft1r1-approved.mts\"; // F-T1-r1 is later than S6-F1-R1: undone first\n",
    ],
    [
      "  const read = (p: string) => revertFt1r1(p, revertSfft02(p, lf(readFileSync(join(rootPath, p), \"utf8\")))); // F-T1-r1: undo T1 first (fails closed); SF-FT02 before it\n",
      "  const read = (p: string) => revertFt1r1(p, lf(readFileSync(join(rootPath, p), \"utf8\"))); // F-T1-r1: undo T1 first (fails closed)\n",
    ],
    [
      "// SF-FT02 W1 B2-INV modifies 30_checks.sql, which also changed between F1_PIN and the SF-FT02 base (45689a06). The\n// SF-FT02 s6 exception therefore (correctly, fail closed) never exempts it while the contract base is F1_PIN, as these\n// probes pin it. Exactly that line is filtered from every S6 result here; the last test proves it is the only one.\nconst SFFT02_AT_F1 = [\" M supabase/tests/crm_rbac/30_checks.sql\"];\n/** The S6 protected-areas result line from the real contract, with the list of rejected lines it reports. */\n",
      "/** The S6 protected-areas result line from the real contract, with the list of rejected lines it reports. */\n",
    ],
    [
      "  const list = line.includes(\" -> \") ? line.split(\" -> \")[1] : \"\";\n  const rejected = list.split(\", \").filter(Boolean).filter((l) => !SFFT02_AT_F1.includes(l));\n  return { pass: line !== \"\" && rejected.length === 0, rejected };\n",
      "  const list = line.includes(\" -> \") ? line.split(\" -> \")[1] : \"\";\n  return { pass: false, rejected: list.split(\", \").filter(Boolean) };\n",
    ],
    [
      "});\n\ntest(\"SF-FT02 W1 B2-INV at F1_PIN: the only filtered line is an SF-FT02 M entry whose F1_PIN blob is not its declared base\", () => {\n  const atF1 = SFFT02_S6_ENTRIES.filter((e) => e.status === \"M\" && git([\"rev-parse\", `${F1_PIN}:${e.path}`]) !== e.base_blob)\n    .map((e) => ` M ${e.path}`);\n  assert.deepEqual(atF1, SFFT02_AT_F1);\n  for (const e of SFFT02_S6_ENTRIES.filter((x) => !SFFT02_AT_F1.includes(` M ${x.path}`) && x.status === \"M\"))\n    assert.equal(git([\"rev-parse\", `${F1_PIN}:${e.path}`]), e.base_blob, `${e.path} is exempt at F1_PIN too`);\n});\n",
      "});\n",
    ],
  ],
};
export const SFFT02_CHANGED = Object.keys(SFFT02_EDITS).sort();
export const SFFT02_ADDED = ["lib/audit/crm.ts", "scripts/sfft02-approved.mts", "scripts/sfft02-approved.test.mts", "scripts/sfft02-b1-audit.test.mts", "scripts/sfft02-mutations.mjs",
  "supabase/migrations/20261202100000_sales_mark_lead_test_audit.sql", "supabase/tests/crm_rbac/65_sfft02_b1.sql",
  "docs/security/crm-rbac/20261202100000_sales_mark_lead_test_audit.rollback.sql",
  "lib/payments/toyyibpay-transaction-select.ts", "scripts/sfft02-b2inv-approved.mts", "scripts/sfft02-b2inv.test.mts",
  "supabase/migrations/20261202110000_invoice_payment_reconciliation.sql", "supabase/tests/crm_rbac/66_sfft02_b2inv.sql",
  "docs/security/crm-rbac/20261202110000_invoice_payment_reconciliation.rollback.sql",
  "lib/payments/toyyibpay-closure.ts", "scripts/sfft02-b2inv-amend.test.mts",
  "supabase/migrations/20261202120000_invoice_payment_closure_amend.sql", "supabase/tests/crm_rbac/67_sfft02_b2inv_amend.sql",
  "docs/security/crm-rbac/20261202120000_invoice_payment_closure_amend.rollback.sql"];

/** Undoes ONLY the SF-FT02 edits of one file (fails closed when an edit is not found exactly once); keeps line endings. */
export function revertSfft02(path: string, text: string): string {
  const crlf = text.includes("\r\n");
  const eol = (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
  let out = text;
  for (const [now, before] of SFFT02_EDITS[path] ?? []) {
    if (out.split(eol(now)).length !== 2) throw new Error(`SF-FT02: expected edit not found exactly once in ${path}`);
    out = out.replace(eol(now), () => eol(before));
  }
  return out;
}
export const revertSfft02Foundation = (text: string) => revertSfft02("scripts/public-design-foundation-contract.mts", text);
