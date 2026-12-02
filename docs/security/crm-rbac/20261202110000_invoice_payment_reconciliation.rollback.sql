-- Rollback of 20261202110000_invoice_payment_reconciliation (SF-FT02 W1 B2-INV).
-- ORDER: roll back the APPLICATION first (it calls the 2-argument function and the new callback event types), then this.
-- Restores the 1-arg wrapper (421be29f...) and log_toyyibpay_callback_event (2a80b2a7...) to their exact pre-migration
-- definitions (CREATE OR REPLACE keeps owner and grants), then removes only the two functions the migration created.
-- No table, column, policy or data change: attempts already superseded keep their status and their recorded reason;
-- audit rows are kept (audit history is never deleted). Run in one transaction.

set local lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.mark_toyyibpay_attempt_superseded(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.has_module_access_level('invoices', 'edit') then raise exception 'not_authorized' using errcode = 'P0001'; end if;
  return public.mark_toyyibpay_attempt_superseded_unguarded(p_attempt_id);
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

  if p_event_type not in ('invalid_hash', 'missing_fields', 'unknown_billcode_or_order_id', 'billcode_mismatch', 'verification_failed', 'no_matching_transaction') then
    raise exception 'invalid_event_type' using errcode = 'P0001';
  end if;

  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoice_payments', coalesce(p_attempt_id::text, 'unresolved'),
    format('ToyyibPay callback security event: %s', p_event_type),
    coalesce(p_detail, '{}'::jsonb) || jsonb_build_object('event_type', p_event_type));

  return jsonb_build_object('logged', true);
end;
$function$;

drop function public.mark_toyyibpay_attempt_superseded(uuid, text);
drop function public.mark_toyyibpay_attempt_superseded_unguarded(uuid, text);

do $b2_rb$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid)'::regprocedure)) <> '421be29f72262a7fe66d4c9e87c04568'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid)'::regprocedure)) <> '935f298fe0eb5b1625e826caffe19a50'
     or md5(pg_get_functiondef('public.log_toyyibpay_callback_event(uuid,text,jsonb)'::regprocedure)) <> '2a80b2a7cbef4ca7564e1dd3e8cb24a2' then
    raise exception 'sfft02_b2inv_rollback_failed: definitions not restored exactly' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.mark_toyyibpay_attempt_superseded(uuid,text)') is not null
     or to_regprocedure('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)') is not null then
    raise exception 'sfft02_b2inv_rollback_failed: 2-argument functions still present' using errcode = 'P0001';
  end if;
  if not has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'sfft02_b2inv_rollback_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$b2_rb$;
