import "server-only";
import { getCurrentProfile } from "../auth/session";
import { createSupabaseServiceClient } from "../supabase/server";
import { recordTrainingAuditWith, type TrainingAuditEvent, type TrainingAuditResult } from "./training-audit-core";

/**
 * SF-16 / T1-c R2: the one server-side audit entry point for Training export/import events.
 * The actor is the verified session profile (getCurrentProfile -> supabase.auth.getUser()), never request input; the
 * write is a fixed call to log_event_as_service through the server-only service-role client. Authenticated sessions
 * keep NO EXECUTE on log_event / log_event_as_service. Callers must treat { ok: false } as a failure (fail closed).
 */
export async function recordTrainingAudit(event: TrainingAuditEvent): Promise<TrainingAuditResult> {
  return recordTrainingAuditWith(
    {
      getActor: async () => {
        const profile = await getCurrentProfile();
        return profile ? { id: profile.id, email: profile.email ?? null, is_active: profile.is_active } : null;
      },
      rpc: async (fn, args) => {
        const service = createSupabaseServiceClient();
        const { error } = await service.rpc(fn, args);
        return { error: error ? { code: error.code } : null };
      },
    },
    event,
  );
}
