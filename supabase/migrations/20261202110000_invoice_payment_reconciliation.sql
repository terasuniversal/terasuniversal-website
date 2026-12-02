-- SF-FT02 W1 B2-INV: invoice payment reconciliation (SF-18 / SF-19 / cancellation sequencing).
-- Approval: OWNER-CRM-B2-INV-LOCAL-20261202 (Website §61, §65). LOCAL AND DOCKER ONLY until a separate GO.
-- One logical change (CLAUDE.md §11.6): the database side of closing a ToyyibPay attempt truthfully.
--  1. public.mark_toyyibpay_attempt_superseded(uuid, text) + _unguarded(uuid, text): supersede a PENDING attempt for one
--     of three fixed reasons, each with its own invoice-state and permission rule, recorded in metadata and audit:
--       manual_payment_recorded                -> invoice issued / partially_paid          ; app.can_module('invoices','edit')
--       invoice_cancellation_bill_inactivated  -> invoice draft / issued with amount_paid 0 ; app.can_module('invoices','edit')
--                                                 (same rule as cancel_invoice today; follows D-SF01-3 B when W2 B6 lands)
--       invoice_cancelled_bill_inactive        -> invoice cancelled (stale link, SF-19)    ; app.can_module('invoices','admin')
--     S-A (Website §65): "admin" is checked with app.can_module (admin role, or an editor with Custom Module Access AND
--     an explicit invoices=admin grant), never with has_module_access_level alone, which admits role-default editors.
--     p_reason has NO default, so PostgREST never sees an ambiguous overload with the 1-arg function.
--  2. The existing 1-arg wrapper keeps its name, signature, guard and ACL and delegates with 'manual_payment_recorded'
--     (same behaviour for the existing manual-payment flow; the reason is now also checked against the invoice state).
--     The old 1-arg _unguarded function is left untouched (no DROP) and is no longer called.
--  3. public.log_toyyibpay_callback_event: four more fixed event types (provider_unsuccessful, amount_mismatch,
--     multiple_successful, refno_mismatch); the six existing types and the ACL are unchanged.
-- No table, column, policy or data change. Rollback: docs/security/crm-rbac/20261202110000_invoice_payment_reconciliation.rollback.sql.

set local lock_timeout = '5s';

do $b2_pre$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid)'::regprocedure)) <> '421be29f72262a7fe66d4c9e87c04568'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid)'::regprocedure)) <> '935f298fe0eb5b1625e826caffe19a50'
     or md5(pg_get_functiondef('public.log_toyyibpay_callback_event(uuid,text,jsonb)'::regprocedure)) <> '2a80b2a7cbef4ca7564e1dd3e8cb24a2' then
    raise exception 'sfft02_b2inv_precondition_failed: a function is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.mark_toyyibpay_attempt_superseded(uuid,text)') is not null
     or to_regprocedure('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)') is not null then
    raise exception 'sfft02_b2inv_precondition_failed: the 2-argument functions already exist - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('app.can_module(text,text)') is null or to_regprocedure('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)') is null then
    raise exception 'sfft02_b2inv_precondition_failed: app.can_module / log_event_as_service missing - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2_pre$;

CREATE FUNCTION public.mark_toyyibpay_attempt_superseded_unguarded(p_attempt_id uuid, p_reason text)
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
  if p_reason is null or p_reason not in ('manual_payment_recorded', 'invoice_cancellation_bill_inactivated', 'invoice_cancelled_bill_inactive') then
    raise exception 'invalid_supersede_reason' using errcode = 'P0001';
  end if;
  if p_reason = 'invoice_cancelled_bill_inactive' then
    if not app.can_module('invoices', 'admin') then
      raise exception 'not_authorized' using errcode = 'P0001';
    end if;
  elsif not app.can_module('invoices', 'edit') then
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

  if p_reason = 'manual_payment_recorded' and v_invoice.status not in ('issued', 'partially_paid') then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  elsif p_reason = 'invoice_cancellation_bill_inactivated' and not (v_invoice.status in ('draft', 'issued') and v_invoice.amount_paid = 0) then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  elsif p_reason = 'invoice_cancelled_bill_inactive' and v_invoice.status <> 'cancelled' then
    raise exception 'invoice_state_mismatch' using errcode = 'P0001';
  end if;

  update public.invoice_payments
  set status = 'superseded',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('superseded_reason', p_reason),
      updated_at = now()
  where id = p_attempt_id;

  v_label := case p_reason
    when 'manual_payment_recorded' then 'manual payment recorded'
    when 'invoice_cancellation_bill_inactivated' then 'invoice cancellation; bill inactivated'
    else 'invoice cancelled; bill inactive; stale link closed' end;
  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', p_attempt_id::text,
    format('ToyyibPay bill superseded for invoice %s (%s)', coalesce(v_invoice.invoice_no, '?'), v_label),
    jsonb_build_object('invoice_id', v_attempt.invoice_id, 'attempt_id', p_attempt_id, 'reason', p_reason));

  return jsonb_build_object('attempt_id', p_attempt_id, 'status', 'superseded', 'reason', p_reason);
end;
$function$;

CREATE FUNCTION public.mark_toyyibpay_attempt_superseded(p_attempt_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.has_module_access_level('invoices', 'edit') then raise exception 'not_authorized' using errcode = 'P0001'; end if;
  return public.mark_toyyibpay_attempt_superseded_unguarded(p_attempt_id, p_reason);
end; $function$;

CREATE OR REPLACE FUNCTION public.mark_toyyibpay_attempt_superseded(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.has_module_access_level('invoices', 'edit') then raise exception 'not_authorized' using errcode = 'P0001'; end if;
  return public.mark_toyyibpay_attempt_superseded_unguarded(p_attempt_id, 'manual_payment_recorded');
end; $function$;

CREATE OR REPLACE FUNCTION public.log_toyyibpay_callback_event(p_attempt_id uuid, p_event_type text, p_detail jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_actor uuid;
  v_actor_email text;
begin
  select actor_id, actor_email into v_actor, v_actor_email from app.toyyibpay_system_actor();

  if p_event_type not in ('invalid_hash', 'missing_fields', 'unknown_billcode_or_order_id', 'billcode_mismatch', 'verification_failed', 'no_matching_transaction',
                          'provider_unsuccessful', 'amount_mismatch', 'multiple_successful', 'refno_mismatch') then
    raise exception 'invalid_event_type' using errcode = 'P0001';
  end if;

  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', coalesce(p_attempt_id::text, 'unresolved'),
    format('ToyyibPay callback security event: %s', p_event_type),
    coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('event_type', p_event_type));

  return jsonb_build_object('logged', true);
end;
$function$;

-- ACL: the new guarded wrapper is for authenticated only; the new unguarded function for no client role (Supabase's
-- default privileges grant new public functions to anon/authenticated/service_role, so every grant is explicit here).
revoke all on function public.mark_toyyibpay_attempt_superseded_unguarded(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mark_toyyibpay_attempt_superseded(uuid, text) from public, anon, service_role;
grant execute on function public.mark_toyyibpay_attempt_superseded(uuid, text) to authenticated;

do $b2_post$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid)'::regprocedure)) <> 'afcc439f6857f7b6527ab2587830bf02'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid,text)'::regprocedure)) <> '31605257b1a8dc108aa2ea4a069d7a67'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)'::regprocedure)) <> 'e4c81e53d81543a38a84aba57ea24b51'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid)'::regprocedure)) <> '935f298fe0eb5b1625e826caffe19a50'
     or md5(pg_get_functiondef('public.log_toyyibpay_callback_event(uuid,text,jsonb)'::regprocedure)) <> '23abc590d98253ddd528c7f386500fd8' then
    raise exception 'sfft02_b2inv_postcondition_failed: unexpected function definition' using errcode = 'P0001';
  end if;
  if has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'sfft02_b2inv_postcondition_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$b2_post$;
