// F-PAY-1 (P1): cancelling an invoice must first inactivate any pending ToyyibPay bill.
// Run: node --experimental-strip-types --experimental-test-module-mocks --no-warnings scripts/fpay1-cancel-invoice-toyyibpay.test.mts
// Mocks only: no network, no ToyyibPay call, no database.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";
import { mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import path from "node:path";

const loader = `export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/navigation" || specifier === "next/cache") return nextResolve(specifier + ".js", context);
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

type Rpc = { data?: unknown; error?: { message: string } | null };
const INVOICE = "11111111-1111-4111-8111-111111111111";
const ATTEMPT = "22222222-2222-4222-8222-222222222222";
const BILL = "synthbill01";

const state = {
  calls: [] as string[],
  rpcArgs: {} as Record<string, unknown[]>,
  active: { data: { has_active_attempt: false }, error: null } as Rpc,
  inactivate: async (): Promise<{ success: unknown; outcome?: string; raw: unknown }> => ({ success: true, outcome: "inactivated", raw: [{ status: "1" }] }),
  txRows: async (): Promise<{ providerStatus: string }[]> => [],
  invoice: { status: "issued", amount_paid: "0.00", opportunity_id: "opp-1", quotation_id: "qt-1" } as Record<string, unknown>,
  supersede: { data: { status: "superseded" }, error: null } as Rpc,
  cancel: { data: null, error: null } as Rpc,
  revalidated: [] as string[],
  guardFails: false,
  invoicesAdmin: true,
};

function reset() {
  state.calls = [];
  state.rpcArgs = {};
  state.active = { data: { has_active_attempt: false }, error: null };
  state.inactivate = async () => ({ success: true, outcome: "inactivated", raw: [{ status: "1" }] });
  state.txRows = async () => [];
  state.invoice = { status: "issued", amount_paid: "0.00", opportunity_id: "opp-1", quotation_id: "qt-1" };
  state.supersede = { data: { status: "superseded" }, error: null };
  state.cancel = { data: null, error: null };
  state.revalidated = [];
  state.guardFails = false;
  state.invoicesAdmin = true;
}

class Redirect extends Error { to: string; constructor(to: string) { super(`redirect:${to}`); this.to = to; } }

mock.module("next/cache.js", { namedExports: { revalidatePath: (p: string) => { state.revalidated.push(p); } } });
mock.module("next/navigation.js", { namedExports: { redirect: (to: string) => { throw new Redirect(to); } } });
mock.module(url("lib/auth/session.ts"), {
  namedExports: {
    requireRole: async (min: string) => { state.calls.push(`requireRole:${min}`); if (state.guardFails) throw new Redirect("/admin/no-access"); return { id: "admin" }; },
    requireModuleCapability: async (k: string, l: string) => { state.calls.push(`requireModuleCapability:${k}:${l}`); if (state.guardFails) throw new Redirect("/admin/no-access"); return { id: "admin", role: "admin", is_active: true, access_control_enabled: true }; },
    requireModuleAccess: async (key: string, level: string) => { state.calls.push(`requireModuleAccess:${key}:${level}`); },
    // SF-FT02 W2 R1-6 (named amendment W2-CA-FPAY1): cancelling an issued invoice needs Invoices Admin.
    hasModuleCapability: async (k: string, l: string) => { state.calls.push(`hasModuleCapability:${k}:${l}`); return state.invoicesAdmin; },
  },
});
mock.module(url("lib/payments/toyyibpay.ts"), {
  namedExports: {
    inactivateBill: async (billcode: string) => { state.calls.push(`inactivateBill:${billcode}`); return state.inactivate(); },
    getBillTransactions: async (billcode: string) => { state.calls.push(`getBillTransactions:${billcode}`); return state.txRows(); },
  },
});
mock.module(url("lib/supabase/server.ts"), {
  namedExports: {
    createSupabaseServerClient: async () => ({
      from: (table: string) => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => { state.calls.push(`select:${table}`); return { data: state.invoice, error: null }; } }) }),
      }),
      rpc: async (name: string, args: unknown) => {
        state.calls.push(`rpc:${name}`);
        (state.rpcArgs[name] ??= []).push(args);
        if (name === "get_active_toyyibpay_attempt") return state.active;
        if (name === "mark_toyyibpay_attempt_superseded") return state.supersede;
        if (name === "cancel_invoice") return state.cancel;
        if (name === "log_toyyibpay_conflict") return { data: { logged: true }, error: null };
        if (name === "record_toyyibpay_bill_inactivation") return { data: { recorded: true }, error: null }; // amendment A evidence
        throw new Error(`unexpected rpc ${name}`);
      },
    }),
  },
});

const actions = await import("../app/admin/(protected)/invoices/actions.ts");
const form = (reason = "Customer withdrew") => { const f = new FormData(); f.set("reason", reason); return f; };
const cancel = (f = form()) => actions.cancelInvoiceAction(INVOICE, {}, f);
const activeAttempt = () => { state.active = { data: { has_active_attempt: true, attempt_id: ATTEMPT, billcode: BILL }, error: null }; };
const rpcNames = () => state.calls.filter((c) => c.startsWith("rpc:") || c.startsWith("inactivateBill:") || c.startsWith("getBillTransactions:"));

test("guards run first: invoices capability (RBAC), before any read or RPC", async () => {
  reset();
  await cancel();
  assert.deepEqual(state.calls.slice(0, 1), ["requireModuleCapability:invoices:edit"]);
  reset(); state.guardFails = true;
  await assert.rejects(cancel(), Redirect);
  assert.deepEqual(state.calls, ["requireModuleCapability:invoices:edit"], "nothing after a failed guard");
});

test("no pending ToyyibPay attempt: cancels exactly as before, no provider call", async () => {
  reset();
  assert.deepEqual(await cancel(), {});
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", "rpc:cancel_invoice"]);
  assert.deepEqual(state.rpcArgs.cancel_invoice, [{ p_invoice_id: INVOICE, p_reason: "Customer withdrew" }]);
  assert.ok(state.revalidated.includes(`/admin/invoices/${INVOICE}`));
});

test("pending attempt + confirmed inactivation: inactivate, supersede, then cancel - in that order", async () => {
  reset(); activeAttempt();
  assert.deepEqual(await cancel(), {});
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", `inactivateBill:${BILL}`, `getBillTransactions:${BILL}`, "rpc:mark_toyyibpay_attempt_superseded", "rpc:cancel_invoice"]);
  assert.deepEqual(state.rpcArgs.mark_toyyibpay_attempt_superseded, [{ p_attempt_id: ATTEMPT, p_reason: "invoice_cancellation_bill_inactivated" }]);
});

for (const [label, inactivate] of [
  ["provider reports failure", async () => ({ success: false, raw: [{ status: "error" }] })],
  ["provider times out (AbortError)", async () => { const e = new Error("timeout"); e.name = "AbortError"; throw e; }],
  ["provider throws (network / credentials)", async () => { throw new Error("ToyyibPay unreachable"); }],
  ["ambiguous truthy result is not a confirmed success", async () => ({ success: "yes", raw: null })],
] as const) {
  test(`inactivation not confirmed (${label}): nothing changes, conflict logged, invoice NOT cancelled`, async () => {
    reset(); activeAttempt(); state.inactivate = inactivate as typeof state.inactivate;
    const result = await cancel();
    assert.match(result.message ?? "", /NOT cancelled/);
    assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", `inactivateBill:${BILL}`, "rpc:log_toyyibpay_conflict"]);
    assert.deepEqual(state.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: INVOICE, p_attempt_id: ATTEMPT, p_conflict_type: "in_progress" }]);
    assert.equal(state.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
    assert.equal(state.rpcArgs.cancel_invoice, undefined);
    assert.deepEqual(state.revalidated, []);
  });
}

test("retry after a failed inactivation succeeds on the next attempt (no stale state)", async () => {
  reset(); activeAttempt(); state.inactivate = async () => ({ success: false, raw: null });
  assert.match((await cancel()).message ?? "", /NOT cancelled/);
  state.calls = []; state.rpcArgs = {}; state.inactivate = async () => ({ success: true, outcome: "inactivated", raw: [{ status: "1" }] });
  assert.deepEqual(await cancel(), {});
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", `inactivateBill:${BILL}`, `getBillTransactions:${BILL}`, "rpc:mark_toyyibpay_attempt_superseded", "rpc:cancel_invoice"]);
});

test("callback race: payment completed before inactivation -> supersede refused, reconciliation logged, invoice NOT cancelled", async () => {
  reset(); activeAttempt(); state.supersede = { data: null, error: { message: "attempt_not_pending" } };
  const result = await cancel();
  assert.match(result.message ?? "", /NOT cancelled/);
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", `inactivateBill:${BILL}`, `getBillTransactions:${BILL}`, "rpc:mark_toyyibpay_attempt_superseded", "rpc:log_toyyibpay_conflict"]);
  assert.deepEqual(state.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: INVOICE, p_attempt_id: ATTEMPT, p_conflict_type: "reconciliation_required" }]);
  assert.equal(state.rpcArgs.cancel_invoice, undefined);
});

test("active-attempt check fails: no provider call, no cancel", async () => {
  reset(); state.active = { data: null, error: { message: "not_authorized" } };
  assert.match((await cancel()).message ?? "", /NOT cancelled/);
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt"]);
});

test("active attempt without a bill code or attempt id: fail closed, no provider call, no cancel", async () => {
  for (const data of [{ has_active_attempt: true, attempt_id: ATTEMPT }, { has_active_attempt: true, billcode: BILL }]) {
    reset(); state.active = { data, error: null };
    assert.match((await cancel()).message ?? "", /NOT cancelled/);
    assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt"]);
  }
});

test("cancel_invoice refuses after the bill was deactivated: plain message, no throw, page revalidated", async () => {
  reset(); activeAttempt(); state.cancel = { data: null, error: { message: "cannot_cancel_invoice_with_payments" } };
  const result = await cancel();
  assert.match(result.message ?? "", /deactivated, but the invoice could not be cancelled: An invoice that has received a payment cannot be cancelled directly\./);
  assert.ok(state.revalidated.includes(`/admin/invoices/${INVOICE}`));
});

test("cancel_invoice error without an active attempt keeps the existing message mapping", async () => {
  reset(); state.cancel = { data: null, error: { message: "already_cancelled" } };
  assert.deepEqual(await cancel(), { message: "This invoice is already cancelled." });
});

// ------------------------------------------------------------------------------------------- SF-FT02 W1 B2-INV (D5 / CAN-ORD)
for (const [label, invoice] of [
  ["paid", { status: "paid", amount_paid: "900.00" }], ["partially paid", { status: "partially_paid", amount_paid: "100.00" }],
  ["issued with a payment", { status: "issued", amount_paid: "1.00" }], ["already cancelled", { status: "cancelled", amount_paid: "0.00" }],
] as const) {
  test(`CAN-ORD: ${label} invoice is refused before any ToyyibPay step (the live link is never switched off)`, async () => {
    reset(); activeAttempt(); state.invoice = { ...invoice, opportunity_id: "opp-1", quotation_id: "qt-1" };
    const result = await cancel();
    assert.ok(result.message, "a refusal message");
    assert.deepEqual(rpcNames(), [], "no RPC, no inactivateBill, no getBillTransactions");
  });
}
test("CAN-ORD: invoice read error stops before any ToyyibPay step", async () => {
  reset(); activeAttempt(); state.invoice = null as never;
  assert.ok((await cancel()).message);
  assert.deepEqual(rpcNames(), []);
});
test("D5: already-inactive bill with no transactions is treated as closed", async () => {
  reset(); activeAttempt(); state.inactivate = async () => ({ success: false, outcome: "already_inactive", raw: null });
  assert.deepEqual(await cancel(), {});
  assert.deepEqual(state.rpcArgs.mark_toyyibpay_attempt_superseded, [{ p_attempt_id: ATTEMPT, p_reason: "invoice_cancellation_bill_inactivated" }]);
});
test("amendment A: inactive bill but ToyyibPay lists only a payment in progress -> NOT cancelled, in_progress, evidence recorded, nothing superseded", async () => {
  reset(); activeAttempt(); state.txRows = async () => [{ providerStatus: "pending" }] as never;
  assert.match((await cancel()).message ?? "", /NOT cancelled.*Super Admin can attest-close/);
  assert.deepEqual(state.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: INVOICE, p_attempt_id: ATTEMPT, p_conflict_type: "in_progress" }]);
  assert.equal(state.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
  assert.deepEqual(state.rpcArgs.record_toyyibpay_bill_inactivation, [{ p_attempt_id: ATTEMPT, p_outcome: "inactivated" }]);
  assert.equal(state.rpcArgs.cancel_invoice, undefined);
});
for (const [label, rows] of [["a successful payment", [{ providerStatus: "successful" }]],
  ["an unrecognised status", [{ providerStatus: "unknown" }]], ["a failed then successful payment", [{ providerStatus: "unsuccessful" }, { providerStatus: "successful" }]],
  ["an unrecognised status next to a successful payment (S-3)", [{ providerStatus: "unknown" }, { providerStatus: "successful" }]]] as const) {
  test(`D5: inactive bill but ToyyibPay lists ${label} -> NOT cancelled, reconciliation_required, nothing superseded`, async () => {
    reset(); activeAttempt(); state.txRows = async () => rows as never;
    assert.match((await cancel()).message ?? "", /NOT cancelled/);
    assert.deepEqual(state.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: INVOICE, p_attempt_id: ATTEMPT, p_conflict_type: "reconciliation_required" }]);
    assert.equal(state.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
    assert.equal(state.rpcArgs.cancel_invoice, undefined);
  });
}
test("D5: provider transaction check fails -> NOT cancelled (never read as 'no transactions'), nothing superseded", async () => {
  reset(); activeAttempt(); state.txRows = async () => { throw new Error("ToyyibPay unreachable"); };
  assert.match((await cancel()).message ?? "", /NOT cancelled/);
  assert.deepEqual(state.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: INVOICE, p_attempt_id: ATTEMPT, p_conflict_type: "in_progress" }]);
  assert.equal(state.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
});
test("D5: only failed rows on an inactive bill -> closed and cancelled", async () => {
  reset(); activeAttempt(); state.txRows = async () => [{ providerStatus: "unsuccessful" }];
  assert.deepEqual(await cancel(), {});
  assert.deepEqual(rpcNames().slice(-2), ["rpc:mark_toyyibpay_attempt_superseded", "rpc:cancel_invoice"]);
});

// ------------------------------------------------------------------------------------------- SF-FT02 W2 R1-6 (B6-F6)
test("R1-6: an issued invoice without Invoices Admin is refused before any ToyyibPay step or RPC", async () => {
  reset(); activeAttempt(); state.invoicesAdmin = false;
  const result = await cancel();
  assert.deepEqual(result, { message: "Only an Invoices administrator can cancel an issued invoice. Ask an Invoices administrator to cancel it." });
  assert.ok(state.calls.includes("hasModuleCapability:invoices:admin"));
  assert.deepEqual(rpcNames(), [], "no RPC, no inactivateBill, no getBillTransactions: the payment link stays live");
  assert.deepEqual(state.revalidated, []);
});
test("R1-6: an issued invoice with Invoices Admin cancels as before", async () => {
  reset(); activeAttempt();
  assert.deepEqual(await cancel(), {});
  assert.ok(state.calls.indexOf("hasModuleCapability:invoices:admin") < state.calls.indexOf("rpc:get_active_toyyibpay_attempt"), "the admin check comes before any ToyyibPay step");
  assert.deepEqual(rpcNames().slice(-1), ["rpc:cancel_invoice"]);
});
test("R1-6: a draft invoice keeps Invoices edit (no admin check)", async () => {
  reset(); state.invoicesAdmin = false; state.invoice = { status: "draft", amount_paid: "0.00", opportunity_id: "opp-1", quotation_id: "qt-1" };
  assert.deepEqual(await cancel(), {});
  assert.ok(!state.calls.includes("hasModuleCapability:invoices:admin"));
  assert.deepEqual(rpcNames(), ["rpc:get_active_toyyibpay_attempt", "rpc:cancel_invoice"]);
});
test("R1-6: the database refusal (cancel_issued_requires_admin) maps to the same fixed message", async () => {
  reset(); state.cancel = { data: null, error: { message: "cancel_issued_requires_admin" } };
  assert.deepEqual(await cancel(), { message: "Only an Invoices administrator can cancel an issued invoice. Ask an Invoices administrator to cancel it." });
});

test("invalid reason: validation error, no RPC", async () => {
  reset();
  const result = await cancel(form("x".repeat(501)));
  assert.ok(result.errors?.reason);
  assert.deepEqual(rpcNames(), []);
});

test("static: manual payment orchestration and other invoice actions are unchanged in shape", async () => {
  const src = await readFile(path.join(root, "app/admin/(protected)/invoices/actions.ts"), "utf8");
  const manual = src.slice(src.indexOf("export async function recordManualPaymentAction"), src.indexOf("export async function generateReceiptAction"));
  assert.ok(manual.indexOf("assessBillClosure(active.billcode)") > 0 && manual.indexOf("assessBillClosure(active.billcode)") < manual.indexOf('rpc("mark_toyyibpay_attempt_superseded"'));
  assert.ok(manual.indexOf('rpc("mark_toyyibpay_attempt_superseded"') < manual.indexOf('rpc("record_manual_payment"'));
  const cancelBody = src.slice(src.indexOf("export async function cancelInvoiceAction"), src.indexOf("export async function closeStalePaymentLinkAction"));
  assert.ok(cancelBody.indexOf('select("status, amount_paid') < cancelBody.indexOf('rpc("get_active_toyyibpay_attempt"'), "CAN-ORD: invoice state read before any ToyyibPay step");
  assert.ok(cancelBody.indexOf("assessBillClosure(active.billcode)") > 0 && cancelBody.indexOf("assessBillClosure(active.billcode)") < cancelBody.indexOf('rpc("mark_toyyibpay_attempt_superseded"'));
  assert.ok(cancelBody.indexOf('rpc("mark_toyyibpay_attempt_superseded"') < cancelBody.indexOf('rpc("cancel_invoice"'));
  const closer = src.slice(src.indexOf("async function assessBillClosure"), src.indexOf("async function recordInactivationEvidence"));
  assert.match(closer, /if \(outcome !== "inactivated" && outcome !== "already_inactive"\) return \{ outcome, assessment: assessClosure\(outcome, null\) \};/);
  assert.match(closer, /rows = null;/, "a failed transaction read is never read as 'no transactions'");
  assert.ok(closer.indexOf("inactivateBill(billcode)") > 0 && closer.indexOf("inactivateBill(billcode)") < closer.indexOf("getBillTransactions(billcode)"), "inactivate first, then confirm no payment");
  assert.doesNotMatch(src, /createSupabaseServiceClient/, "no service-role client in invoice actions");
});
