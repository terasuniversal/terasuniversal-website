# ROADMAP

Shared roadmap for the TERAS Universal website/CRM and its agent workflow.

## Now

- Keep `.ai/CURRENT_TASK.md`, `.ai/PROJECT_STATUS.md`, `.ai/DECISIONS.md`, and `.ai/ROADMAP.md` current after each meaningful task.
- Preserve the existing public/admin UI boundary and extend the TERAS Design System through existing primitives.
- Keep implementation, review, and production approval as separate responsibilities.

## Next

- Run authenticated browser checks for Marketing Dashboard, Campaigns, Contacts, and the contact-to-Sales handoff using an approved test session; do not enter credentials into the browser without user direction.
- Complete staging newsletter end-to-end validation after `RESEND_AUDIENCE_ID` and the server-only Supabase service key are configured.
- Reconcile the existing generated router state with the current human-approved work item through the repository's task workflow; do not hand-edit generated task records.

## Later

- Improve automated handoff/report tooling while preserving human gates for commit, merge, deploy, and production migration application.
- Consolidate duplicate historical audit/state documents only through an explicit cleanup task; do not remove them opportunistically.

## Completed checkpoints

- Live Supabase schema, RLS, grants, and read-only advisors were re-verified for the Marketing tables on 2026-08-28.
- Local unauthenticated browser smoke check for `/admin/marketing` was completed on 2026-08-28.

## SF-UX02 Phase C and post-release (10 Dec 2026)

- **Phase C — Production LIVE and CLOSED** (9 Dec ~18:32Z).
  - Prod ledger 206; main `46486032`; app `dpl_7TWGkNDpf68HJGjccBhJ8EDTh3gQ`; rollback candidate `dpl_DURDfxHU`.
  - Evidence v1.1 `8be1430b`. Owner acceptance `b5497484`. Website closeout §501.
  - Accepted NOT TESTED: S-1b-cert, S-3a-roles.
- **Post-release queue** (preparation done; each Production touch needs a new Owner GO):
  - S-3b first-real-use monitoring (window to 10 Dec 18:20Z);
  - LEGACY Supabase CLI token revocation (Owner action);
  - S-1b-cert `/verify` smoke (Owner lookup);
  - Phase D Sponsorship decisions D-PD-1..9.
- **Next:** Phase D (D1 sponsorship metadata, then D1-pay, then D3 credit note; refund DEFERRED), then RPT-01 Finance Reporting, then the Final Performance Benchmark.
