-- SF-FT02 W1 B2-INV amendment (OWNER-CRM-B2-INV-AMEND-20261202; design B2INV_AMEND_DESIGN.md, Website §70 S-1..S-3).
-- One logical change: tiered ToyyibPay payment-link closure (Option A) with a Super Admin attested close and a
-- Finance-visible reconciliation list. Probe C (sandbox) proved that an accepted Inactive Bill does NOT stop a payment
-- already in progress, so nothing here treats "inactive" as "closed" by itself.
--  1. mark_toyyibpay_attempt_superseded_unguarded(uuid, text): one more fixed reason,
--       manual_payment_open_link_acknowledged -> invoice issued / partially_paid ; app.can_module('invoices','edit')
--     used when staff record a manual payment while ToyyibPay lists only an unfinished (pending) transaction on the
--     link; the attempt keeps link_opened_ack = true and the acknowledging actor. Everything else is unchanged.
--  2. record_toyyibpay_bill_inactivation(uuid, text): evidence that the CRM saw the bill inactive, as an append-only
--     audit row (database clock). The attempt row is NOT touched: app.enforce_toyyibpay_attempt_transition only allows
--     pending -> successful/failed/superseded and stays unchanged. Evidence time = greatest(latest "inactivated",
--     earliest "already_inactive"): "inactivated" means the bill was active until then, so it restarts the clock.
--     The attested close waits 24 hours from it. The server action re-checks the bill at attestation time and requires
--     "already_inactive" (Website §70 S-1), so planted evidence alone never closes anything.
--  3. attest_close_toyyibpay_attempt(uuid, text, text, jsonb): Super Admin only (real role, active). Mandatory reason
--     and evidence reference; the provider assessment is app-reported (Website §70 S-2) and must show no successful
--     transaction and an already-inactive bill; >= 24 hours since the evidence; row locks; idempotent; audit in the
--     same transaction. It supersedes the attempt only: no amount, payment, refund or history change. A later
--     provider success is still caught by finalize_toyyibpay_payment_from_callback (reconciliation_required).
--  4. get_invoice_reconciliation_items(uuid): read-only list for users who can read the invoice (same predicate as
--     the invoices SELECT policy); matches audit rows on structured keys only (Website §70 N-1); returns type,
--     attempt id, time, amount and a fixed next action. No raw response, actor, email or summary text.
-- New functions are single SECURITY DEFINER functions (no *_unguarded pair). ACL: authenticated only.
-- No table, column, policy, grant table or data change. Rollback:
--   docs/security/crm-rbac/20261202120000_invoice_payment_closure_amend.rollback.sql (application first, then this).

set local lock_timeout = '5s';

do $amend_pre$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)'::regprocedure)) <> 'e4c81e53d81543a38a84aba57ea24b51' then
    raise exception 'sfft02_b2inv_amend_precondition_failed: mark_toyyibpay_attempt_superseded_unguarded is not the reviewed B2-INV definition - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.record_toyyibpay_bill_inactivation(uuid,text)') is not null
     or to_regprocedure('public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)') is not null
     or to_regprocedure('public.get_invoice_reconciliation_items(uuid)') is not null then
    raise exception 'sfft02_b2inv_amend_precondition_failed: an amendment function already exists - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('app.is_super_admin()') is null or to_regprocedure('app.has_any_module_access(text[],text)') is null
     or to_regprocedure('app.has_min_role(public.user_role)') is null or to_regprocedure('app.can_module(text,text)') is null then
    raise exception 'sfft02_b2inv_amend_precondition_failed: a required app.* helper is missing - nothing changed' using errcode = 'P0001';
  end if;
end;
$amend_pre$;

CREATE OR REPLACE FUNCTION public.mark_toyyibpay_attempt_superseded_unguarded(p_attempt_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_attempt record;
  v_invoice record;
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_label text;
begin
  if p_reason is null or p_reason not in ('manual_payment_recorded', 'invoice_cancellation_bill_inactivated', 'invoice_cancelled_bill_inactive', 'manual_payment_open_link_acknowledged') then
    raise exception 'invalid_supersede_reason' using errcode = 'P0001';
  end if;
  if p_reason = 'invoice_cancelled_bill_inactive' then
    if not app.can_module('invoices', 'admin') then
      raise exception 'not_authorized' using errcode = 'P0001';
    end if;
  elsif not app.can_module('invoices', 'edit') then
    raise exception 'not_authorized' using errcode = 'P0001';
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;

  select email into v_actor_email from public.profiles where id = v_actor;

  -- Same lock order as cancel_invoice_unguarded and the callback finalizer: the attempt, then its invoice.
  select * into v_attempt from public.invoice_payments where id = p_attempt_id and payment_provider = 'toyyibpay' for update;
  if v_attempt.id is null then
    raise exception 'attempt_not_found' using errcode = 'P0001';
  end if;
  if v_attempt.status <> 'pending' then
    raise exception 'attempt_not_pending' using errcode = 'P0001';
  end if;
  select * into v_invoice from public.invoices where id = v_attempt.invoice_id for update;
  if v_invoice.id is null then
    raise exception 'invoice_not_found' using errcode = 'P0001';
  end if;

  if p_reason in ('manual_payment_recorded', 'manual_payment_open_link_acknowledged') and v_invoice.status not in ('issued', 'partially_paid') then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  elsif p_reason = 'invoice_cancellation_bill_inactivated' and not (v_invoice.status in ('draft', 'issued') and v_invoice.amount_paid = 0) then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  elsif p_reason = 'invoice_cancelled_bill_inactive' and v_invoice.status <> 'cancelled' then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  end if;

  update public.invoice_payments
  set status = 'superseded',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('superseded_reason', p_reason)
        || case when p_reason = 'manual_payment_open_link_acknowledged'
             then jsonb_build_object('link_opened_ack', true, 'link_opened_ack_by', v_actor, 'link_opened_ack_at', now())
             else '{}'::jsonb end,
      updated_at = now()
  where id = p_attempt_id;

  v_label := case p_reason
    when 'manual_payment_recorded' then 'manual payment recorded'
    when 'manual_payment_open_link_acknowledged' then 'manual payment recorded; staff acknowledged an unfinished ToyyibPay transaction on the link'
    when 'invoice_cancellation_bill_inactivated' then 'invoice cancellation; bill inactivated'
    else 'invoice cancelled; bill inactive; stale link closed' end;
  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', p_attempt_id::text,
    format('ToyyibPay bill superseded for invoice %s (%s)', coalesce(v_invoice.invoice_no, '?'), v_label),
    jsonb_build_object('invoice_id', v_attempt.invoice_id, 'attempt_id', p_attempt_id, 'reason', p_reason));

  return jsonb_build_object('attempt_id', p_attempt_id, 'status', 'superseded', 'reason', p_reason);
end;
$function$;

CREATE FUNCTION public.record_toyyibpay_bill_inactivation(p_attempt_id uuid, p_outcome text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_attempt record;
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_at timestamptz := now();
begin
  if not app.can_module('invoices', 'edit') then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  if p_outcome is null or p_outcome not in ('inactivated', 'already_inactive') then
    raise exception 'invalid_inactivation_outcome' using errcode = 'P0001';
  end if;
  select * into v_attempt from public.invoice_payments where id = p_attempt_id and payment_provider = 'toyyibpay' for update;
  if v_attempt.id is null then
    raise exception 'attempt_not_found' using errcode = 'P0001';
  end if;
  if v_attempt.status <> 'pending' then
    raise exception 'attempt_not_pending' using errcode = 'P0001';
  end if;
  select email into v_actor_email from public.profiles where id = v_actor;
  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', p_attempt_id::text,
    'ToyyibPay bill seen inactive by the CRM while an unfinished transaction is listed (closure blocked; app-reported)',
    jsonb_build_object('event', 'bill_inactivation_evidence', 'outcome', p_outcome, 'source', 'app_reported',
      'invoice_id', v_attempt.invoice_id, 'attempt_id', p_attempt_id));
  v_at := (select greatest(max(l.created_at) filter (where l.metadata->>'outcome' = 'inactivated'),
                       min(l.created_at) filter (where l.metadata->>'outcome' = 'already_inactive'))
           from public.audit_logs l
           where l.entity_type = 'invoice_payments' and l.entity_id = p_attempt_id::text and l.metadata->>'event' = 'bill_inactivation_evidence');

  return jsonb_build_object('attempt_id', p_attempt_id, 'recorded', true, 'evidence_at', v_at);
end;
$function$;

CREATE FUNCTION public.attest_close_toyyibpay_attempt(p_attempt_id uuid, p_reason text, p_evidence_ref text, p_assessment jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_attempt record;
  v_invoice record;
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_evidence text := btrim(coalesce(p_evidence_ref, ''));
  v_evidence_at timestamptz;
  v_pending int;
begin
  -- The real Super Admin role (active); invoices=admin or a generic admin is not enough.
  if not coalesce(app.is_super_admin(), false) then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  if length(v_reason) < 10 or length(v_reason) > 500 or length(v_evidence) < 3 or length(v_evidence) > 200 then
    raise exception 'invalid_attestation' using errcode = 'P0001';
  end if;
  -- App-reported provider assessment (Website §70 S-2): defence in depth only; it is stored as app_reported.
  if p_assessment is null or jsonb_typeof(p_assessment) <> 'object'
     or coalesce(p_assessment->>'kind', '') not in ('pending_only', 'clear')
     or coalesce(p_assessment->>'successful', '') <> '0'
     or coalesce(p_assessment->>'inactivation_outcome', '') <> 'already_inactive'
     or coalesce(p_assessment->>'pending', '') !~ '^[0-9]{1,4}$' then
    raise exception 'provider_assessment_not_closable' using errcode = 'P0001';
  end if;
  v_pending := (p_assessment->>'pending')::int;

  select email into v_actor_email from public.profiles where id = v_actor;

  -- Same lock order as the other ToyyibPay functions: the attempt, then its invoice.
  select * into v_attempt from public.invoice_payments where id = p_attempt_id and payment_provider = 'toyyibpay' for update;
  if v_attempt.id is null then
    raise exception 'attempt_not_found' using errcode = 'P0001';
  end if;
  if v_attempt.status = 'superseded' and v_attempt.metadata->>'superseded_reason' = 'super_admin_attested_close' then
    return jsonb_build_object('attempt_id', p_attempt_id, 'outcome', 'already_closed');
  end if;
  if v_attempt.status <> 'pending' then
    raise exception 'attempt_not_pending' using errcode = 'P0001';
  end if;
  v_evidence_at := (select greatest(max(l.created_at) filter (where l.metadata->>'outcome' = 'inactivated'),
                       min(l.created_at) filter (where l.metadata->>'outcome' = 'already_inactive'))
           from public.audit_logs l
           where l.entity_type = 'invoice_payments' and l.entity_id = p_attempt_id::text and l.metadata->>'event' = 'bill_inactivation_evidence');
  if v_evidence_at is null or v_evidence_at > now() - interval '24 hours' then
    raise exception 'attestation_too_early' using errcode = 'P0001';
  end if;
  select * into v_invoice from public.invoices where id = v_attempt.invoice_id for update;
  if v_invoice.id is null then
    raise exception 'invoice_not_found' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'paid' then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  end if;

  update public.invoice_payments
  set status = 'superseded',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'superseded_reason', 'super_admin_attested_close',
        'attested_at', now(), 'attested_by', v_actor,
        'attestation_reason', v_reason, 'attestation_evidence_ref', v_evidence,
        'attestation_assessment', jsonb_build_object('source', 'app_reported', 'kind', p_assessment->>'kind', 'pending', v_pending,
          'successful', 0, 'inactivation_outcome', 'already_inactive', 'assessed_at', p_assessment->>'assessed_at')),
      updated_at = now()
  where id = p_attempt_id;

  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', p_attempt_id::text,
    format('ToyyibPay payment link closed by Super Admin attestation for invoice %s (app-reported assessment; no payment changed)', coalesce(v_invoice.invoice_no, '?')),
    jsonb_build_object('invoice_id', v_attempt.invoice_id, 'attempt_id', p_attempt_id, 'reason', 'super_admin_attested_close',
      'evidence_ref', v_evidence, 'assessment_source', 'app_reported', 'bill_inactivated_at', v_evidence_at));

  return jsonb_build_object('attempt_id', p_attempt_id, 'outcome', 'attested_closed');
end;
$function$;

CREATE FUNCTION public.get_invoice_reconciliation_items(p_invoice_id uuid)
 RETURNS TABLE(item_type text, attempt_id uuid, occurred_at timestamptz, amount numeric, next_action text)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
begin
  -- Exactly the invoices / invoice_payments SELECT policy predicate: whoever may read the invoice may read its list.
  if not (app.has_min_role('editor'::public.user_role) and app.has_any_module_access('{invoices}'::text[], 'view')) then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.invoices i where i.id = p_invoice_id) then
    raise exception 'invoice_not_found' using errcode = 'P0001';
  end if;

  return query
  with att as (
    select p.id, p.status, p.amount, p.created_at, p.updated_at, coalesce(p.metadata, '{}'::jsonb) as md
    from public.invoice_payments p
    where p.invoice_id = p_invoice_id and p.payment_provider = 'toyyibpay'
  ), inv as (
    select i.status from public.invoices i where i.id = p_invoice_id
  )
  select 'open_link_on_cancelled'::text, a.id, a.created_at, a.amount,
         'Do not share this payment link. An Invoices Admin can close it once ToyyibPay confirms it is inactive with no payment.'::text
  from att a cross join inv where inv.status = 'cancelled' and a.status = 'pending'
  union all
  select 'closure_blocked_pending'::text, a.id, ev.at, a.amount,
         'ToyyibPay lists an unfinished payment on this link, so it could not be closed. A Super Admin may attest-close it 24 hours after the bill was seen inactive.'::text
  from att a cross join lateral (select greatest(max(l.created_at) filter (where l.metadata->>'outcome' = 'inactivated'),
                       min(l.created_at) filter (where l.metadata->>'outcome' = 'already_inactive'))
           from public.audit_logs l
           where l.entity_type = 'invoice_payments' and l.entity_id = a.id::text and l.metadata->>'event' = 'bill_inactivation_evidence') ev(at)
  where a.status = 'pending' and ev.at is not null
  union all
  select 'late_success_watch'::text, a.id, a.updated_at, a.amount,
         'This link was closed while a ToyyibPay payment could still complete. If a payment is reported later it is listed here; reconcile it with the Owner and never record a second manual payment.'::text
  from att a where a.status = 'superseded' and a.md->>'superseded_reason' in ('manual_payment_open_link_acknowledged', 'super_admin_attested_close')
  union all
  select 'provider_payment_unbooked'::text, a.id, l.created_at,
         case when coalesce(l.metadata->>'verified_amount', '') ~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then (l.metadata->>'verified_amount')::numeric end,
         'ToyyibPay reported money that the CRM did not book automatically. The Owner must reconcile it (apply or refund); do not record a manual payment.'::text
  from att a
  join public.audit_logs l on l.entity_type = 'invoice_payments' and l.entity_id = a.id::text
  where l.metadata->>'event_type' in ('amount_mismatch', 'multiple_successful')
     or (l.metadata->>'event_type' = 'verification_failed' and l.metadata->>'reason' = 'reconciliation_required')
     or l.metadata->>'conflict_type' = 'reconciliation_required'
     or (l.metadata ? 'provider_transaction_id' and l.metadata ?| array['local_status', 'invoice_status', 'balance_due', 'existing_provider_transaction_id'])
  order by 3 desc nulls last;
end;
$function$;

-- ACL: authenticated only (Supabase's default privileges would otherwise grant new functions to anon and service_role).
revoke all on function public.record_toyyibpay_bill_inactivation(uuid, text) from public, anon, service_role;
revoke all on function public.attest_close_toyyibpay_attempt(uuid, text, text, jsonb) from public, anon, service_role;
revoke all on function public.get_invoice_reconciliation_items(uuid) from public, anon, service_role;
grant execute on function public.record_toyyibpay_bill_inactivation(uuid, text) to authenticated;
grant execute on function public.attest_close_toyyibpay_attempt(uuid, text, text, jsonb) to authenticated;
grant execute on function public.get_invoice_reconciliation_items(uuid) to authenticated;

do $amend_post$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)'::regprocedure)) <> '4622ef913b698d1e943c8a9207485636'
     or md5(pg_get_functiondef('public.record_toyyibpay_bill_inactivation(uuid,text)'::regprocedure)) <> '809e65b93edee847c52df852073f1989'
     or md5(pg_get_functiondef('public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)'::regprocedure)) <> '8797f784e64a842230a4f3b28737bba2'
     or md5(pg_get_functiondef('public.get_invoice_reconciliation_items(uuid)'::regprocedure)) <> '2efd28cc58eedbfd9baa8b6b8f4f9368'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid,text)'::regprocedure)) <> '31605257b1a8dc108aa2ea4a069d7a67'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid)'::regprocedure)) <> 'afcc439f6857f7b6527ab2587830bf02' then
    raise exception 'sfft02_b2inv_amend_postcondition_failed: unexpected function definition' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE') then
    raise exception 'sfft02_b2inv_amend_postcondition_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$amend_post$;
