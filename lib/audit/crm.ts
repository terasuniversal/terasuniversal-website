import "server-only";

/**
 * SF-FT02 W1 B1: the CRM name for the single audit entry point in lib/audit/server.ts. A re-export, not a second
 * implementation: same verified session actor, same server-only service-role call to log_event_as_service, same
 * fixed allow-list (lib/audit/training-audit-core.ts AUDIT_EVENTS). Kept in its own file so server.ts — the one
 * approved service-role importer, pinned by content — stays byte-identical.
 */
export { recordTrainingAudit as recordCrmAudit } from "./server";
