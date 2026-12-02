/**
 * SF-FT02 W1 B2-INV (SF-18): which ToyyibPay transaction row a bill's verification acts on. Pure: no I/O.
 *
 * Why this exists: every row Get Bill Transactions returns for a bill carries the same BillCode, so the former
 * `transactions.find((t) => t.billCode === billcode) ?? transactions[0]` always picked the FIRST row. When a payer's
 * first attempt failed and a retry on the same bill succeeded, the failed row won: the attempt was marked failed while
 * the money was received, and the later success could only be "reconciliation required".
 *
 * Rules (reviewed design, Website §60/§61):
 *   1. only rows of this bill count (a row without a BillCode is accepted only when the provider returned none at all);
 *   2. exactly one successful row -> act on it (it must carry a transaction id and an amount, else reconcile);
 *      more than one successful row -> reconciliation_required, nothing is finalized;
 *   3. the callback refno is confirmation only: a mismatch is reported for logging, never used to pick a row;
 *   4. no success but something still pending/unknown -> pending (no change);
 *   5. unsuccessful ONLY when every row is unsuccessful. The caller logs it and leaves the attempt pending (S-1): the
 *      bill is still payable, so a retry on the same bill must still finalize normally;
 *   6. no rows -> pending (the caller keeps its existing no_matching_transaction log).
 * Amounts are compared in integer sen (ringgitStringToSen); an unparseable or different amount is never finalized.
 */
import { ringgitStringToSen, type ProviderBillTransaction } from "./toyyibpay";

export type TransactionSelection =
  | { kind: "successful"; tx: ProviderBillTransaction; refnoMismatch: boolean }
  | { kind: "pending" }
  | { kind: "unsuccessful"; rows: number }
  | { kind: "reconciliation_required"; reason: "multiple_successful" | "successful_without_reference" };

export function selectVerifiedTransaction(rows: ProviderBillTransaction[], billCode: string, refno?: string | null): TransactionSelection {
  const mine = rows.filter((t) => t.billCode === billCode || t.billCode === null);
  const successful = mine.filter((t) => t.providerStatus === "successful");
  if (successful.length > 1) return { kind: "reconciliation_required", reason: "multiple_successful" };
  if (successful.length === 1) {
    const tx = successful[0];
    if (!tx.providerTransactionId || !tx.amount) return { kind: "reconciliation_required", reason: "successful_without_reference" };
    const refnoMismatch = !!refno && tx.providerTransactionId !== refno;
    return { kind: "successful", tx, refnoMismatch };
  }
  if (mine.length > 0 && mine.every((t) => t.providerStatus === "unsuccessful")) return { kind: "unsuccessful", rows: mine.length };
  return { kind: "pending" };
}

/**
 * Provider amount (string or number, optionally with thousands separators) -> integer sen; null when it is not an
 * exact RM amount with at most 2 decimals. Never floating-point arithmetic.
 */
export function providerAmountToSen(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    raw = String(raw);
  }
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) s = s.replace(/,/g, "");
  try { return ringgitStringToSen(s); } catch { return null; }
}

/** True only when the provider-confirmed amount equals the attempt amount to the sen. */
export function amountMatchesAttempt(providerAmount: unknown, attemptAmount: unknown): boolean {
  const a = providerAmountToSen(providerAmount);
  const b = providerAmountToSen(attemptAmount);
  return a !== null && b !== null && a === b;
}
