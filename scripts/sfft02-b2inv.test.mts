/**
 * SF-FT02 W1 B2-INV tests (OWNER-CRM-B2-INV-LOCAL-20261202): transaction selection (SF-18), amount check in sen (D2),
 * the invoice callback (NE-B2-1) end to end with mocks, the stale-link close action (SF-19, S-A, D4), N-8 and the
 * cancelled-invoice payment-path UI (I-4). Mocks only: no network, no database, no ToyyibPay.
 * Run: node --experimental-transform-types --experimental-test-module-mocks --no-warnings --test scripts/sfft02-b2inv.test.mts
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

type Tx = { providerStatus: "successful" | "pending" | "unsuccessful" | "unknown"; providerTransactionId: string | null; amount: string | null; billCode: string | null; transactionTime: string | null; raw: unknown };
const BILL = "synthbill01";
const tx = (over: Partial<Tx> = {}): Tx => ({ providerStatus: "successful", providerTransactionId: "TP-OK", amount: "1800.00", billCode: BILL, transactionTime: null, raw: {}, ...over });

// ---------------------------------------------------------------------------------------------------------------------
// Shared mocks (one module graph for the whole file)
const sen = (v: string) => { const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim()); if (!m) throw new Error(`bad amount ${v}`); return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")); };
const st = {
  calls: [] as string[], rpcArgs: {} as Record<string, unknown[]>,
  hashOk: true, transactions: async (): Promise<Tx[]> => [tx()],
  attempt: { data: { id: "a1", invoice_id: "i1", provider_bill_code: BILL, status: "pending", amount: "1800.00" }, error: null } as { data: unknown; error: unknown },
  invoice: { status: "cancelled", opportunity_id: null, quotation_id: null } as Record<string, unknown> | null,
  pending: { id: "a9", provider_bill_code: BILL } as Record<string, unknown> | null,
  inactivate: async (): Promise<{ success: boolean; outcome: string }> => ({ success: true, outcome: "inactivated" }),
  supersede: { data: { status: "superseded" }, error: null } as { data: unknown; error: unknown },
  guardLevel: "" as string, guardFails: false,
  active: { data: { has_active_attempt: false }, error: null } as { data: unknown; error: unknown },
};
function reset() {
  st.calls = []; st.rpcArgs = {}; st.hashOk = true; st.transactions = async () => [tx()];
  st.attempt = { data: { id: "a1", invoice_id: "i1", provider_bill_code: BILL, status: "pending", amount: "1800.00" }, error: null };
  st.invoice = { status: "cancelled", opportunity_id: null, quotation_id: null }; st.pending = { id: "a9", provider_bill_code: BILL };
  st.inactivate = async () => ({ success: true, outcome: "inactivated" }); st.supersede = { data: { status: "superseded" }, error: null };
  st.guardLevel = ""; st.guardFails = false; st.active = { data: { has_active_attempt: false }, error: null };
}
const rpc = async (name: string, args: unknown) => {
  st.calls.push(`rpc:${name}`); (st.rpcArgs[name] ??= []).push(args);
  if (name === "mark_toyyibpay_attempt_superseded") return st.supersede;
  if (name === "get_active_toyyibpay_attempt") return st.active;
  return { data: { outcome: "finalized", logged: true }, error: null };
};
// A chain that resolves maybeSingle() by table: invoice_payments -> callback attempt or pending-link lookup.
const from = (table: string) => {
  const filters: string[] = [];
  const q: any = {
    select: () => q, eq: (k: string, v: unknown) => { filters.push(`${k}=${v}`); return q; },
    maybeSingle: async () => {
      st.calls.push(`select:${table}`);
      if (table === "invoices") return { data: st.invoice, error: null };
      if (filters.includes("status=pending") && filters.some((f) => f.startsWith("invoice_id="))) return { data: st.pending, error: null };
      return st.attempt;
    },
  };
  return q;
};
mock.module("next/cache.js", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation.js", { namedExports: { redirect: (to: string) => { throw new Error(`redirect:${to}`); } } });
mock.module(url("lib/auth/session.ts"), { namedExports: {
  requireRole: async () => ({ id: "u" }), requireModuleAccess: async () => {},
  requireModuleCapability: async (k: string, l: string) => { st.calls.push(`guard:${k}:${l}`); st.guardLevel = l; if (st.guardFails) throw new Error("redirect:/admin/no-access"); return { id: "u", role: "admin", is_active: true }; },
  // SF-FT02 W2 R1-6 (named amendment W2-CA-MOCK): invoices/actions.ts also imports hasModuleCapability; this actor is an Invoices Admin.
  hasModuleCapability: async () => true,
} });
mock.module(url("lib/payments/toyyibpay.ts"), { namedExports: {
  verifyCallbackHash: () => st.hashOk,
  getBillTransactions: async (b: string) => { st.calls.push(`getBillTransactions:${b}`); return st.transactions(); },
  parseToyyibpayTransactionDate: () => null,
  inactivateBill: async (b: string) => { st.calls.push(`inactivateBill:${b}`); return st.inactivate(); },
  createBill: async () => { st.calls.push("createBill"); throw new Error("createBill must not be called"); },
  ringgitStringToSen: sen,
} });
mock.module(url("lib/supabase/server.ts"), { namedExports: {
  createSupabaseServiceClient: () => ({ rpc, from }),
  createSupabaseServerClient: async () => ({ rpc, from }),
} });
mock.module(url("lib/preview-isolation.ts"), { namedExports: { blockedCallbackBody: () => ({}), isPreviewIsolationError: () => false } });
mock.module(url("lib/site-origin.ts"), { namedExports: { canonicalSiteOrigin: () => "https://example.test" } });

const sel = await import(url("lib/payments/toyyibpay-transaction-select.ts"));
const callback = await import(url("app/api/payments/toyyibpay/callback/route.ts"));
const invoiceActions = await import(url("app/admin/(protected)/invoices/actions.ts"));
const toyyibpayActions = await import(url("app/admin/(protected)/invoices/toyyibpayActions.ts"));

// ---------------------------------------------------------------------------------------------------------------------
// 1. Selection (SF-18)
test("selection: the one successful row wins wherever it is; first-row position never decides", () => {
  assert.deepEqual(sel.selectVerifiedTransaction([tx({ providerStatus: "unsuccessful", providerTransactionId: "F1" }), tx({ providerTransactionId: "OK2" })], BILL).tx?.providerTransactionId, "OK2");
  assert.equal(sel.selectVerifiedTransaction([tx({ providerStatus: "pending" }), tx({ providerTransactionId: "OK2" })], BILL).kind, "successful");
  assert.equal(sel.selectVerifiedTransaction([tx({ providerTransactionId: "OK1" }), tx({ providerStatus: "unsuccessful" })], BILL).kind, "successful");
});
test("selection: two successful rows -> reconciliation_required; success without reference/amount -> reconciliation_required", () => {
  assert.deepEqual(sel.selectVerifiedTransaction([tx({ providerTransactionId: "A" }), tx({ providerTransactionId: "B" })], BILL), { kind: "reconciliation_required", reason: "multiple_successful" });
  assert.equal(sel.selectVerifiedTransaction([tx({ providerTransactionId: null })], BILL).kind, "reconciliation_required");
  assert.equal(sel.selectVerifiedTransaction([tx({ amount: null })], BILL).kind, "reconciliation_required");
});
test("selection: unsuccessful only when EVERY row is unsuccessful; pending/unknown/empty -> pending", () => {
  assert.deepEqual(sel.selectVerifiedTransaction([tx({ providerStatus: "unsuccessful" }), tx({ providerStatus: "unsuccessful" })], BILL), { kind: "unsuccessful", rows: 2 });
  assert.equal(sel.selectVerifiedTransaction([tx({ providerStatus: "unsuccessful" }), tx({ providerStatus: "pending" })], BILL).kind, "pending");
  assert.equal(sel.selectVerifiedTransaction([tx({ providerStatus: "unsuccessful" }), tx({ providerStatus: "unknown" })], BILL).kind, "pending");
  assert.equal(sel.selectVerifiedTransaction([], BILL).kind, "pending");
});
test("selection: rows of another bill are ignored; a row without a BillCode counts (provider omitted the field)", () => {
  assert.equal(sel.selectVerifiedTransaction([tx({ billCode: "other" })], BILL).kind, "pending");
  assert.equal(sel.selectVerifiedTransaction([tx({ billCode: null })], BILL).kind, "successful");
});
test("selection: refno is confirmation only (mismatch reported, never used to pick)", () => {
  const s = sel.selectVerifiedTransaction([tx({ providerTransactionId: "OK" })], BILL, "OTHER");
  assert.equal(s.kind, "successful"); assert.equal(s.refnoMismatch, true);
  assert.equal(sel.selectVerifiedTransaction([tx({ providerTransactionId: "OK" })], BILL, "OK").refnoMismatch, false);
});

// 2. Amount in sen (D2)
test("amount: string/number forms equal to the sen; one sen apart or malformed never matches", () => {
  for (const a of ["1800", "1800.00", "1800.0", 1800, "1,800.00", " 1800.00 "]) assert.equal(sel.amountMatchesAttempt(a, "1800.00"), true, String(a));
  for (const a of ["1800.01", "1799.99", 1800.01, "1.800,00", "18,00.00", "1800.001", "-1800", "", null, undefined, "abc", Number.NaN]) assert.equal(sel.amountMatchesAttempt(a, "1800.00"), false, String(a));
  assert.equal(sel.providerAmountToSen("0.01"), 1);
});

// 3. Callback (NE-B2-1)
const post = (fields: Record<string, string>) => callback.POST(new Request("https://crm.invalid/api/payments/toyyibpay/callback", {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(),
}) as never);
const CB = { status: "1", billcode: BILL, order_id: "a1", refno: "TP-OK", hash: "h" };
const events = () => (st.rpcArgs.log_toyyibpay_callback_event ?? []).map((a) => (a as { p_event_type: string }).p_event_type);

test("callback: failed then successful on the same bill -> finalized on the successful row, never marked failed", async () => {
  reset(); st.transactions = async () => [tx({ providerStatus: "unsuccessful", providerTransactionId: "F1" }), tx({ providerTransactionId: "TP-OK" })];
  const res = await post(CB);
  assert.equal(await res.text(), "OK");
  assert.equal((st.rpcArgs.finalize_toyyibpay_payment_from_callback?.[0] as Record<string, unknown>)?.p_provider_transaction_id, "TP-OK");
  assert.equal(st.rpcArgs.mark_toyyibpay_attempt_failed_from_callback, undefined);
});
test("callback (S-1): every row unsuccessful -> provider_unsuccessful logged, attempt left pending, mark_failed NOT called", async () => {
  reset(); st.transactions = async () => [tx({ providerStatus: "unsuccessful" })];
  await post({ ...CB, status: "3" });
  assert.deepEqual(events(), ["provider_unsuccessful"]);
  assert.equal(st.rpcArgs.mark_toyyibpay_attempt_failed_from_callback, undefined);
  assert.equal(st.rpcArgs.finalize_toyyibpay_payment_from_callback, undefined);
});
test("callback: two successful rows -> multiple_successful logged, nothing finalized", async () => {
  reset(); st.transactions = async () => [tx({ providerTransactionId: "A" }), tx({ providerTransactionId: "B" })];
  await post(CB);
  assert.deepEqual(events(), ["multiple_successful"]);
  assert.equal(st.rpcArgs.finalize_toyyibpay_payment_from_callback, undefined);
});
test("callback (D2): provider amount differs from the attempt by one sen -> amount_mismatch, nothing finalized", async () => {
  reset(); st.transactions = async () => [tx({ amount: "1800.01" })];
  await post(CB);
  assert.deepEqual(events(), ["amount_mismatch"]);
  assert.equal(st.rpcArgs.finalize_toyyibpay_payment_from_callback, undefined);
});
test("callback: refno mismatch is logged as evidence; the verified row still decides", async () => {
  reset();
  await post({ ...CB, refno: "SOMETHING-ELSE" });
  assert.deepEqual(events(), ["refno_mismatch"]);
  assert.equal(st.rpcArgs.finalize_toyyibpay_payment_from_callback?.length, 1);
});
test("callback: no transactions -> no_matching_transaction (kept, N-5); provider error -> verification_failed; nothing changed", async () => {
  reset(); st.transactions = async () => [];
  await post(CB);
  assert.deepEqual(events(), ["no_matching_transaction"]);
  reset(); st.transactions = async () => { throw new Error("down"); };
  await post(CB);
  assert.deepEqual(events(), ["verification_failed"]);
  assert.equal(st.rpcArgs.finalize_toyyibpay_payment_from_callback, undefined);
});
test("callback: invalid hash still stops before any provider call (unchanged)", async () => {
  reset(); st.hashOk = false;
  await post(CB);
  assert.deepEqual(events(), ["invalid_hash"]);
  assert.ok(!st.calls.some((c) => c.startsWith("getBillTransactions")));
});

// 4. Close stale payment link (SF-19, S-A, D4)
const closeStale = () => invoiceActions.closeStalePaymentLinkAction("i1", {}, new FormData());
test("close stale: guard is Invoices ADMIN (S-A), first", async () => {
  reset(); st.guardFails = true;
  await assert.rejects(closeStale(), /no-access/);
  assert.deepEqual(st.calls, ["guard:invoices:admin"]);
});
test("close stale: only a cancelled invoice with an open link; nothing else is touched", async () => {
  reset(); st.invoice = { status: "issued", opportunity_id: null, quotation_id: null };
  assert.match((await closeStale()).message ?? "", /cancelled invoice/);
  reset(); st.pending = null;
  assert.match((await closeStale()).message ?? "", /no open ToyyibPay payment link/);
  assert.ok(!st.calls.some((c) => c.startsWith("inactivateBill") || c.startsWith("rpc:mark_toyyibpay")));
});
test("close stale (D4): provider transaction check fails -> STOP, in_progress conflict, nothing superseded", async () => {
  reset(); st.transactions = async () => { throw new Error("unreachable"); };
  assert.match((await closeStale()).message ?? "", /Nothing was changed/);
  assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a9", p_conflict_type: "in_progress" }]);
  assert.equal(st.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
});
test("close stale (amendment A): ToyyibPay lists only a pending payment -> STOP, in_progress, inactivation evidence recorded, nothing superseded", async () => {
  reset(); st.transactions = async () => [tx({ providerStatus: "pending" })] as Tx[];
  assert.match((await closeStale()).message ?? "", /Super Admin can attest-close/);
  assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a9", p_conflict_type: "in_progress" }]);
  assert.deepEqual(st.rpcArgs.record_toyyibpay_bill_inactivation, [{ p_attempt_id: "a9", p_outcome: "inactivated" }]);
  assert.equal(st.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
});
for (const [label, rows] of [["a successful payment", [tx()]], ["an unknown status", [tx({ providerStatus: "unknown" })]]] as const) {
  test(`close stale (D4): ToyyibPay lists ${label} -> STOP, reconciliation_required, nothing superseded`, async () => {
    reset(); st.transactions = async () => rows as Tx[];
    assert.match((await closeStale()).message ?? "", /manual reconciliation/);
    assert.deepEqual(st.rpcArgs.log_toyyibpay_conflict, [{ p_invoice_id: "i1", p_attempt_id: "a9", p_conflict_type: "reconciliation_required" }]);
    assert.equal(st.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
  });
}
for (const outcome of ["pending_transaction", "failed", "unknown"]) {
  test(`close stale (D4): inactivation ${outcome} -> STOP, nothing superseded, no transaction check`, async () => {
    reset(); st.inactivate = async () => ({ success: false, outcome });
    assert.match((await closeStale()).message ?? "", /did not confirm/);
    assert.ok(!st.calls.some((c) => c.startsWith("getBillTransactions")));
    assert.equal(st.rpcArgs.mark_toyyibpay_attempt_superseded, undefined);
  });
}
for (const outcome of ["inactivated", "already_inactive"]) {
  test(`close stale: ${outcome} + no transactions -> superseded with invoice_cancelled_bill_inactive; nothing recorded or refunded`, async () => {
    reset(); st.inactivate = async () => ({ success: outcome === "inactivated", outcome }); st.transactions = async () => [];
    const r = await closeStale();
    assert.match(r.notice ?? "", /No payment was recorded or changed/);
    assert.deepEqual(st.rpcArgs.mark_toyyibpay_attempt_superseded, [{ p_attempt_id: "a9", p_reason: "invoice_cancelled_bill_inactive" }]);
    assert.ok(!st.calls.some((c) => /record_manual_payment|finalize|refund|cancel_invoice/.test(c)));
  });
}

// 5. N-8: an open (pending) link is reused, never a second bill
test("N-8: generating a link while one is pending reuses it and never creates a second bill", async () => {
  reset(); st.active = { data: { has_active_attempt: true, attempt_id: "a1", billcode: BILL, payment_url: "https://dev.toyyibpay.com/x", amount: "1800.00" }, error: null };
  st.invoice = { id: "i1", invoice_no: "INV-X", status: "issued", balance_due: "1800.00", billing_name: "x", billing_email: null, billing_phone: null };
  const r = await toyyibpayActions.generateToyyibpayPaymentLinkAction("i1", {}, new FormData());
  assert.ok(!st.calls.includes("createBill"), "no second bill");
  assert.ok(r.reused === true || /reconcil|balance/i.test(r.message ?? ""), JSON.stringify(r));
});

// 6. Cancelled-invoice payment path (I-4) and S-A wiring, static
test("I-4: a cancelled invoice never shows or shares a payment link; the close action is Invoices-Admin only", () => {
  const page = read("app/admin/(protected)/invoices/[id]/page.tsx");
  assert.match(page, /p\.status === "pending" && p\.payment_url && !invoiceCancelled &&/);
  assert.match(page, /const canAdminInvoices = isCapabilityRoleEligible\(profile\) && \(await hasModuleAccess\("invoices", "admin"\)\);/);
  const panel = read("app/admin/(protected)/invoices/[id]/InvoiceActionsPanel.tsx");
  assert.match(panel, /\{\(status === "issued" \|\| status === "partially_paid"\) && toyyibpayEnabled && \(/, "the ToyyibPay link card exists only for payable invoices");
  const cancelled = panel.slice(panel.indexOf('{status === "cancelled" && ('));
  assert.ok(cancelled.indexOf("canAdminInvoices ?") > 0 && cancelled.indexOf("closeStaleAction") > cancelled.indexOf("canAdminInvoices ?"));
  assert.doesNotMatch(cancelled.slice(0, cancelled.indexOf("</Card>")), /payment_url/, "no link shown on the cancelled card");
});
