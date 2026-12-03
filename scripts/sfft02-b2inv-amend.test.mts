/**
 * SF-FT02 W1 B2-INV amendment tests (OWNER-CRM-B2-INV-AMEND-20261202; design B2INV_AMEND_DESIGN.md, Website §70):
 * the tiered closure assessment (A), its mapping in cancel / stale-link close / manual payment, the Super Admin attested
 * close action (B) and the Finance reconciliation list wiring (C). Mocks only: no network, no database, no ToyyibPay.
 * Run: node --experimental-transform-types --experimental-test-module-mocks --no-warnings --test scripts/sfft02-b2inv-amend.test.mts
 */
import assert from "node:assert/strict";
import { register } from "node:module";
import { mock, test } from "node:test";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";

const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only") return { url: "data:text/javascript,export default {}", shortCircuit: true };
  if (specifier === "next/server" || specifier === "next/navigation" || specifier === "next/cache") return nextResolve(specifier + ".js", context);
  try { return await nextResolve(specifier, context); } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\\.(?:c|m)?[jt]sx?$/.test(specifier)) {
      for (const ext of [".ts", ".tsx"]) { try { return await nextResolve(specifier + ext, context); } catch {} }
      return nextResolve(specifier + ".js", context);
    }
    throw error;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(loader)}`, import.meta.url);
const root = process.cwd();
const url = (rel: string) => pathToFileURL(path.join(root, rel)).href;
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

type Status = "successful" | "pending" | "unsuccessful" | "unknown";
const BILL = "synthbill02";
const tx = (providerStatus: Status) => ({ providerStatus, providerTransactionId: "TP-X", amount: "100.00", billCode: BILL, transactionTime: null, raw: {} });
const IDEM = "3f2b8c1e-5a4d-4f6b-9c2e-1d7a8b9c0e1f";

const st = {
  calls: [] as string[], rpcArgs: {} as Record<string, unknown[]>,
  inactivate: async (): Promise<{ success: boolean; outcome: string }> => ({ success: true, outcome: "already_inactive" }),
  transactions: async (): Promise<unknown[]> => [tx("pending")],
  active: { data: { has_active_attempt: true, attempt_id: "a7", billcode: BILL }, error: null } as { data: unknown; error: unknown },
  invoice: { status: "issued", amount_paid: 0, opportunity_id: null, quotation_id: null } as Record<string, unknown> | null,
  pending: { id: "a7", provider_bill_code: BILL } as Record<string, unknown> | null,
  attest: { data: { outcome: "attested_closed" }, error: null } as { data: unknown; error: unknown },
  roleFails: false, roles: [] as string[],
};
function reset() {
  st.calls = []; st.rpcArgs = {}; st.inactivate = async () => ({ success: true, outcome: "already_inactive" });
  st.transactions = async () => [tx("pending")];
  st.active = { data: { has_active_attempt: true, attempt_id: "a7", billcode: BILL }, error: null };
  st.invoice = { status: "issued", amount_paid: 0, opportunity_id: null, quotation_id: null }; st.pending = { id: "a7", provider_bill_code: BILL };
  st.attest = { data: { outcome: "attested_closed" }, error: null }; st.roleFails = false; st.roles = [];
}
const rpc = async (name: string, args: unknown) => {
  st.calls.push(`rpc:${name}`); (st.rpcArgs[name] ??= []).push(args);
  if (name === "get_active_toyyibpay_attempt") return st.active;
  if (name === "attest_close_toyyibpay_attempt") return st.attest;
  if (name === "record_manual_payment") return { data: { outcome: "recorded", payment_id: "p1", status: "paid", amount_paid: 100 }, error: null };
  return { data: { status: "superseded", logged: true, recorded: true }, error: null };
};
const from = (table: string) => {
  const filters: string[] = [];
  const q: any = {
    select: () => q, eq: (k: string, v: unknown) => { filters.push(`${k}=${v}`); return q; },
    maybeSingle: async () => {
      st.calls.push(`select:${table}`);
      if (table === "invoices") return { data: st.invoice, error: null };
      if (filters.includes("status=pending")) return { data: st.pending, error: null };
      return { data: null, error: null };
    },
  };
  return q;
};
mock.module("next/cache.js", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation.js", { namedExports: { redirect: (to: string) => { throw new Error(`redirect:${to}`); } } });
mock.module(url("lib/auth/session.ts"), { namedExports: {
  requireRole: async (role: string) => { st.roles.push(role); if (st.roleFails) throw new Error("redirect:/admin/no-access"); return { id: "u", role, is_active: true }; },
  requireModuleAccess: async () => {},
  requireModuleCapability: async (k: string, l: string) => { st.calls.push(`guard:${k}:${l}`); return { id: "u", role: "editor", is_active: true }; },
  // SF-FT02 W2 R1-6 (named amendment W2-CA-MOCK): invoices/actions.ts also imports hasModuleCapability; this actor is an Invoices Admin.
  hasModuleCapability: async () => true,
} });
mock.module(url("lib/payments/toyyibpay.ts"), { namedExports: {
  getBillTransactions: async (b: string) => { st.calls.push(`getBillTransactions:${b}`); return st.transactions(); },
  inactivateBill: async (b: string) => { st.calls.push(`inactivateBill:${b}`); return st.inactivate(); },
  ringgitStringToSen: () => 0,
} });
mock.module(url("lib/supabase/server.ts"), { namedExports: {
  createSupabaseServiceClient: () => { throw new Error("service-role client must not be used"); },
  createSupabaseServerClient: async () => ({ rpc, from }),
} });

const closure = await import(url("lib/payments/toyyibpay-closure.ts"));
const actions = await import(url("app/admin/(protected)/invoices/actions.ts"));
const rows = (...s: Status[]) => s.map((x) => tx(x));

// ---------------------------------------------------------------------------------------------------------------------
// A. assessClosure: every branch
test("assessClosure: not inactive (each non-closing outcome) -> stop:not_inactive, whatever the rows say", () => {
  for (const o of ["pending_transaction", "failed", "unknown", "error"]) assert.deepEqual(closure.assessClosure(o, rows("successful")), { kind: "stop", reason: "not_inactive" });
});
test("assessClosure: provider unreachable (rows null) -> stop:provider_unreachable", () => {
  for (const o of ["inactivated", "already_inactive"]) assert.deepEqual(closure.assessClosure(o, null), { kind: "stop", reason: "provider_unreachable" });
});
test("assessClosure: any successful row -> successful, even next to unknown / pending / failed rows (S-3)", () => {
  assert.deepEqual(closure.assessClosure("inactivated", rows("unknown", "successful")), { kind: "successful", successful: 1, pending: 0 });
  assert.deepEqual(closure.assessClosure("already_inactive", rows("unsuccessful", "pending", "successful")), { kind: "successful", successful: 1, pending: 1 });
});
test("assessClosure: unknown status without success -> stop:unknown_status (never treated as pending or clear)", () => {
  assert.deepEqual(closure.assessClosure("inactivated", rows("pending", "unknown")), { kind: "stop", reason: "unknown_status" });
});
test("assessClosure: pending only (with or without failed rows) -> pending_only; none / all failed -> clear", () => {
  assert.deepEqual(closure.assessClosure("already_inactive", rows("pending", "unsuccessful", "pending")), { kind: "pending_only", pending: 2 });
  assert.deepEqual(closure.assessClosure("inactivated", []), { kind: "clear" });
  assert.deepEqual(closure.assessClosure("inactivated", rows("unsuccessful", "unsuccessful")), { kind: "clear" });
});

// ---------------------------------------------------------------------------------------------------------------------
// A. manual payment mapping
const pay = (over: Record<string, string> = {}) => {
  const f = new FormData();
  const v = { payment_provider: "bank_transfer", amount: "100", payment_date: "2026-12-02", payment_reference: "FT123", idempotency_key: IDEM, ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  return actions.recordManualPaymentAction("i1", {}, f);
};
test("manual payment: a completed ToyyibPay payment STOPS it (MANPAY-1): reconciliation_required, nothing superseded or recorded", async () => {
  reset(); st.transactions = async () => rows("pending", "successful");
  const r = await pay({ link_opened_ack: "yes" });
  assert.match(r.message ?? "", /NOT recorded.*not charged twice/);
  assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a7", p_conflict_type: "reconciliation_required" }]);
  assert.ok(!st.calls.some((c) => /mark_toyyibpay|record_manual_payment/.test(c)));
});
for (const [label, setup] of [
  ["inactivation refused (pending_transaction)", () => { st.inactivate = async () => ({ success: false, outcome: "pending_transaction" }); }],
  ["provider unreachable", () => { st.transactions = async () => { throw new Error("down"); }; }],
] as const) {
  test(`manual payment: ${label} -> STOP, in_progress, nothing changes`, async () => {
    reset(); setup();
    const r = await pay({ link_opened_ack: "yes" });
    assert.match(r.message ?? "", /NOT recorded/);
    assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a7", p_conflict_type: "in_progress" }]);
    assert.ok(!st.calls.some((c) => /mark_toyyibpay|record_manual_payment|record_toyyibpay_bill_inactivation/.test(c)));
  });
}
test("manual payment: unknown status -> STOP with reconciliation_required (money may have arrived)", async () => {
  reset(); st.transactions = async () => rows("unknown");
  await pay({ link_opened_ack: "yes" });
  assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a7", p_conflict_type: "reconciliation_required" }]);
  assert.ok(!st.calls.some((c) => /mark_toyyibpay|record_manual_payment/.test(c)));
});
test("manual payment: pending only WITHOUT the acknowledgement -> needsLinkAck, evidence recorded, nothing superseded or recorded", async () => {
  reset();
  const r = await pay();
  assert.equal(r.needsLinkAck, true);
  assert.match(r.message ?? "", /Nothing was recorded/);
  assert.ok(!/synthbill|TP-X/.test(JSON.stringify(r)), "needsLinkAck reveals no bill data (N-2)");
  assert.deepEqual(st.rpcArgs.record_toyyibpay_bill_inactivation, [{ p_attempt_id: "a7", p_outcome: "already_inactive" }]);
  assert.ok(!st.calls.some((c) => /mark_toyyibpay|record_manual_payment/.test(c)));
});
test("manual payment: pending only with the acknowledgement but NO payment reference (cash) -> refused, nothing recorded", async () => {
  reset();
  const r = await pay({ payment_provider: "cash", payment_reference: "", link_opened_ack: "yes" });
  assert.equal(r.needsLinkAck, true);
  assert.ok(!st.calls.some((c) => /mark_toyyibpay|record_manual_payment/.test(c)));
});
test("manual payment: pending only + acknowledgement + reference -> superseded as manual_payment_open_link_acknowledged, then recorded once with the same idempotency key", async () => {
  reset();
  const r = await pay({ link_opened_ack: "yes" });
  assert.equal(r.payment?.outcome, "recorded");
  assert.deepEqual(st.rpcArgs.mark_toyyibpay_attempt_superseded, [{ p_attempt_id: "a7", p_reason: "manual_payment_open_link_acknowledged" }]);
  assert.equal((st.rpcArgs.record_manual_payment?.[0] as { p_idempotency_key: string }).p_idempotency_key, IDEM);
  assert.ok(st.calls.indexOf("rpc:mark_toyyibpay_attempt_superseded") < st.calls.indexOf("rpc:record_manual_payment"));
  assert.ok(st.calls.includes("guard:invoices:edit"));
});
test("manual payment: clear (no transactions), already_inactive accepted -> 1-arg supersede (manual_payment_recorded) and recorded", async () => {
  reset(); st.transactions = async () => [];
  const r = await pay();
  assert.equal(r.payment?.outcome, "recorded");
  assert.deepEqual(st.rpcArgs.mark_toyyibpay_attempt_superseded, [{ p_attempt_id: "a7" }]);
  assert.equal(st.rpcArgs.record_toyyibpay_bill_inactivation, undefined);
});
test("manual payment: no active link -> no ToyyibPay call at all (unchanged)", async () => {
  reset(); st.active = { data: { has_active_attempt: false }, error: null };
  await pay();
  assert.ok(!st.calls.some((c) => /inactivateBill|getBillTransactions|mark_toyyibpay/.test(c)));
});

// ---------------------------------------------------------------------------------------------------------------------
// B. Super Admin attested close
const attest = (reason = "Owner checked ToyyibPay; no payment completed.", evidence = "OWNER-NOTE-2026-12-03") => {
  const f = new FormData(); f.set("reason", reason); f.set("evidence_ref", evidence);
  return actions.attestCloseToyyibpayAttemptAction("i1", {}, f);
};
test("attested close: requires the real super_admin role (requireRole('super_admin')); a refused role changes nothing", async () => {
  reset(); st.roleFails = true;
  await assert.rejects(() => attest(), /no-access/);
  assert.deepEqual(st.roles, ["super_admin"]);
  assert.ok(!st.calls.some((c) => /inactivateBill|rpc:/.test(c)));
});
test("attested close: missing / too short reason or evidence -> field errors, no ToyyibPay call", async () => {
  for (const [r, e] of [["short", "OWNER-1"], ["A long enough reason here", ""], ["A long enough reason here", "ab"], ["          ", "OWNER-1"]]) {
    reset();
    const out = await attest(r, e);
    assert.ok(out.errors && (out.errors.reason || out.errors.evidence_ref), `${r}|${e}`);
    assert.ok(!st.calls.some((c) => /inactivateBill|rpc:/.test(c)));
  }
});
test("attested close: a completed payment -> STOP, reconciliation_required, no attestation", async () => {
  reset(); st.transactions = async () => rows("successful");
  const r = await attest();
  assert.match(r.message ?? "", /reconcile/);
  assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a7", p_conflict_type: "reconciliation_required" }]);
  assert.equal(st.rpcArgs.attest_close_toyyibpay_attempt, undefined);
});
test("attested close: provider failure / unknown status -> STOP, nothing changes", async () => {
  for (const setup of [() => { st.transactions = async () => { throw new Error("down"); }; }, () => { st.transactions = async () => rows("unknown"); }, () => { st.inactivate = async () => ({ success: false, outcome: "failed" }); }]) {
    reset(); setup();
    const r = await attest();
    assert.match(r.message ?? "", /could not be confirmed|Nothing was changed/);
    assert.equal(st.rpcArgs.attest_close_toyyibpay_attempt, undefined);
  }
});
test("attested close (S-1): a bill that was still ACTIVE is inactivated now, evidence restarts, attestation refused", async () => {
  reset(); st.inactivate = async () => ({ success: true, outcome: "inactivated" });
  const r = await attest();
  assert.match(r.message ?? "", /24 hours from now/);
  assert.deepEqual(st.rpcArgs.record_toyyibpay_bill_inactivation, [{ p_attempt_id: "a7", p_outcome: "inactivated" }]);
  assert.equal(st.rpcArgs.attest_close_toyyibpay_attempt, undefined);
});
test("attested close: already inactive + pending only -> RPC with the app-reported assessment (S-2) and the trimmed inputs", async () => {
  reset();
  const r = await attest("  Owner checked ToyyibPay; no payment completed.  ", " OWNER-NOTE-2026-12-03 ");
  assert.match(r.notice ?? "", /No payment was recorded or changed/);
  const a = st.rpcArgs.attest_close_toyyibpay_attempt?.[0] as { p_attempt_id: string; p_reason: string; p_evidence_ref: string; p_assessment: Record<string, unknown> };
  assert.equal(a.p_attempt_id, "a7");
  assert.equal(a.p_reason, "Owner checked ToyyibPay; no payment completed.");
  assert.equal(a.p_evidence_ref, "OWNER-NOTE-2026-12-03");
  assert.deepEqual({ ...a.p_assessment, assessed_at: "x" }, { kind: "pending_only", pending: 1, successful: 0, inactivation_outcome: "already_inactive", assessed_at: "x" });
  assert.ok(!st.calls.some((c) => /record_manual_payment|cancel_invoice|mark_toyyibpay/.test(c)), "no payment, cancellation or supersede outside the RPC");
});
test("attested close: database refusal is shown as a fixed message, never a raw error", async () => {
  reset(); st.attest = { data: null, error: { message: "attestation_too_early" } };
  assert.match((await attest()).message ?? "", /24 hours after ToyyibPay was first seen/);
  reset(); st.attest = { data: null, error: { message: "something internal at line 3" } };
  assert.equal((await attest()).message, "Could not complete this action.");
});
test("attested close: idempotent repeat -> 'already closed', nothing else", async () => {
  reset(); st.attest = { data: { outcome: "already_closed" }, error: null };
  assert.match((await attest()).notice ?? "", /already closed/);
});

// ---------------------------------------------------------------------------------------------------------------------
// C + static shape
test("static: the invoice page reads the reconciliation list through the RPC, never audit_logs; Super Admin form gated", () => {
  const page = read("app/admin/(protected)/invoices/[id]/page.tsx");
  assert.match(page, /rpc\("get_invoice_reconciliation_items", \{ p_invoice_id: id \}\)/);
  assert.doesNotMatch(page, /from\("audit_logs"\)/);
  assert.match(page, /reconError &&/, "a failed read is shown");
  assert.match(page, /profile\.role === "super_admin" && profile\.is_active === true/);
  const panel = read("app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx");
  assert.match(panel, /isSuperAdmin && latestToyyibpayAttempt\?\.status === "pending" && attestEvidenceAt/);
  assert.match(panel, /paymentState\.needsLinkAck && \(/);
});
test("static: every flow goes through assessBillClosure; no flow keeps the old 'inactivated means safe' shortcut", () => {
  const src = read("app/admin/(protected)/invoices/actions.ts");
  assert.doesNotMatch(src, /confirmBillClosed|inactivateSucceeded|result\.success/);
  for (const fn of ["recordManualPaymentAction", "cancelInvoiceAction", "closeStalePaymentLinkAction", "attestCloseToyyibpayAttemptAction"]) {
    const at = src.indexOf(`export async function ${fn}`);
    const body = src.slice(at, src.indexOf("\nexport async function", at + 10) === -1 ? undefined : src.indexOf("\nexport async function", at + 10));
    assert.match(body, /assessBillClosure\(/, fn);
  }
  assert.doesNotMatch(src, /createSupabaseServiceClient/);
});
