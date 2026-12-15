/**
 * SF-UX02 D1 (OWNER GO N-5, 0990f6b8, local only): the content-gated exception layer for the D1 Sponsorship / LO / PO
 * bundle, layered ON TOP of SF-FT02 W3 (scripts/sfft02-w3-approved.mts) and every earlier layer, none of whose entries
 * or named edits is changed. D1 pins the accepted contract base e45dd30a; the 38 entries are the paths changed between
 * that base and the accepted post-N-9 HEAD 64623341 (git diff --name-status, sha256 859b7e94...b86e), each with its git
 * status line and final content. Same rules as the earlier layers:
 *   - exact paths compared as strings: no wildcard, directory, prefix or path normalisation;
 *   - the pinned baseline must resolve to exactly that full commit (no HEAD, short id or merge-base fallback);
 *   - the status line must be exactly the pinned one (" M <path>" modified, "?? <path>" added);
 *   - a modified file must hold the declared base blob both at the pin AND at the contract base, and an added file must
 *     be absent at both, so any other change to the original is never hidden;
 *   - the current content (LF-normalised) must hash to BOTH the approved SHA-256 and the approved git blob;
 *   - anything missing, malformed or different fails closed: the path is simply not exempted.
 * Unlike W3, the foundation contract's "no new protected files" assertion IS given this exception, for an exact
 * added (status A) D1 admin path only, under the same content gate (N-5 acceptance: the seven sponsorship pages).
 * The N-5 scripts themselves are pinned too (status line + final blob; this file by path only, as in
 * sfft02-w2-approved.mts), and sfux02D1ManifestProblems() fails on any unlisted, missing or different path.
 * Revert: revertSfux02D1() undoes ONLY the N-5 named edits of one script and restores each OVERLAPPING path (a D1 path
 * an earlier layer also pins) to its e45dd30a content, only when it holds exactly the approved D1 content. It runs
 * BEFORE revertSfft02W3() (then W2, SF-FT02, INV-A1, F-T1-r1, CE-1 ...): D1 -> W3 -> W2 -> SF-FT02 -> INV-A1.
 * The entry and edit data below are generated from git and the final N-5 content; they are reviewed data, not logic.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The accepted contract base: main e45dd30a (Production, ledger 214) at the start of SF-UX02 D1.
export const SFUX02_D1_PIN = "e45dd30a006e85727c9994894dcc7a99ccbd98c3";
// The accepted post-N-9 HEAD on feat/sfux02-d1-local (Owner acceptance b4b6cbdb); the 38 entries are its D1 paths.
export const SFUX02_D1_RELEASE = "646233412577d721e1a8716bd8f96f97b4cc861d";

export type Sfux02D1Entry = { path: string; status: "A" | "M"; base_blob: string | null; approved_blob: string; approved_sha256: string };
export const SFUX02_D1_ENTRIES: readonly Sfux02D1Entry[] = Object.freeze([
  { path: "app/admin/(protected)/invoices/[id]/page.tsx", status: "M", base_blob: "d7c9c31bb45738c8801bbf38c97f0eaa7285213a", approved_blob: "72752590f605df0e3a423636550b91c17ea54407", approved_sha256: "8b88c88e3c6f92633adfba4150f9d12ea89986d8cfdaa737f87a74e739fefcd4" },
  { path: "app/admin/(protected)/invoices/actions.ts", status: "M", base_blob: "09c58a331afca1bc011f7c0af33f380066ae6f27", approved_blob: "4e374e15b7e7dd7be8c9179a4592a64ce8b2dd74", approved_sha256: "bccc26fbe7d5380fac4d3f84944dbbce124cf3c3c3bac9f99ee8d1fcd7d63bcd" },
  { path: "app/admin/(protected)/sales/quotations/[id]/page.tsx", status: "M", base_blob: "90e73ddea04633330ee8bec5ba6c77421cb9e63a", approved_blob: "71930fd819b6df12a582457b13c458fa6d7a53e3", approved_sha256: "2618f0324eb10383763aa702ddb2139a4866d2d0333ff6bed956d7f9bb6797c4" },
  { path: "app/admin/(protected)/sponsorships/InvoiceSponsorshipCard.tsx", status: "A", base_blob: null, approved_blob: "1808a116c2466e1880e74e1eb796562ec1b225f0", approved_sha256: "bfb29b3005c929cacd058d3ebd899ada48a66f50df7b0452e823b44af6a65302" },
  { path: "app/admin/(protected)/sponsorships/QuotationSponsorshipPanel.tsx", status: "A", base_blob: null, approved_blob: "43b8422e687e3710bf938f9dfaac030876265cee", approved_sha256: "461ab2f03a40e66900eb8e6eb7b03e8b2d9f5acfa2315d1e8a58086ebc5f10d2" },
  { path: "app/admin/(protected)/sponsorships/SponsorshipForms.tsx", status: "A", base_blob: null, approved_blob: "8d0524f37716f14a51000eef607f0287b30cc7b6", approved_sha256: "e36e87fc6f920e08be7103431152f5354b6945ef8a950609ee0ea1565f6131a1" },
  { path: "app/admin/(protected)/sponsorships/[id]/page.tsx", status: "A", base_blob: null, approved_blob: "8b036e148f7af1fe2366164c69453664db74eb22", approved_sha256: "96bc24192f65f7dc96bf47a20430a767e830dd9dd3cbc0665105ee1ac9cb19dd" },
  { path: "app/admin/(protected)/sponsorships/actions.ts", status: "A", base_blob: null, approved_blob: "dcf926b50f05b374d05ab08a351d3dfbb0f2a8be", approved_sha256: "91e71fbd9c1367d6a11d894c7429caf45796196e96fe2004902904d1a33f897b" },
  { path: "app/admin/(protected)/sponsorships/new/page.tsx", status: "A", base_blob: null, approved_blob: "c7b8c7d062aa2923c724a0c5da399e037c4733cd", approved_sha256: "dec2e68b0f9542d5fc81bee098bfb538a8e47825dbfe923afcaf97a00dfae9ae" },
  { path: "app/admin/(protected)/sponsorships/page.tsx", status: "A", base_blob: null, approved_blob: "bdfbebab4ae9f4915c84d8afed1446b28b008fb7", approved_sha256: "afd98f003b879f3deefbbf5e7111e53f2f2ddb54d51d986c766cd3f6f935f5f2" },
  { path: "app/admin/invoice-pdf/[id]/page.tsx", status: "M", base_blob: "70ae0f36047b2dcfc14dca667b4c1da5ff8af9ef", approved_blob: "27793ee3d5c33332d1510f5a79b99c76794f5ff0", approved_sha256: "68c9b989bc157798b3e14df1e79f6ec6f07ae4102c1ecb218fc1c1b7450296b9" },
  { path: "docs/security/crm-rbac/20261215120000_sfux02_d1a_sponsorships_catalog.rollback.sql", status: "A", base_blob: null, approved_blob: "b525a3bcdadadd9537aee5478763964000cb60bc", approved_sha256: "cc38100d9a56af82283ff3b15bed456706c05f477fda3621563108d2670494a9" },
  { path: "docs/security/crm-rbac/20261215130000_sfux02_d1b_sponsorship_commitments.rollback.sql", status: "A", base_blob: null, approved_blob: "32ec2153c2ab26499a4649020981a9f04eb6c4f2", approved_sha256: "f16c71aa6314ccdcedb861278f48762a4631e349c1434ff1f84337fb387a9253" },
  { path: "docs/security/crm-rbac/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.rollback.sql", status: "A", base_blob: null, approved_blob: "a33e7b3e4809959bea1b04a86c4559f20801e183", approved_sha256: "7eb0f10e01709684452042c5adeccebca193cbd01f435bce3bf47301368ca4e4" },
  { path: "docs/security/crm-rbac/20261215150000_sfux02_d1d_invoice_operational_exemptions.rollback.sql", status: "A", base_blob: null, approved_blob: "6ef27eadc8552961fb7e2282a6128efbb88fa5dc", approved_sha256: "fc6a9116701688cb870bd52c36178b677f880d9a78d67072b0070f2b0021b76d" },
  { path: "lib/admin-nav.ts", status: "M", base_blob: "32b53f6cbae5879a32647a52f55409740d7db831", approved_blob: "ea34edde0aa2e0f3732c31c1083fb3d636e95930", approved_sha256: "a462bc354d6a827b9fbc81243f99eba9d0e5ea7b5bfeed67a948f2a50fcbe39b" },
  { path: "lib/auth/rbac.ts", status: "M", base_blob: "8f0cb9623002c5557521243cd9adf2b6b8f8bbb9", approved_blob: "7294952d5e8c26058781a03b2e5b070c27c8e866", approved_sha256: "1d80503276a8d864a719d22f07dd7ec78481c11d6e8d5d95311e311601af5b1b" },
  { path: "lib/documents/invoice-layout.ts", status: "M", base_blob: "fb29499789523174703fd0f8fb47b8e6ec0b1640", approved_blob: "e6225b483ce70f4ed72050c8b1da4c364e019d7e", approved_sha256: "1198d36c21b3ed5445fa8ae86761005a96601b086362ab39fed35a3ee087b9d4" },
  { path: "lib/sales/company-search.ts", status: "A", base_blob: null, approved_blob: "943982e37d5a357733fd4912937bf59a62ca2709", approved_sha256: "7aecb884ce23038534482a14698c713f716e56380a30760e4bb9ff91620f1146" },
  { path: "lib/sales/crm.ts", status: "M", base_blob: "2a5a31721bb3a3bd0d86cc05c8a117b0d52f6f23", approved_blob: "185e5dc7ce90cd9a52a0ac329ab46c783db87822", approved_sha256: "68de1217b00bf68a5162cbdf6dcd6cfa7344151185f30510630ab74a0ee46b93" },
  { path: "lib/sales/invoices.ts", status: "M", base_blob: "b8f50e1bc446836bd2fb8ad5da99c5d79d651822", approved_blob: "399f1ce55a5fc4ec60425e4567595f8fb0265b71", approved_sha256: "6e59a124486cddeac7515b0a7afb387a58bf7fcc03d36c9cb38ad6389736a635" },
  { path: "lib/sales/sponsorships.ts", status: "A", base_blob: null, approved_blob: "3211ec2536ce172e224ad8e4b83aa6c7307a3a71", approved_sha256: "89ed0a299a549ad3d7ad33e22edc954dccc973a3c3e08b6611c0cc0fcbb49f77" },
  { path: "lib/supabase/database.types.ts", status: "M", base_blob: "9483f1281d931956934bd9bcae64c85576cb33b8", approved_blob: "2d24326cd061a7bfea22999be4de275c6ac5e802", approved_sha256: "1cf1ccb6a778139846165aea8a76aaa3328bf7b43296f7409516c1a840a3c83e" },
  { path: "lib/validation/schemas.ts", status: "M", base_blob: "21c47c09332d04e9667a9129bde87af6370fc8d1", approved_blob: "d4325803c21b21113993ec6759b432f871323c21", approved_sha256: "eb873ee3228afb9108d5f00d3d40a4a813f4215770d97583eea90e1a7deacd6e" },
  { path: "package.json", status: "M", base_blob: "09dea171b3a843be5f31e32513dfb1546c7e8cfc", approved_blob: "72334b0d96491fd20c210545b49907d6339fb77a", approved_sha256: "1d518bd8785233ace1e3e96f1f416736a1ab7dad136739bebc3b368691c71402" },
  { path: "scripts/admin-navigation-contract.mts", status: "M", base_blob: "c0c181e097cb08ddc55ba5445344218293e1a052", approved_blob: "407b30712a3e65000024d6667f890b07f2ebb3d7", approved_sha256: "10c4409b00ac9c4ded12d0c030575aa5a234e68bdf126061f5f3748d3e74b700" },
  { path: "scripts/sfux02-d1-contract.mts", status: "A", base_blob: null, approved_blob: "0a47b3d7e3592deef8566c6921eeb7cd89052911", approved_sha256: "20e7e1210d3200ef02dfef4818877d3002e8786c8e6c73cab5840240b88a475c" },
  { path: "supabase/migrations/20261215120000_sfux02_d1a_sponsorships_catalog.sql", status: "A", base_blob: null, approved_blob: "1ee40ddc6b2ea4ab53681a9716e7b89c73a810b1", approved_sha256: "e05ff58132e7c1c5adb20b8e37fb49b84fd8cc0103950193063588938962106d" },
  { path: "supabase/migrations/20261215130000_sfux02_d1b_sponsorship_commitments.sql", status: "A", base_blob: null, approved_blob: "f26d49129c68be55b1d5aca569ecfa2a1b4bc7a8", approved_sha256: "43474a2730d3d0b52e9978bd9f4fc9e103571c380f8a8f7d6afe1de1424e8ba8" },
  { path: "supabase/migrations/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.sql", status: "A", base_blob: null, approved_blob: "95fa0679db1c2da603737a00d2b42ba6a4201799", approved_sha256: "97ebd944fb5d80f31482deadeff1676286180eace7bda16d6ae52363796ecec0" },
  { path: "supabase/migrations/20261215150000_sfux02_d1d_invoice_operational_exemptions.sql", status: "A", base_blob: null, approved_blob: "688b74d17fa69f7f16a868b4fe8be88cd9d9aa1b", approved_sha256: "f933ff2811b8555343ac565524a79b6f1e9505238efeac4ed58d53489696fc27" },
  { path: "supabase/tests/crm_rbac/30_checks.sql", status: "M", base_blob: "92a7bdcde6da298b5e80ca2382a1d4d8fecd0920", approved_blob: "f077fb4d55ee2f50e6869a7f60e1dc81f876e68f", approved_sha256: "b2a12e5029e3a6c25e5d3dc41f1a805408e343ec9dcb9c5349cd92508d11933b" },
  { path: "supabase/tests/sfux02_d1/10_seed.sql", status: "A", base_blob: null, approved_blob: "6d45d488bb8e69f0f00800732b92f63f8a9f8ddf", approved_sha256: "cdfc7b6d5ba82507c2b84e556ad301d34a7688094bb94ab3a33f326a8341932d" },
  { path: "supabase/tests/sfux02_d1/20_d1_suite.sql", status: "A", base_blob: null, approved_blob: "5dc86c63430865addbeddf72ab3934fc954a5f63", approved_sha256: "c4a6ffb2ef0b24e0b839dd64d586b397788a50450c214e988a0737cff26508c2" },
  { path: "supabase/tests/sfux02_d1/30_b2_parity.sql", status: "A", base_blob: null, approved_blob: "a633f3ec8a02edee275706c8af33a651c4b1ac91", approved_sha256: "d69264365e635c45e58bb3ecdeeb08125e5c353d12fafc8a176be5a18168965c" },
  { path: "supabase/tests/sfux02_d1/conc.sh", status: "A", base_blob: null, approved_blob: "ae8c79654624b15f7eaa429a0fc46e94b5bc8b28", approved_sha256: "7326bf1ca23bcdd283aa945c3fea0813ff202410c9b9e522f331856fce904d54" },
  { path: "supabase/tests/sfux02_d1/conc_t12d.sh", status: "A", base_blob: null, approved_blob: "3e7ab4b8fcfed94dabb8cb88cb2b0fbad2c299e9", approved_sha256: "f2e24d096a6a5f0b9600f425afc5f332d30e01e2bf61958ec74dcf717d0968dc" },
  { path: "supabase/tests/sfux02_d1/run.sh", status: "A", base_blob: null, approved_blob: "b2528c33748a10606fa0f87a61900e864f318977", approved_sha256: "893c8c793b16c0271d86c59bad90d7b88f0d67a30a82468662bc0d0efe81b2f5" },
]);

// The D1 paths an earlier layer also pins (SF-FT02, W2, W3, INV-A1, F-T1-r1, W9-G1): revertSfux02D1() gives each back
// at its e45dd30a content, so the earlier layers' tests keep seeing exactly the form they were written against.
export const SFUX02_D1_OVERLAP: readonly string[] = Object.freeze([
  "app/admin/(protected)/invoices/[id]/page.tsx",
  "app/admin/(protected)/invoices/actions.ts",
  "app/admin/(protected)/sales/quotations/[id]/page.tsx",
  "app/admin/invoice-pdf/[id]/page.tsx",
  "lib/documents/invoice-layout.ts",
  "lib/sales/invoices.ts",
  "lib/supabase/database.types.ts",
  "lib/validation/schemas.ts",
  "supabase/tests/crm_rbac/30_checks.sql",
]);

// This file: listed by path only (it cannot hold its own hash), as in sfft02-w2-approved.mts.
export const SFUX02_D1_SELF = "scripts/sfux02-d1-approved.mts";

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
// The areas D1 and N-5 touch, as exact-path shapes: admin pages, libraries, rollback docs, migrations, the crm_rbac and
// sfux02_d1 suites, scripts and package.json. Nothing else may be named.
const AREA = /^(app\/admin\/[A-Za-z0-9_()[\]./-]+|lib\/[A-Za-z0-9_./-]+|docs\/security\/crm-rbac\/[A-Za-z0-9_.-]+\.rollback\.sql|supabase\/migrations\/[A-Za-z0-9_.-]+\.sql|supabase\/tests\/(crm_rbac|sfux02_d1)\/[A-Za-z0-9_.-]+|scripts\/[A-Za-z0-9_.-]+\.(mts|mjs)|package\.json)$/;
const BAD_PATH = /[*?\\]|\.\.|\/\/|\/$|^\.\//;

const lf = (s: string) => s.replace(/\r\n/g, "\n");
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const gitBlob = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");
const ROOT = new URL("../", import.meta.url);

function git(root: URL, args: string[]): string {
  return execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: fileURLToPath(root), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 }).trim();
}
const blobAt = (root: URL, rev: string, path: string): string | null => {
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${rev}:${path}`]) || null; } catch { return null; }
};

/** The contract base must resolve to a commit: an unknown base is never read as "absent" (fail closed). */
const isCommit = (root: URL, rev: string): boolean => { try { return HEX40.test(git(root, ["rev-parse", "--verify", "--quiet", `${rev}^{commit}`])); } catch { return false; } };

/** The pinned baseline must exist and be exactly the pinned full commit; otherwise null (fail closed). */
export function sfux02D1Baseline(root: URL, pin: string = SFUX02_D1_PIN): string | null {
  if (!HEX40.test(pin)) return null;
  try { return git(root, ["rev-parse", "--verify", "--quiet", `${pin}^{commit}`]) === pin ? pin : null; } catch { return null; }
}

/** A table must be well formed (exact paths in the D1 areas, unique, consistent status/base, hex values); else null. */
export function validateSfux02D1Entries(list: readonly Sfux02D1Entry[]): Map<string, Sfux02D1Entry> | null {
  const out = new Map<string, Sfux02D1Entry>();
  for (const e of list) {
    const ok = typeof e.path === "string" && AREA.test(e.path) && !BAD_PATH.test(e.path)
      && (e.status === "A" ? e.base_blob === null : e.status === "M" && HEX40.test(e.base_blob ?? "") && e.base_blob !== e.approved_blob)
      && HEX40.test(e.approved_blob) && HEX64.test(e.approved_sha256) && !out.has(e.path);
    if (!ok) return null;
    out.set(e.path, e);
  }
  return out;
}

const lineOf = (e: Sfux02D1Entry) => `${e.status === "A" ? "??" : " M"} ${e.path}`;

/** The exception rule for one status line and given content; sfux02D1LineApproved() supplies the file. Every failure is false. */
export function sfux02D1ContentApproved(root: URL, line: string, base: string, content: string | null, pin: string = SFUX02_D1_PIN): boolean {
  try {
    if (content === null) return false;
    const m = /^( M|\?\?) (.+)$/.exec(line);
    if (!m) return false;
    const e = validateSfux02D1Entries(SFUX02_D1_ENTRIES)?.get(m[2]);
    if (!e || e.path !== m[2] || lineOf(e) !== line) return false;
    if (sfux02D1Baseline(root, pin) !== pin) return false;
    if (!isCommit(root, base)) return false;
    if (e.status === "M" ? blobAt(root, pin, e.path) !== e.base_blob || blobAt(root, base, e.path) !== e.base_blob
      : blobAt(root, pin, e.path) !== null || blobAt(root, base, e.path) !== null) return false;
    const text = lf(content);
    return sha256(text) === e.approved_sha256 && gitBlob(text) === e.approved_blob;
  } catch { return false; }
}

/** True only for a pinned D1 status line whose file is exactly the approved D1 content. Every failure is false. */
export function sfux02D1LineApproved(root: URL, line: string, base: string, pin: string = SFUX02_D1_PIN): boolean {
  try {
    const path = line.slice(3);
    const file = join(fileURLToPath(root), path);
    return sfux02D1ContentApproved(root, line, base, path && existsSync(file) ? readFileSync(file, "utf8") : null, pin);
  } catch { return false; }
}
/** s6-content-contract.mts: its status lines (" M ..." / "?? ...") are checked as they are. */
export const sfux02D1S6Approved = sfux02D1LineApproved;

/** The foundation changed-files rule: an exact D1 path, under its own pinned status line. Every failure is false. */
export function sfux02D1AdminApproved(root: URL, path: string, base: string, pin: string = SFUX02_D1_PIN): boolean {
  const e = SFUX02_D1_ENTRIES.find((x) => x.path === path);
  return !!e && sfux02D1LineApproved(root, lineOf(e), base, pin);
}

/** The foundation new-files rule: only an exact D1 path pinned as ADDED, under the same content gate. */
export function sfux02D1AddedApproved(root: URL, path: string, base: string, pin: string = SFUX02_D1_PIN): boolean {
  const e = SFUX02_D1_ENTRIES.find((x) => x.path === path);
  return !!e && e.status === "A" && sfux02D1LineApproved(root, `?? ${path}`, base, pin);
}

/**
 * The whole-diff rule: `git diff --name-status <pin> <rev>` must list exactly the 38 D1 paths, the N-5 scripts and this
 * file, each with its pinned status, and each (except this file) with its approved blob. Returns every problem found;
 * an empty list is the only pass. blobOf gives the blob of a path in <rev> (null when absent).
 */
export function sfux02D1ManifestProblems(nameStatus: readonly string[], blobOf: (path: string) => string | null): string[] {
  const all = validateSfux02D1Entries([...SFUX02_D1_ENTRIES, ...SFUX02_D1_N5_ENTRIES]);
  if (!all || all.has(SFUX02_D1_SELF)) return ["manifest table malformed"];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const raw of nameStatus) {
    const [status, path, extra] = raw.split("\t");
    if (extra !== undefined || !path) { problems.push(`unexpected line: ${raw}`); continue; }
    seen.add(path);
    if (path === SFUX02_D1_SELF) { if (status !== "A") problems.push(`wrong status: ${raw}`); continue; }
    const e = all.get(path);
    if (!e) { problems.push(`unlisted path: ${raw}`); continue; }
    if (status !== e.status) { problems.push(`wrong status: ${raw}`); continue; }
    if (blobOf(path) !== e.approved_blob) problems.push(`different content: ${path}`);
  }
  for (const p of [...all.keys(), SFUX02_D1_SELF]) if (!seen.has(p)) problems.push(`missing path: ${p}`);
  return problems;
}

/** sfux02D1ManifestProblems() for a committed revision against the pin (default HEAD); a bad pin is one problem. */
export function sfux02D1CommittedProblems(root: URL, rev = "HEAD", pin: string = SFUX02_D1_PIN): string[] {
  if (sfux02D1Baseline(root, pin) !== pin) return [`pin not found: ${pin}`];
  const lines = git(root, ["diff", "--no-renames", "--name-status", pin, rev]).split("\n").filter(Boolean);
  return sfux02D1ManifestProblems(lines, (p) => blobAt(root, rev, p));
}

// The N-5 scripts (generated from their final content): the two new files and every ceiling file N-5 changes.
export const SFUX02_D1_N5_ENTRIES: readonly Sfux02D1Entry[] = Object.freeze([
  { path: "scripts/f1-s6.test.mts", status: "M", base_blob: "fa503f5523898d3863b1df239cb6cfdb4963ce63", approved_blob: "58321106546581131ff40d901cdb99fdefa4e6ba", approved_sha256: "155735583e1ed85ada18ed78e44439406540d758e48b6d07d34e314c8d7665af" },
  { path: "scripts/ft1r1-foundation.test.mts", status: "M", base_blob: "793f6f6a1f65c6d461175545432c7d47d13bb151", approved_blob: "c62acd8c8e71036206b7fdf5e4589dee5c061830", approved_sha256: "267e94869abff6ecea65aca286b598441d871e22eea484e0f777fc0d593cd5b4" },
  { path: "scripts/inv-a1-foundation.test.mts", status: "M", base_blob: "7bd81d7d84fc6dc75fb0a0841f83323010b100c0", approved_blob: "5b2ffccd7b87c7a4104074f5c8965adf22b13181", approved_sha256: "c4604c49f08992da424a39291be63bd7969e8ae038b4e5b77d1459973493664a" },
  { path: "scripts/public-design-foundation-contract.mts", status: "M", base_blob: "7255caa34c1079ebb30a6d0c7a507f7378fd4de4", approved_blob: "3295a18669567a516949d6ad7703e22f13d90d99", approved_sha256: "21dba51e0c2be19364ed7fd5fe3d02532e60c5834a5c1a2236e1cb39a99d5d64" },
  { path: "scripts/s6-content-contract.mts", status: "M", base_blob: "7aa0eed5c33ced9d6a509c62dec5e0b529729dc6", approved_blob: "e350fcf93c4878b835b95d39500aad8526c03bf9", approved_sha256: "21f383267ad164e7641095834d97bc1f7a63ebe14d905c343038b93056292461" },
  { path: "scripts/sfft02-approved.test.mts", status: "M", base_blob: "d291d7814f76d7dc8d7e5762481f6c1448a98788", approved_blob: "972a74ddd9a1d7bc62ec469e5676fbec3a0e87f5", approved_sha256: "3d9ecf54fa4b93f4834cc5af85b31e33d549357203ac8557c32e5a9f8abfceb1" },
  { path: "scripts/sfft02-w2-approved.test.mts", status: "M", base_blob: "2bc2ad33a95afebc9ada532bad6e37f98d732878", approved_blob: "533dd56b60f36922b45da29ec9bba41ec02dfe92", approved_sha256: "4d971bcf925e17f8b2a1023145ec37cb16da6e7e284ca9a1ff67874daf83a513" },
  { path: "scripts/sfft02-w3-approved.test.mts", status: "M", base_blob: "fb987199edf37bf558e62507cc3d0b90f3d7b8d4", approved_blob: "8ba84a287a0db650ae92577a4198a3cbcd0fa9cb", approved_sha256: "c8620969b2d36caf426637de89a9d02f26812364c1f5602b46adffa7537e4192" },
  { path: "scripts/sfft02-w3-mutations.mjs", status: "M", base_blob: "fc6681daafe325089e2ed53a4a124dca99bd4e53", approved_blob: "828e9084166abba8bc989c52504be9d47926739d", approved_sha256: "95e03b53f357aff935de082a01a21f0442ab56b02fd5075c5ada051ca128c653" },
  { path: "scripts/sfux02-d1-approved.test.mts", status: "A", base_blob: null, approved_blob: "d80bd6ff54a699c3b9c26f7623e50c53a5392c67", approved_sha256: "05a327ace712a78b42535b34e2b7ebf26af7d85d119d397add418f02ee5c5a24" },
  { path: "scripts/sfux02-d1-mutations.mjs", status: "A", base_blob: null, approved_blob: "3324e316058c6d533c49f6f59fb49bf434372a10", approved_sha256: "c7fec85ce1eeefe557364e9dd855e294c20040fc8929edb29526d20114f31a7e" },
  { path: "scripts/w9g3-ebook-contract.mts", status: "M", base_blob: "abda127e52495c1ad7043b58c60dbac0d6b56012", approved_blob: "ae7a58df5692e23f690dfc537fc9849fecaebbc6", approved_sha256: "ccdfeae61207bd3b512c2fedab302b71c4f4d3a8ea5acf01e4e398c3ae85cfd9" },
  { path: "scripts/w9lp-lc.test.mts", status: "M", base_blob: "170d0689265543a691bac15bd1d881914c03cc4f", approved_blob: "d10130b4a840867cc2945eaecb3c5e36fa0b6aab", approved_sha256: "a0777848d0949067455498e60c1d6ce15b3c05dcf8a1d64490c1439d6df00647" },
]);

/**
 * N-5 named edits, as [now, before], per file (applied in order). Undoing them gives exactly the files at SFUX02_D1_PIN.
 * Covers every scripts/ file N-5 changes: the D1 hooks in the two gates and the revert chains of the earlier layers.
 */
export const SFUX02_D1_EDITS: Record<string, [string, string][]> = {
  "scripts/f1-s6.test.mts": [
    [
      "import { revertSfft02W2, SFFT02_W2_S6_ENTRIES } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone first\nimport { revertSfux02D1 } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W2: undone before it\n",
      "import { revertSfft02W2, SFFT02_W2_S6_ENTRIES } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 is later than SF-FT02: undone first\n",
    ],
    [
      "revertSfft02W2(p, revertSfux02D1(p, lf(readFileSync(join(rootPath, p), \"utf8\")))))); // F-T1-r1: undo T1 first (fails closed); SF-FT02 before it, W2 before that, D1 before W2",
      "revertSfft02W2(p, lf(readFileSync(join(rootPath, p), \"utf8\"))))); // F-T1-r1: undo T1 first (fails closed); SF-FT02 before it, W2 before that",
    ]
  ],
  "scripts/ft1r1-foundation.test.mts": [
    [
      "import { revertSfft02W3 } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\nimport { revertSfux02D1 } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W3: undone before it\n",
      "import { revertSfft02W3 } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, revertSfux02D1(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"))));",
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
    ]
  ],
  "scripts/inv-a1-foundation.test.mts": [
    [
      "import { revertSfft02W3, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\nimport { revertSfux02D1, sfux02D1AdminApproved } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W3: undone before it\n",
      "import { revertSfft02W3, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, revertSfux02D1(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"))));",
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
    ],
    [
      "  // SF-UX02 D1 (N-5): the later D1 layer may also exempt the page, but only through its own exact content gate on e45dd30a.\n  else if (pageChanged) assert.equal(reported, !sfft02W3AdminApproved(root, INV_A1_PATH, base) && !sfux02D1AdminApproved(root, INV_A1_PATH, base), `base ${base} holds a different original: never hidden unless the W3 or D1 content gate exempts it`);",
      "  else if (pageChanged) assert.equal(reported, !sfft02W3AdminApproved(root, INV_A1_PATH, base), `base ${base} holds a different original: never hidden unless the W3 content gate exempts it`);",
    ]
  ],
  "scripts/public-design-foundation-contract.mts": [
    [
      "import { sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3: exact W3 paths on the W2 release, content-gated\nimport { sfux02D1AddedApproved, sfux02D1AdminApproved } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 (N-5): exact D1 paths on the accepted base e45dd30a, content-gated\n",
      "import { sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3: exact W3 paths on the W2 release, content-gated\n",
    ],
    [
      "  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\n  const outsideD1 = outsideW3.filter((path) => !sfux02D1AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-UX02 D1 exact paths */\n  assert.deepEqual(outsideD1, [], outsideD1.join(\", \"));\n",
      "  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\n  assert.deepEqual(outsideW3, [], outsideW3.join(\", \"));\n",
    ],
    [
      " /* CE-1 exact path */\n    && !sfux02D1AddedApproved(new URL(\"../\", import.meta.url), path, CONTRACT_BASE) /* SF-UX02 D1 exact added paths */);\n  assert.deepEqual(added, [], added.join(\", \"));\n",
      " /* CE-1 exact path */);\n  assert.deepEqual(added, [], added.join(\", \"));\n",
    ]
  ],
  "scripts/s6-content-contract.mts": [
    [
      "import { sfft02W2S6Approved } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): exact W2 protected-area paths on the W1 release, content-gated\nimport { sfux02D1S6Approved } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 (N-5): exact D1 protected-area paths on the accepted base e45dd30a, content-gated\n",
      "import { sfft02W2S6Approved } from \"./sfft02-w2-approved.mts\"; // SF-FT02 W2 (R1-4): exact W2 protected-area paths on the W1 release, content-gated\n",
    ],
    [
      "    && !sfft02W2S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 W2 exact paths */\n    && !sfux02D1S6Approved(root, line, CONTRACT_BASE) /* SF-UX02 D1 exact paths */);\n",
      "    && !sfft02W2S6Approved(root, line, CONTRACT_BASE) /* SF-FT02 W2 exact paths */);\n",
    ]
  ],
  "scripts/sfft02-approved.test.mts": [
    [
      "import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\nimport { revertSfux02D1, SFUX02_D1_ENTRIES } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W3: undone first, in read()\n",
      "import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, sfft02W3AdminApproved } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
    ],
    [
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, revertSfux02D1(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"))));",
      "const read = (p: string) => revertSfft02W2(p, revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
    ],
    [
      "  // SF-UX02 D1 changes 30_checks.sql again: its SF-FT02 form is the e45dd30a content (read() undoes D1), checked as\n  // content; the D1 file on disk is never SF-FT02-approved.\n  const laterD1 = new Set(SFUX02_D1_ENTRIES.map((e) => e.path));\n  for (const e of SFFT02_S6_ENTRIES) {\n    const line = `${e.status === \"A\" ? \"??\" : \" M\"} ${e.path}`;\n    const s6 = (l: string, b: string, pin?: string) => (laterD1.has(e.path) ? sfft02S6ContentApproved(root, l, b, read(e.path), pin) : sfft02S6Approved(root, l, b, pin));\n    assert.equal(s6(line, SFFT02_PIN), true, line);\n    if (laterD1.has(e.path)) assert.equal(sfft02S6Approved(root, line, SFFT02_PIN), false, `${e.path}: the D1 content is never SF-FT02-approved`);\n    assert.equal(s6(`${e.status === \"A\" ? \" M\" : \"??\"} ${e.path}`, SFFT02_PIN), false, `${e.path} wrong status`);\n    assert.equal(s6(line, SFFT02_PIN, \"0\".repeat(40)), false, `${e.path} missing pin`);\n    if (e.status === \"M\") assert.equal(s6(line, \"0\".repeat(40)), false, `${e.path}: a contract base without the declared original is never exempt`);\n",
      "  for (const e of SFFT02_S6_ENTRIES) {\n    const line = `${e.status === \"A\" ? \"??\" : \" M\"} ${e.path}`;\n    assert.equal(sfft02S6Approved(root, line, SFFT02_PIN), true, line);\n    assert.equal(sfft02S6Approved(root, `${e.status === \"A\" ? \" M\" : \"??\"} ${e.path}`, SFFT02_PIN), false, `${e.path} wrong status`);\n    assert.equal(sfft02S6Approved(root, line, SFFT02_PIN, \"0\".repeat(40)), false, `${e.path} missing pin`);\n    if (e.status === \"M\") assert.equal(sfft02S6Approved(root, line, \"0\".repeat(40)), false, `${e.path}: a contract base without the declared original is never exempt`);\n",
    ]
  ],
  "scripts/sfft02-w2-approved.test.mts": [
    [
      "import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_CHANGED, SFFT02_W3_LIB, SFFT02_W3_PIN } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than W2: undone first, in read()\nimport { revertSfux02D1 } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than W3: undone before it, in read()\n",
      "import { revertSfft02W3, SFFT02_W3_ADMIN_ENTRIES, SFFT02_W3_CHANGED, SFFT02_W3_LIB, SFFT02_W3_PIN } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than W2: undone first, in read()\n",
    ],
    [
      "const read = (p: string) => revertSfft02W3(p, revertSfux02D1(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\")));",
      "const read = (p: string) => revertSfft02W3(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
    ]
  ],
  "scripts/sfft02-w3-approved.test.mts": [
    [
      "import { W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\nimport { revertSfux02D1 } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than W3: undone first, in read()\n",
      "import { W10UX_FOUNDATION } from \"./w10ux-approved.mts\";\n",
    ],
    [
      "const read = (p: string) => revertSfux02D1(p, readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\"));",
      "const read = (p: string) => readFileSync(join(rootPath, p), \"utf8\").replace(/\\r\\n/g, \"\\n\");",
    ]
  ],
  "scripts/sfft02-w3-mutations.mjs": [
    [
      "  // SF-UX02 D1 (N-5): the D1 filter now follows the W3 one; dropping the W3 filter feeds the D1 filter from outsideW2.\n  [\"foundation filter dropped (import kept)\", F, \"  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\\\"../\\\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\\n  const outsideD1 = outsideW3.filter(\", \"  const outsideD1 = outsideW2.filter(\", LAYER_TEST],\n",
      "  [\"foundation filter dropped (import kept)\", F, \"  const outsideW3 = outsideW2.filter((path) => !sfft02W3AdminApproved(new URL(\\\"../\\\", import.meta.url), path, CONTRACT_BASE)); /* SF-FT02 W3 exact paths */\\n  assert.deepEqual(outsideW3, [], outsideW3.join(\\\", \\\"));\\n\", \"  assert.deepEqual(outsideW2, [], outsideW2.join(\\\", \\\"));\\n\", LAYER_TEST],\n",
    ]
  ],
  "scripts/w9g3-ebook-contract.mts": [
    [
      "import { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\nimport { revertSfux02D1Foundation } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W3: undone before it\n",
      "import { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
    ],
    [
      "revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertSfux02D1Foundation(t))))))) : t; };",
      "revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(t)))))) : t; };",
    ]
  ],
  "scripts/w9lp-lc.test.mts": [
    [
      "import { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\nimport { revertSfux02D1Foundation } from \"./sfux02-d1-approved.mts\"; // SF-UX02 D1 is later than SF-FT02 W3: undone before it\n",
      "import { revertSfft02W3Foundation } from \"./sfft02-w3-approved.mts\"; // SF-FT02 W3 is later than SF-FT02 W2: undone before it\n",
    ],
    [
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertSfux02D1Foundation(read(W10UX_FOUNDATION)))))));\n",
      "test(\"CE-1: reverting the three named edits restores the foundation contract at HEAD exactly (LF and CRLF)\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(read(W10UX_FOUNDATION))))));\n",
    ],
    [
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(revertSfux02D1Foundation(read(W10UX_FOUNDATION)))))));\n",
      "test(\"CE-1 named edits fail closed: missing, doubled or altered edits are refused\", () => {\n  const now = revertFt1r1Foundation(revertInvA1Foundation(revertSfft02Foundation(revertSfft02W2Foundation(revertSfft02W3Foundation(read(W10UX_FOUNDATION))))));\n",
    ]
  ],
};

export const SFUX02_D1_CHANGED = Object.keys(SFUX02_D1_EDITS).sort();

const baseText = new Map<string, string>();
/** Undoes ONLY the N-5 edits of one script, or restores an overlapping D1 path to its e45dd30a content (only from the
 * exact approved D1 content); identity for every other path. Fails closed (throws); keeps line endings. */
export function revertSfux02D1(path: string, text: string): string {
  const crlf = text.includes("\r\n");
  const eol = (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
  if (SFUX02_D1_OVERLAP.includes(path)) {
    const e = SFUX02_D1_ENTRIES.find((x) => x.path === path);
    const c = lf(text);
    if (!e || sha256(c) !== e.approved_sha256 || gitBlob(c) !== e.approved_blob) throw new Error(`SF-UX02 D1: ${path} is not the approved D1 content`);
    if (!baseText.has(path)) baseText.set(path, lf(execFileSync("git", ["-c", "core.autocrlf=false", "show", `${SFUX02_D1_PIN}:${path}`], { cwd: fileURLToPath(ROOT), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 })));
    return eol(baseText.get(path)!);
  }
  let out = text;
  for (const [now, before] of SFUX02_D1_EDITS[path] ?? []) {
    if (out.split(eol(now)).length !== 2) throw new Error(`SF-UX02 D1: expected edit not found exactly once in ${path}`);
    out = out.replace(eol(now), () => eol(before));
  }
  return out;
}
export const revertSfux02D1Foundation = (text: string) => revertSfux02D1("scripts/public-design-foundation-contract.mts", text);
export const revertSfux02D1S6 = (text: string) => revertSfux02D1("scripts/s6-content-contract.mts", text);