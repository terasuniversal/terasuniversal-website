import type { SupabaseClient } from "@supabase/supabase-js";
import { quotationRpcErrorMessage } from "./quotation-rpc-errors.js";

/**
 * Creates a revision of a sent, rejected or expired quotation.
 *
 * SF-FT02 W2-M1: one call to create_quotation_revision(), which in a single database
 * transaction writes the new draft and copies its line items and every stored snapshot
 * (SST, tax, customer, training details), then supersedes the original, records the
 * timeline entry and the audit event. Any failure rolls all of it back, so the original
 * is either superseded with a complete successor or left exactly as it was.
 *
 * The request id comes from the rendered form, so a double submit or a retry after a
 * lost response returns the same revision instead of creating a second one.
 */

export type QuotationRevisionResult =
  | { ok: true; revisionId: string; opportunityId: string | null }
  | { ok: false; message: string };

export const REVISION_RETRY_MESSAGE =
  "Could not confirm that the revision was created. Reload the page and try again; it will not create a second revision.";

// Only the step and the database error code are logged: never row data or the raw message.
function logFailure(stage: string, error: { code?: string | null } | null | undefined) {
  try {
    console.error("Quotation revision step failed", { stage, code: error?.code ?? null });
  } catch {
    // A broken logger must never change the outcome of the revision.
  }
}

export async function runQuotationRevision(
  supabase: SupabaseClient,
  input: { quotationId: string; requestId: string },
): Promise<QuotationRevisionResult> {
  let revisionId: string;
  try {
    const { data, error } = await supabase.rpc("create_quotation_revision", {
      p_source_quotation_id: input.quotationId,
      p_request_id: input.requestId,
    });
    if (error || !data) {
      logFailure("create-revision", error);
      return { ok: false, message: quotationRpcErrorMessage(error) };
    }
    revisionId = data;
  } catch {
    // After a thrown request the database may or may not have committed; the same request id makes a retry safe.
    logFailure("create-revision-exception", null);
    return { ok: false, message: REVISION_RETRY_MESSAGE };
  }

  // The revision is committed. The opportunity is only needed to refresh its page, so a failed read is not an error.
  const { data: revision, error: readError } = await supabase.from("sales_quotations").select("opportunity_id").eq("id", revisionId).maybeSingle();
  if (readError) logFailure("load-revision", readError);
  return { ok: true, revisionId, opportunityId: (revision as { opportunity_id: string | null } | null)?.opportunity_id ?? null };
}
