/**
 * SF-FT02 W1 B2-INV amendment (Option A, Website §69/§70): how closed a ToyyibPay bill is, from the Inactive Bill outcome
 * and a fresh Get Bill Transactions read. Pure: no I/O.
 *
 * Why this exists: the sandbox probe (B2-SBX1 probe C) showed that ToyyibPay accepts Inactive Bill while a payment is at
 * the bank and that payment can still succeed afterwards, and that an opened-only payment page leaves a "pending" row
 * (raw status 4) that never clears. So "inactive" alone never means "closed": every flow that changes an invoice or
 * records money first asks this function, then maps the result explicitly (invoices/actions.ts).
 */
import type { InactivateBillOutcome, ProviderBillTransaction } from "./toyyibpay";

export type ClosureAssessment =
  | { kind: "stop"; reason: "not_inactive" | "provider_unreachable" | "unknown_status" }
  | { kind: "successful"; successful: number; pending: number }
  | { kind: "pending_only"; pending: number }
  | { kind: "clear" };

/**
 * Order matters (Website §70 S-3): a successful row is reported before an unknown status, so money that arrived is
 * always logged as reconciliation_required and never hidden behind a generic "try again".
 */
export function assessClosure(outcome: InactivateBillOutcome | "error", rows: ProviderBillTransaction[] | null): ClosureAssessment {
  if (outcome !== "inactivated" && outcome !== "already_inactive") return { kind: "stop", reason: "not_inactive" };
  if (rows === null) return { kind: "stop", reason: "provider_unreachable" };
  const successful = rows.filter((r) => r.providerStatus === "successful").length;
  const pending = rows.filter((r) => r.providerStatus === "pending").length;
  if (successful > 0) return { kind: "successful", successful, pending };
  if (rows.some((r) => r.providerStatus !== "pending" && r.providerStatus !== "unsuccessful")) return { kind: "stop", reason: "unknown_status" };
  if (pending > 0) return { kind: "pending_only", pending };
  return { kind: "clear" };
}
