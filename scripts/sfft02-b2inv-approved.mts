/**
 * SF-FT02 W1 B2-INV (OWNER-CRM-B2-INV-LOCAL-20261202; Website §61 N-B2a, §65): the exact, named edits to the two
 * payment files that the public-registration kill switch (K8) and the public-first launch contract (PAYMENT_AT_BASE)
 * pin to their release base:
 *   NE-B2-1 app/api/payments/toyyibpay/callback/route.ts: verify against the one successful transaction row (never the
 *           first row), require the provider amount to equal the attempt amount in sen, and leave an attempt pending
 *           (logged) when every row is unsuccessful instead of marking it failed while its bill is still payable (S-1).
 *   NE-B2-2 app/admin/(protected)/invoices/toyyibpayActions.ts: the same rules for the admin "Refresh Payment Status".
 * revertSfft02B2inv(path, text) undoes ONLY these edits and fails closed when an edit is absent, duplicated or altered,
 * or when the pre-edit text is still present, so both contracts keep proving that nothing else in these files moved.
 * revertSfft02B2invInBase() applies the same revert to a base that already contains the edits (after they land on
 * main) and leaves an older base untouched. lib/payments/toyyibpay.ts and the three public-registration routes are NOT
 * edited (B2-REG stays with the Website). Same pattern as scripts/toyyibpay-inactivebill-approved.mts (NE-1).
 */
const EDITS: Record<string, [string, string][]> = {
  "app/admin/(protected)/invoices/toyyibpayActions.ts": [
    [
      "import { canonicalSiteOrigin } from \"../../../../lib/site-origin\";\nimport { amountMatchesAttempt, selectVerifiedTransaction } from \"../../../../lib/payments/toyyibpay-transaction-select\";\nimport {\n  attemptNotPendingResult,\n",
      "import { canonicalSiteOrigin } from \"../../../../lib/site-origin\";\nimport {\n  attemptNotPendingResult,\n",
    ],
    [
      "    .select(\"id, invoice_id, status, provider_bill_code, amount\")\n    .eq(\"id\", attemptId)\n",
      "    .select(\"id, invoice_id, status, provider_bill_code\")\n    .eq(\"id\", attemptId)\n",
    ],
    [
      "  // SF-18 (SF-FT02 W1 B2-INV): the same row selection as the callback; never the first row by position.\n  const selection = selectVerifiedTransaction(transactions, attempt.provider_bill_code);\n  if (selection.kind === \"pending\") {\n    revalidatePath(`/admin/invoices/${attempt.invoice_id}`);\n    return transactions.some((t) => t.providerStatus === \"unknown\") ? providerUnknownResult() : providerPendingResult();\n  }\n  if (selection.kind === \"reconciliation_required\") {\n    if (selection.reason === \"multiple_successful\") {\n      return { tone: \"warning\", message: \"ToyyibPay reports more than one successful payment for this bill. Nothing was changed — this needs manual reconciliation; do not record a manual payment.\" };\n    }\n    return { tone: \"warning\", message: \"ToyyibPay reports this payment as successful but did not return a transaction reference. Nothing was changed — please try again shortly.\" };\n  }\n\n  const service = createSupabaseServiceClient();\n  let result: ToyyibpayRefreshState;\n\n  if (selection.kind === \"unsuccessful\") {\n    // S-1: the bill is still payable, so the attempt stays pending and a retry on the same link still settles. Logged.\n    const { error: logError } = await service.rpc(\"log_toyyibpay_callback_event\", {\n      p_attempt_id: attempt.id,\n      p_event_type: \"provider_unsuccessful\",\n      p_detail: { billcode: attempt.provider_bill_code, rows: selection.rows, source: \"admin_refresh\" },\n    });\n    if (logError) console.error(\"[toyyibpay-refresh] provider_unsuccessful log failed\", { attemptId: attempt.id, code: logError.code });\n    revalidatePath(`/admin/invoices/${attempt.invoice_id}`);\n    return { tone: \"info\", message: \"The last ToyyibPay attempt was unsuccessful. The payment link is still active and the customer can try again; nothing was changed.\" };\n  }\n\n  {\n    const tx = selection.tx;\n    if (!amountMatchesAttempt(tx.amount, attempt.amount)) {\n      const { error: logError } = await service.rpc(\"log_toyyibpay_callback_event\", {\n        p_attempt_id: attempt.id,\n        p_event_type: \"amount_mismatch\",\n        p_detail: { billcode: attempt.provider_bill_code, reason: \"reconciliation_required\", source: \"admin_refresh\" },\n      });\n      if (logError) console.error(\"[toyyibpay-refresh] amount_mismatch log failed\", { attemptId: attempt.id, code: logError.code });\n      revalidatePath(`/admin/invoices/${attempt.invoice_id}`);\n      return { tone: \"warning\", message: \"ToyyibPay confirms a payment whose amount does not match this payment link. Nothing was changed — this needs manual reconciliation; do not record a manual payment.\" };\n    }\n",
      "  const tx = transactions.find((t) => t.billCode === attempt.provider_bill_code) ?? transactions[0];\n  if (!tx || tx.providerStatus === \"pending\") {\n    revalidatePath(`/admin/invoices/${attempt.invoice_id}`);\n    return providerPendingResult();\n  }\n  if (tx.providerStatus !== \"successful\" && tx.providerStatus !== \"unsuccessful\") {\n    revalidatePath(`/admin/invoices/${attempt.invoice_id}`);\n    return providerUnknownResult();\n  }\n\n  const service = createSupabaseServiceClient();\n  let result: ToyyibpayRefreshState;\n\n  if (tx.providerStatus === \"successful\") {\n    if (!tx.providerTransactionId || !tx.amount) {\n      return { tone: \"warning\", message: \"ToyyibPay reports this payment as successful but did not return a transaction reference. Nothing was changed — please try again shortly.\" };\n    }\n",
    ],
    [
      "    result = finalizeOutcomeResult(finalizeData, tx.amount);\n  }\n",
      "    result = finalizeOutcomeResult(finalizeData, tx.amount);\n  } else {\n    const { data: markFailedData, error: markFailedError } = await service.rpc(\"mark_toyyibpay_attempt_failed_from_callback\", {\n      p_attempt_id: attempt.id,\n      p_billcode: attempt.provider_bill_code,\n      p_callback_received_at: null,\n      p_reason: \"confirmed unsuccessful via admin-triggered status refresh\",\n    });\n    if (markFailedError) return rpcErrorResult(markFailedError, \"Could not update this payment's status. Reload the page to check its latest status before trying again.\");\n    result = markFailedOutcomeResult(markFailedData);\n  }\n",
    ],
    [
      "  finalizeOutcomeResult,\n  providerPendingResult,\n",
      "  finalizeOutcomeResult,\n  markFailedOutcomeResult,\n  providerPendingResult,\n",
    ],
  ],
  "app/api/payments/toyyibpay/callback/route.ts": [
    [
      "import { verifyCallbackHash, getBillTransactions, parseToyyibpayTransactionDate } from \"../../../../../lib/payments/toyyibpay\";\nimport { amountMatchesAttempt, selectVerifiedTransaction } from \"../../../../../lib/payments/toyyibpay-transaction-select\";\nimport { createSupabaseServiceClient } from \"../../../../../lib/supabase/server\";\n",
      "import { verifyCallbackHash, getBillTransactions, parseToyyibpayTransactionDate } from \"../../../../../lib/payments/toyyibpay\";\nimport { createSupabaseServiceClient } from \"../../../../../lib/supabase/server\";\n",
    ],
    [
      "  eventType: \"invalid_hash\" | \"missing_fields\" | \"unknown_billcode_or_order_id\" | \"billcode_mismatch\" | \"verification_failed\" | \"no_matching_transaction\"\n    | \"provider_unsuccessful\" | \"amount_mismatch\" | \"multiple_successful\" | \"refno_mismatch\",\n",
      "  eventType: \"invalid_hash\" | \"missing_fields\" | \"unknown_billcode_or_order_id\" | \"billcode_mismatch\" | \"verification_failed\" | \"no_matching_transaction\",\n",
    ],
    [
      "    .select(\"id, invoice_id, provider_bill_code, status, amount\")\n    .eq(\"id\", fields.orderId)\n",
      "    .select(\"id, invoice_id, provider_bill_code, status\")\n    .eq(\"id\", fields.orderId)\n",
    ],
    [
      "  // SF-18 (SF-FT02 W1 B2-INV): act on the one successful row, wherever it is; never on the first row by position.\n  if (transactions.length === 0) {\n    await logCallbackEvent(supabase, attempt.id, \"no_matching_transaction\", { billcode: fields.billcode });\n    return genericResponse();\n  }\n  const selection = selectVerifiedTransaction(transactions, fields.billcode, fields.refno);\n  if (selection.kind === \"reconciliation_required\") {\n    if (selection.reason === \"multiple_successful\") {\n      await logCallbackEvent(supabase, attempt.id, \"multiple_successful\", { billcode: fields.billcode, reason: \"reconciliation_required\" });\n    } else {\n      await logCallbackEvent(supabase, attempt.id, \"verification_failed\", {\n        billcode: fields.billcode,\n        reason: \"successful status but missing transaction id or amount\",\n      });\n    }\n    return genericResponse();\n  }\n\n  if (selection.kind === \"successful\") {\n    const tx = selection.tx;\n    if (selection.refnoMismatch) {\n      await logCallbackEvent(supabase, attempt.id, \"refno_mismatch\", { billcode: fields.billcode });\n    }\n    // The provider-confirmed amount must equal this attempt's amount to the sen; otherwise nothing is finalized and the\n    // attempt is listed for reconciliation (money may have been received).\n    if (!amountMatchesAttempt(tx.amount, attempt.amount)) {\n      await logCallbackEvent(supabase, attempt.id, \"amount_mismatch\", { billcode: fields.billcode, reason: \"reconciliation_required\" });\n      return genericResponse();\n    }\n",
      "  const tx = transactions.find((t) => t.billCode === fields.billcode) ?? transactions[0];\n  if (!tx) {\n    await logCallbackEvent(supabase, attempt.id, \"no_matching_transaction\", { billcode: fields.billcode });\n    return genericResponse();\n  }\n\n  if (tx.providerStatus === \"successful\") {\n    if (!tx.providerTransactionId || !tx.amount) {\n      await logCallbackEvent(supabase, attempt.id, \"verification_failed\", {\n        billcode: fields.billcode,\n        reason: \"successful status but missing transaction id or amount\",\n      });\n      return genericResponse();\n    }\n",
    ],
    [
      "  if (selection.kind === \"unsuccessful\") {\n    // S-1: an unsuccessful payment leaves the bill payable, so the attempt stays pending (a retry on the same bill must\n    // still finalize). Only a staff action that first inactivates the bill may close it. Logged, never marked failed.\n    await logCallbackEvent(supabase, attempt.id, \"provider_unsuccessful\", { billcode: fields.billcode, rows: selection.rows });\n    return genericResponse();\n  }\n",
      "  if (tx.providerStatus === \"unsuccessful\") {\n    const { error: markFailedError } = await supabase.rpc(\"mark_toyyibpay_attempt_failed_from_callback\", {\n      p_attempt_id: attempt.id,\n      p_billcode: fields.billcode,\n      p_callback_received_at: callbackReceivedAt,\n      p_reason: fields.reason ?? \"provider reported unsuccessful\",\n    });\n    if (markFailedError) {\n      console.error(\"[toyyibpay-callback] mark_toyyibpay_attempt_failed_from_callback failed\", { attemptId: attempt.id, message: markFailedError.message });\n      await logCallbackEvent(supabase, attempt.id, \"verification_failed\", {\n        billcode: fields.billcode,\n        reason: \"mark_failed_rpc_error\",\n      });\n    }\n    return genericResponse();\n  }\n",
    ],
  ],
};

export const SFFT02_B2INV_CHANGED = Object.keys(EDITS).sort();

function occurrences(text: string, part: string): number {
  let count = 0;
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + part.length)) count += 1;
  return count;
}

function eolFor(text: string): (s: string) => string {
  const crlf = text.includes("\r\n");
  return (s: string) => (crlf ? s.replace(/\r?\n/g, "\r\n") : s);
}

/** Undo the named edits. Throws unless every approved text is present exactly once and its old text is absent. */
export function revertSfft02B2inv(path: string, text: string): string {
  const eol = eolFor(text);
  let out = text;
  for (const [now, before] of EDITS[path] ?? []) {
    const from = eol(now);
    const to = eol(before);
    const seen = occurrences(out, from);
    if (seen !== 1) throw new Error(`sfft02-b2inv: expected the approved edit exactly once in ${path}, found ${seen}`);
    if (occurrences(out, to) !== 0) throw new Error(`sfft02-b2inv: the pre-edit text is still present in ${path}`);
    out = out.replace(from, () => to);
  }
  return out;
}

/** For a comparison base: revert when the base already carries the edits (post-merge), keep an older base as it is. */
export function revertSfft02B2invInBase(path: string, text: string): string {
  const eol = eolFor(text);
  const pairs = EDITS[path] ?? [];
  if (pairs.every(([now]) => occurrences(text, eol(now)) === 0)) {
    for (const [, before] of pairs) {
      if (occurrences(text, eol(before)) !== 1) throw new Error(`sfft02-b2inv: base of ${path} is neither the pre-edit nor the approved version`);
    }
    return text;
  }
  return revertSfft02B2inv(path, text);
}
