/**
 * SF-FT02 W3 (OWNER-CRM-W3-LOCAL-20261203, Website §115/§116): the content-gated exception layer for the W3 bundle
 * (B3 invoice QR and payment safety, B4 Malaysia time, N-5 / INV-DET read errors), layered ON TOP of the W2 layer
 * (scripts/sfft02-w2-approved.mts), whose entries and named edits are not changed. W3 pins the W2 release itself
 * (main 1b0460f1, Production dpl_AinpwAn1), so each base blob below is the file AS RELEASED there -- for the invoice
 * print page that is the approved Invoice A1 blob, for the invoice actions panel the approved W2 blob. Same rules as the
 * earlier layers:
 *   - exact paths compared as strings: no wildcard, directory, prefix or path normalisation;
 *   - the pinned baseline must resolve to exactly that full commit (no HEAD, short id or merge-base fallback);
 *   - a modified file must hold the declared base blob both at the pin AND at the contract base, so any other change
 *     to the original is never hidden (W3 adds no protected file);
 *   - the current content (LF-normalised) must hash to BOTH the approved SHA-256 and the approved git blob;
 *   - anything missing, malformed or different fails closed: the path is simply not exempted.
 * The foundation contract's "no new protected files" assertion is NOT given this exception.
 * The Invoice A1 pin (scripts/inv-a1-approved.mts) is NOT moved here: a new A1 pin is a CANDIDATE only (N116-5 /
 * N115-7) and lands with the page change in the same commit, after the Owner approves the new render set.
 * Named edits: revertSfft02W3() undoes ONLY the W3 edits of one file and must run BEFORE revertSfft02W2() (then
 * SF-FT02, INV-A1, F-T1-r1, CE-1 ...): W3 -> W2 -> SF-FT02 -> INV-A1. Undoing every W3 edit gives the file at
 * SFFT02_W3_PIN. The entry and edit data below are generated from the final W3 content; they are reviewed data, not logic.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The W2 release: PR #275 merge on main, Production dpl_AinpwAn1nzwXqBA2R2NTkC4tTXVr (3 Dec 2026 UTC), ledger 194.
export const SFFT02_W3_PIN = "1b0460f17d9bee6ea9624080ffc7be9b6c87b141";

export type Sfft02W3AdminEntry = { path: string; base_blob: string; approved_blob: string; approved_sha256: string };
export const SFFT02_W3_ADMIN_ENTRIES: readonly Sfft02W3AdminEntry[] = Object.freeze([
  { path: "app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx", base_blob: "338f123862d67337f192288c9a245bf1c18895b7", approved_blob: "a1b1eb6fe404b43ba31d683ce2b3e4aa07b2cf6e", approved_sha256: "c03c97b75b0368265ee18de6bb59f9e27d6036f76ad3f3c63b521a39dddcdd7b" },
  { path: "app/admin/(protected)/invoices/[id]/page.tsx", base_blob: "fc4f040c7cd898aad8878d428e9336af404c8f2e", approved_blob: "77141c7aece9077886b8bb51ab425e8ff21a1233", approved_sha256: "3202b4b4d80853d2fdc30307b1508431b11bd7197a72d7c9c19c441d67930208" },
  { path: "app/admin/(protected)/sales/leads/export/route.ts", base_blob: "a81af7f2c667884cb3eab4a35ceeec213e019edf", approved_blob: "5136105e003c24b41fdda9e4ed8e731b99a2ea06", approved_sha256: "b02f8417b58084485065732f0dafe1bf359f22079be090e5f03caedcb2dcacdb" },
  { path: "app/admin/(protected)/sales/reports/export/route.ts", base_blob: "bb1d32f978fcb7628bf62a57bdcce15652153e34", approved_blob: "e29a4a0e9c15d9c82e9aff88dde24a15735b5412", approved_sha256: "0b72285d2696ee57d58f0025a92d5b3082e1c9a7f639570b67974648021796b1" },
  { path: "app/admin/invoice-pdf/[id]/page.tsx", base_blob: "1a69cf16cae1e2d018e7fc803f123df5f30ce40c", approved_blob: "c2bbd7d7a6360ea31e51b84567d081f593014686", approved_sha256: "954821339d91f085143812858ed0b251a00baf9a7ff94e63edf7e4bed384baf3" },
  { path: "app/admin/receipt-pdf/[id]/page.tsx", base_blob: "ddbc3b6a22a32440041deae484bf031b5a12584d", approved_blob: "ab34fc4ccf8802d885ef712329129c3e574e8820", approved_sha256: "3ba3910cd5093093b2f5c6df16e855f3d9403c7c0788b82302e562a54b92fc79" },
]);

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
// W3 touches admin print pages outside (protected) (invoice-pdf, receipt-pdf) and admin pages inside it; nothing else.
const ADMIN_PREFIX = "app/admin/";
const BAD_PATH = /[*?\\]|\.\.|\/\/|\/$|^\.\//;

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
export function sfft02W3Baseline(root: URL, pin: string = SFFT02_W3_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** The foundation table must be well formed (exact admin paths, unique, hex values, base differs from approved); else null. */
export function validateSfft02W3AdminEntries(list: readonly Sfft02W3AdminEntry[]): Map<string, Sfft02W3AdminEntry> | null {
  const out = new Map<string, Sfft02W3AdminEntry>();
  for (const e of list) {
    const ok = typeof e.path === "string" && e.path.startsWith(ADMIN_PREFIX) && !BAD_PATH.test(e.path)
      && HEX40.test(e.base_blob) && HEX40.test(e.approved_blob) && HEX64.test(e.approved_sha256)
      && e.base_blob !== e.approved_blob && !out.has(e.path);
    if (!ok) return null;
    out.set(e.path, e);
  }
  return out;
}

/** The foundation exception rule for given content; sfft02W3AdminApproved() supplies the file on disk. Every failure is false. */
export function sfft02W3ContentApproved(root: URL, path: string, base: string, content: string | null, pin: string = SFFT02_W3_PIN): boolean {
  try {
    if (content === null) return false;
    const e = validateSfft02W3AdminEntries(SFFT02_W3_ADMIN_ENTRIES)?.get(path);
    if (!e || e.path !== path) return false;
    if (sfft02W3Baseline(root, pin) !== pin) return false;
    if (blobAt(root, pin, path) !== e.base_blob) return false;
    if (blobAt(root, base, path) !== e.base_blob) return false;
    const c = lf(content);
    return sha256(c) === e.approved_sha256 && gitBlob(c) === e.approved_blob;
  } catch { return false; }
}

/** True only for an approved W3 path whose current content is exactly the approved W3 content. */
export function sfft02W3AdminApproved(root: URL, path: string, base: string, pin: string = SFFT02_W3_PIN): boolean {
  try {
    const file = join(fileURLToPath(root), path);
    return sfft02W3ContentApproved(root, path, base, existsSync(file) ? readFileSync(file, "utf8") : null, pin);
  } catch { return false; }
}

/**
 * W3 named edits, as [now, before], per file (applied in order). Undoing them gives exactly the files at SFFT02_W3_PIN.
 * Covers every scripts/ file W3 changes: the wiring of this layer into the foundation contract and into the earlier
 * layers' contracts and tests that undo the foundation chain.
 */
export const SFFT02_W3_EDITS: Record<string, [string, string][]> = {
  "scripts/ft1r1-foundation.test.mts": [
    [
      "import { revertSfft02W2 } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone first, in read()\nimport { revertSfft02W3 } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2 } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone first, in read()\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
      "const read = (p: string) => revertSfft02W2(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
    ]
  ],
  "scripts/inv-a1-foundation.test.mts": [
    [
      "import { revertSfft02W2 } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it, in read()\nimport { revertSfft02W3, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2 } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it, in read()\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
      "const read = (p: string) => revertSfft02W2(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
    ],
    [
      "  // SF-FT02 W3: the later W3 layer may exempt the page, but only through its own exact content gate on the W2 release.\n  else if (pageChanged) assert.equal(reported, !sfft02W3AdminApproved(root, INV_A1_PATH, base), `base ${base} holds a different original: never hidden unless the W3 content gate exempts it`);",
      "  else if (pageChanged) assert.equal(reported, true, `base ${base} holds a different original: the change is never hidden`);",
    ]
  ],
  "scripts/public-design-foundation-contract.mts": [
    [
      "import { sfft02W2AdminApproved } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): exact W2 paths on the W1 release, content-gated\nimport { sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3: exact W3 paths on the W2 release, content-gated\n",
      "import { sfft02W2AdminApproved } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): exact W2 paths on the W1 release, content-gated\n",
    ],
    [
      "  const outsideW2 = outsideSf.filter((path) => !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W2 exact paths */\n  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\n  assert.deepEqual(outsideW3, [], outsideW3.join(\", \"));\n",
      "  const outsideW2 = outsideSf.filter((path) => !sfft02W2AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W2 exact paths */\n  assert.deepEqual(outsideW2, [], outsideW2.join(\", \"));\n",
    ]
  ],
  "scripts/sfft02-approved.test.mts": [
    [
      "import { revertSfft02W2, SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_PIN } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): the later layer\nimport { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2, SFFT02_W2_ADMIN_ENTRIES, SFFT02_W2_PIN } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): the later layer\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
      "const read = (p: string) => revertSfft02W2(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
    ],
    [
      "  const laterW2 = new Set([...SFFT02_W2_ADMIN_ENTRIES, ...SFFT02_W3_ADMIN_ENTRIES].map((e) => e.path)); // SF-FT02 W2 / W3 change these again: W1 form = W1 release\n",
      "  const laterW2 = new Set(SFFT02_W2_ADMIN_ENTRIES.map((e) => e.path)); // SF-FT02 W2 changes these again: W1 form = W1 release\n",
    ],
    [
      "    // SF-FT02 W3: the later W3 layer may exempt a B1 path, but only through its own exact content gate on the W2 release.\n    else if (changed) assert.equal(reported.includes(p), !sfft02W3AdminApproved(root, p, base), `${p}: base ${base} holds a different original; never hidden unless the W3 content gate exempts it`);",
      "    else if (changed) assert.equal(reported.includes(p), true, `${p}: base ${base} holds a different original; never hidden`);",
    ]
  ],
  "scripts/sfft02-w2-approved.test.mts": [
    [
      "import { W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\nimport { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_CHANGED, SFFT02_W3_LIB, SFFT02_W3_PIN } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than W2: undone first, in read()\n",
      "import { W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\n",
    ],
    [
      "// SF-FT02 W3: the W3 named edits are undone first, so every check below sees exactly the W2-release form (identity for\n// a file W3 does not edit); the W3 layer itself is tested in scripts/sfft02-w3-approved.test.mts.\nconst read = (p: string) => revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
      "const read = (p: string) => readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\");",
    ],
    [
      "  const laterW3 = new Set(SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path)); // SF-FT02 W3 changes these again: W2 form = W2 release\n  for (const p of ADMIN_PATHS) {\n    const text = laterW3.has(p) ? at(SFFT02_W3_PIN, p) : read(p);\n    assert.equal(laterW3.has(p) ? sfft02W2ContentApproved(root, p, SFFT02_W2_PIN, text) : sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), true, `${p} approved`);\n    if (laterW3.has(p)) assert.equal(sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), false, `${p}: the W3 content is never W2-approved`);\n",
      "  for (const p of ADMIN_PATHS) {\n    const text = read(p);\n    assert.equal(sfft02W2AdminApproved(root, p, SFFT02_W2_PIN), true, `${p} approved`);\n",
    ],
    [
      "    \"lib/sales/quotation-revision.ts\", \"lib/sales/quotation-workflow.ts\",\n    // SF-FT02 W3 (N117-9): W3 exempts only a path whose W3-release content equals its W2-release content (the change is W3's\n    // alone); a path already changed between the two releases is still reported exactly as before W3. Fails closed.\n    ...[...SFFT02_W3_CHANGED, ...SFFT02_W3_ADMIN_ENTRIES.map((e) => e.path), ...SFFT02_W3_LIB].filter((p) => { try { return at(SFFT02_W3_PIN, p) === at(SFFT02_W2_PIN, p); } catch { return false; } })]);\n",
      "    \"lib/sales/quotation-revision.ts\", \"lib/sales/quotation-workflow.ts\"]);\n",
    ],
    [
      "  const fo = run(W10UX_FOUNDATION, SFFT02_W2_PIN).split(\"\\n\").find((l) => l.includes(\"protected paths have no changes\")) ?? \"\";\n  // SF-FT02 W3: a W2 file that W3 changes again holds W3 content, which only the W3 layer exempts and only on the W2\n  // release as contract base; on this W1-release base it is reported, and it is the only report.\n  const againW3 = ADMIN_PATHS.filter((p) => SFFT02_W3_ADMIN_ENTRIES.some((e) => e.path === p));\n  if (againW3.length === 0) assert.ok(fo.startsWith(\"LULUS\"), fo.slice(0, 300));\n  else assert.equal(fo, `GAGAL protected paths have no changes against the contract base except the S5B-1B Round 1 approved files -> ${againW3.join(\", \")}`);\n",
      "  const fo = run(W10UX_FOUNDATION, SFFT02_W2_PIN).split(\"\\n\").find((l) => l.includes(\"protected paths have no changes\")) ?? \"\";\n  assert.ok(fo.startsWith(\"LULUS\"), fo.slice(0, 300));\n",
    ]
  ],
  "scripts/w9g3-ebook-contract.mts": [
    [
      "import { revertSfft02W2Foundation } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it\nimport { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2Foundation } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it\n",
    ],
    [
      "revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(t)))))) : t; };",
      "revertSfft02Foundation(revertSfft02W2Foundation(t))))) : t; };",
    ]
  ],
  "scripts/w9lp-lc.test.mts": [
    [
      "import { revertSfft02W2Foundation } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it\nimport { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2Foundation } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone before it\n",
    ],
    [
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(read(W10UX_FOUNDATION))))));\n",
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(read(W10UX_FOUNDATION)))));\n",
    ],
    [
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(read(W10UX_FOUNDATION))))));\n",
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(read(W10UX_FOUNDATION)))));\n",
    ]
  ],
};
export const SFFT02_W3_CHANGED = Object.keys(SFFT02_W3_EDITS).sort();
/** The non-protected library files W3 changes (no contract pins them; their behaviour is tested in scripts/sfft02-w3.test.mts). */
export const SFFT02_W3_LIB = ["lib/date-time.ts", "lib/documents/invoice-layout.ts", "lib/sales/invoices.ts"];
export const SFFT02_W3_ADDED = ["lib/documents/invoice-payment-mode.ts", "scripts/sfft02-w3-approved.mts", "scripts/sfft02-w3-approved.test.mts", "scripts/sfft02-w3-mutations.mjs", "scripts/sfft02-w3.test.mts"];

/** Undoes ONLY the W3 edits of one file (fails closed when an edit is not found exactly once); keeps line endings. */
export function revertSfft02W3(path: string, text: string): string {
  const crlf = text.includes("\r\n");
  const eol = (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
  let out = text;
  for (const [now, before] of SFFT02_W3_EDITS[path] ?? []) {
    if (out.split(eol(now)).length !== 2) throw new Error(`SF-FT02 W3: expected edit not found exactly once in ${path}`);
    out = out.replace(eol(now), () => eol(before));
  }
  return out;
}
export const revertSfft02W3Foundation = (text: string) => revertSfft02W3("scripts/public-design-foundation-contract.mts", text);
