-- SF-FT02 W2-M4: cancelling an issued invoice needs invoices=admin (B6-F6, D-SF01-3 B; Website R1-6).
-- Approvals: OWNER-CRM-W2-LOCAL-20261203 (B6) and OWNER-CRM-W2-D10-20261203 (R1-6). LOCAL AND DOCKER ONLY until a
-- separate GO. No staff grant is changed by this file.
-- Before: any caller with invoices=edit could cancel an invoice that is a draft, or issued with nothing paid.
-- After: the same function, after it has locked the invoice row and applied every existing eligibility rule, also
-- requires app.can_module('invoices','admin') for any invoice that is not a draft (cancel_issued_requires_admin,
-- P0001). The check is placed after the eligibility rules on purpose: it can only refuse a cancellation that was
-- otherwise allowed, never allow one that was refused (already_cancelled, cannot_cancel_invoice_with_payments and
-- active_toyyibpay_attempt keep their meaning and their order). Draft cancellation keeps invoices=edit.
-- Signature, SECURITY DEFINER, search_path, the lock order (pending ToyyibPay attempts, then the invoice), audit row,
-- activity row and return value are unchanged. The guarded wrapper public.cancel_invoice (9d3ea5d5) is not touched.
-- Rollback restores f9293065 exactly: docs/security/crm-rbac/20261203130000_w2_m4_invoice_cancel_issued_admin.rollback.sql.

set local lock_timeout = '5s';

do $w2m4_pre$
begin
  if to_regprocedure('public.cancel_invoice_unguarded(uuid,text)') is null
     or md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure)) <> 'f9293065ea24240359d176eaa2ac1a2a' then
    raise exception 'w2_m4_precondition_failed: cancel_invoice_unguarded is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure)) <> '9d3ea5d5a9ba5f5ceb8a5f683aff5648'
     or md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76' then
    raise exception 'w2_m4_precondition_failed: cancel_invoice or can_module is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
end;
$w2m4_pre$;

CREATE OR REPLACE FUNCTION public.cancel_invoice_unguarded(p_invoice_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_invoice record;
  v_lead_metadata_id uuid;
  v_actor uuid := auth.uid();
  v_actor_email text;
begin
  if not app.can_module('invoices', 'edit') then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;

  select email into v_actor_email from public.profiles where id = v_actor;

  -- F-PAY-1 P2a: never cancel while a ToyyibPay bill may still be paid. Locks pending attempts before the invoice row
  -- (same order as finalize_toyyibpay_payment_from_callback) so the two cannot deadlock. The app supersedes the attempt first.
  perform 1 from public.invoice_payments
   where invoice_id = p_invoice_id and payment_provider = 'toyyibpay' and status = 'pending'
   for update;
  if found then
    raise exception 'active_toyyibpay_attempt' using errcode = 'P0001';
  end if;

  select * into v_invoice from public.invoices where id = p_invoice_id for update;
  if v_invoice.id is null then
    raise exception 'invoice_not_found' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'cancelled' then
    raise exception 'already_cancelled' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'draft' then
    null;
  elsif v_invoice.status = 'issued' and v_invoice.amount_paid = 0 then
    null;
  else
    raise exception 'cannot_cancel_invoice_with_payments' using errcode = 'P0001';
  end if;
  -- B6-F6 / R1-6: checked on the locked row, after the eligibility rules, so it only narrows who may cancel.
  if v_invoice.status <> 'draft' and not app.can_module('invoices', 'admin') then
    raise exception 'cancel_issued_requires_admin' using errcode = 'P0001';
  end if;

  select lead_metadata_id into v_lead_metadata_id from public.sales_opportunities where id = v_invoice.opportunity_id;

  perform set_config('app.invoice_trusted_write', 'on', true);
  update public.invoices
  set status = 'cancelled', cancelled_at = now(), updated_at = now()
  where id = p_invoice_id;

  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoices', p_invoice_id::text,
    format('Invoice %s cancelled%s', v_invoice.invoice_no, case when p_reason is not null and length(trim(p_reason)) > 0 then ': ' || p_reason else '' end),
    jsonb_build_object('invoice_id', p_invoice_id, 'reason', p_reason));

  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id)
  values (v_lead_metadata_id, v_invoice.opportunity_id, v_invoice.quotation_id, 'invoice_cancelled',
    format('%s cancelled%s', v_invoice.invoice_no, case when p_reason is not null and length(trim(p_reason)) > 0 then ': ' || p_reason else '' end), v_actor);

  return jsonb_build_object('status', 'cancelled', 'invoice_id', p_invoice_id);
end;
$function$;

do $w2m4_post$
begin
  if md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure)) <> '33c5d03f97c91c6fee7d0bb30ac72cc4' then
    raise exception 'w2_m4_postcondition_failed: unexpected cancel_invoice_unguarded definition' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure)) <> '9d3ea5d5a9ba5f5ceb8a5f683aff5648'
     or has_function_privilege('anon', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.cancel_invoice(uuid,text)', 'EXECUTE') then
    raise exception 'w2_m4_postcondition_failed: unexpected wrapper or ACL' using errcode = 'P0001';
  end if;
end;
$w2m4_post$;
