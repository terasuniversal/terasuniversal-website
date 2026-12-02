/**
 * SF-16 / T1-c R2: validation and write logic for Training export/import audit events, kept free of server-only
 * imports so it can be unit-tested. The only runtime entry point is lib/audit/server.ts (server-only), which supplies
 * the verified session actor and the service-role RPC.
 *
 * Why this exists: authenticated sessions have no EXECUTE on public.log_event (C1-a / security_remediation_pack1), so
 * the former `supabase.rpc("log_event")` calls in the Training export/import routes failed with 42501 and the error was
 * ignored - every Training data export and import went unaudited. The approved pattern is a server-only service-role
 * call to log_event_as_service with the actor taken from the verified session (never from request input).
 *
 * Guarantees:
 *  - only the fixed event lists below (Training + CRM) can be written (no generic RPC or free-form action/entity);
 *  - the actor is whatever getActor() returns (the session profile); callers cannot pass an actor;
 *  - summary and metadata are bounded and primitive-only, so no row data or nested objects reach the audit log;
 *  - a failed write is reported to the caller as { ok: false } and logged without PII or the raw error object.
 */
export const TRAINING_AUDIT_EVENTS = {
  export: ["course_schedules", "trainers", "participants", "attendance", "assessments"],
  import: ["participants", "attendance"],
} as const;

/**
 * SF-FT02 W1 B1 (SF-16 / SF-17): the remaining CRM callers that used session `rpc("log_event")` and failed silently
 * (Sales, Reports, Companies, Certificates, Feedback, Assessors, Automation). Same fixed-list rule: one entry per
 * real call site, no generic action/entity. Actions are existing `audit_action` enum labels.
 */
export const CRM_AUDIT_EVENTS = {
  export: ["sales_leads", "sales_reports", "reports", "companies", "certificates"],
  create: ["participant_feedback", "feedback_issues", "feedback_improvement_actions"],
  update: ["feedback_issues", "feedback_improvement_actions", "site_settings"],
  assign: ["feedback_improvement_actions"],
  assessor_created: ["assessors"],
  assessor_updated: ["assessors"],
  assessor_activated: ["assessors"],
  assessor_deactivated: ["assessors"],
} as const;

type EventList = Record<string, readonly string[]>;
function mergeEvents(...lists: EventList[]): EventList {
  const out: Record<string, string[]> = Object.create(null);
  for (const list of lists) for (const [action, entities] of Object.entries(list)) out[action] = [...(out[action] ?? []), ...entities];
  return Object.freeze(out);
}
/** The one allow-list both entry points validate against (Training events unchanged). */
export const AUDIT_EVENTS: EventList = mergeEvents(TRAINING_AUDIT_EVENTS, CRM_AUDIT_EVENTS);

export type TrainingAuditAction = keyof typeof TRAINING_AUDIT_EVENTS | keyof typeof CRM_AUDIT_EVENTS;
export type TrainingAuditEvent = {
  action: TrainingAuditAction;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
};
export type TrainingAuditActor = { id: string; email: string | null; is_active: boolean };
export type TrainingAuditResult = { ok: true } | { ok: false; reason: "invalid_event" | "no_actor" | "audit_failed" };
export type TrainingAuditDeps = {
  getActor: () => Promise<TrainingAuditActor | null>;
  rpc: (fn: "log_event_as_service", args: Record<string, unknown>) => Promise<{ error: { code?: string } | null }>;
  logError?: (message: string, context: Record<string, string>) => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const META_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_META_KEYS = 10;
const MAX_META_STRING = 120;
const MAX_SUMMARY = 300;

/** Returns the validated event, or null when anything is outside the fixed contract. */
export function validateTrainingAuditEvent(event: unknown): TrainingAuditEvent | null {
  if (!event || typeof event !== "object") return null;
  const e = event as Record<string, unknown>;
  const allowed = AUDIT_EVENTS[String(e.action)];
  if (!Object.prototype.hasOwnProperty.call(AUDIT_EVENTS, String(e.action)) || !allowed) return null;
  if (typeof e.entityType !== "string" || !allowed.includes(e.entityType)) return null;
  if (e.entityId != null && (typeof e.entityId !== "string" || !UUID.test(e.entityId))) return null;
  if (typeof e.summary !== "string") return null;
  const summary = e.summary.trim();
  if (summary.length === 0 || summary.length > MAX_SUMMARY) return null;
  const metadata: Record<string, string | number | boolean | null> = {};
  if (e.metadata != null) {
    if (typeof e.metadata !== "object" || Array.isArray(e.metadata)) return null;
    const entries = Object.entries(e.metadata as Record<string, unknown>);
    if (entries.length > MAX_META_KEYS) return null;
    for (const [k, v] of entries) {
      if (!META_KEY.test(k)) return null;
      if (v === null || typeof v === "boolean") metadata[k] = v;
      else if (typeof v === "number" && Number.isFinite(v)) metadata[k] = v;
      else if (typeof v === "string" && v.length <= MAX_META_STRING) metadata[k] = v;
      else return null;
    }
  }
  return {
    action: e.action as TrainingAuditAction,
    entityType: e.entityType,
    entityId: (e.entityId as string | null | undefined) ?? null,
    summary,
    metadata,
  };
}

/** Validates the event, binds the verified actor and writes it once. Never throws. */
export async function recordTrainingAuditWith(deps: TrainingAuditDeps, event: TrainingAuditEvent): Promise<TrainingAuditResult> {
  const logError = deps.logError ?? ((message, context) => console.error(message, context));
  const valid = validateTrainingAuditEvent(event);
  if (!valid) {
    logError("training-audit: event rejected", { reason: "invalid_event" });
    return { ok: false, reason: "invalid_event" };
  }
  let actor: TrainingAuditActor | null = null;
  try {
    actor = await deps.getActor();
  } catch {
    actor = null;
  }
  if (!actor || !actor.is_active || typeof actor.id !== "string" || !UUID.test(actor.id)) {
    logError("training-audit: no verified actor", { action: valid.action, entity_type: valid.entityType });
    return { ok: false, reason: "no_actor" };
  }
  try {
    const { error } = await deps.rpc("log_event_as_service", {
      p_actor_id: actor.id,
      p_actor_email: actor.email,
      p_action: valid.action,
      p_entity_type: valid.entityType,
      p_entity_id: valid.entityId,
      p_summary: valid.summary,
      p_metadata: valid.metadata ?? {},
    });
    if (error) {
      logError("training-audit: audit write failed", { action: valid.action, entity_type: valid.entityType, code: String(error.code ?? "unknown") });
      return { ok: false, reason: "audit_failed" };
    }
  } catch {
    logError("training-audit: audit write failed", { action: valid.action, entity_type: valid.entityType, code: "exception" });
    return { ok: false, reason: "audit_failed" };
  }
  return { ok: true };
}

export const AUDIT_UNAVAILABLE_EXPORT = "Export unavailable: the audit record could not be saved. Nothing was exported. Try again or contact a Super Admin.";
export const AUDIT_UNAVAILABLE_IMPORT = "Import not started: the audit record could not be saved. Nothing was imported. Try again or contact a Super Admin.";
export const AUDIT_UNAVAILABLE_SAVE = "Not saved: the audit record could not be written. Nothing was changed. Try again or contact a Super Admin.";
/** Mutations are already committed when their event is written; a failed event is surfaced, never hidden. */
export const AUDIT_EVENT_NOT_RECORDED = "Saved, but the audit record could not be written. Please tell a Super Admin.";
