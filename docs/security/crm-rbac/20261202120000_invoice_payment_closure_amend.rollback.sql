-- ROLLBACK for 20261202120000_invoice_payment_closure_amend.sql (SF-FT02 W1 B2-INV amendment).
-- ORDER: roll the APPLICATION back first (the amended app calls the functions removed here and fails closed without
-- them), then run this, then (only if B2-INV is also being withdrawn) 20261202110000's rollback, then B1's.
-- Restores mark_toyyibpay_attempt_superseded_unguarded(uuid, text) to the exact 20261202110000 definition and drops
-- the three amendment functions. Data written while the amendment was live is kept as history: attempts superseded
-- with 'manual_payment_open_link_acknowledged' / 'super_admin_attested_close' stay valid rows (status has no reason
-- CHECK), and their metadata / audit rows are not deleted. No table, column, policy or grant-table change.

set local lock_timeout = '5s';

do $amend_rb_pre$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)'::regprocedure)) <> '4622ef913b698d1e943c8a9207485636' then
    raise exception 'sfft02_b2inv_amend_rollback_precondition_failed: the amended definition is not the reviewed one - nothing changed' using errcode = 'P0001';
  end if;
end;
$amend_rb_pre$;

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

drop function public.record_toyyibpay_bill_inactivation(uuid, text);
drop function public.attest_close_toyyibpay_attempt(uuid, text, text, jsonb);
drop function public.get_invoice_reconciliation_items(uuid);

do $amend_rb_post$
begin
  if md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)'::regprocedure)) <> 'e4c81e53d81543a38a84aba57ea24b51'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid,text)'::regprocedure)) <> '31605257b1a8dc108aa2ea4a069d7a67'
     or md5(pg_get_functiondef('public.mark_toyyibpay_attempt_superseded(uuid)'::regprocedure)) <> 'afcc439f6857f7b6527ab2587830bf02' then
    raise exception 'sfft02_b2inv_amend_rollback_postcondition_failed: unexpected function definition' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.record_toyyibpay_bill_inactivation(uuid,text)') is not null
     or to_regprocedure('public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)') is not null
     or to_regprocedure('public.get_invoice_reconciliation_items(uuid)') is not null then
    raise exception 'sfft02_b2inv_amend_rollback_postcondition_failed: an amendment function still exists' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE') then
    raise exception 'sfft02_b2inv_amend_rollback_postcondition_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$amend_rb_post$;
