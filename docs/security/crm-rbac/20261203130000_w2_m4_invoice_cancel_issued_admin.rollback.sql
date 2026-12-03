-- Rollback of 20261203130000_w2_m4_invoice_cancel_issued_admin (SF-FT02 W2-M4).
-- Restores public.cancel_invoice_unguarded to the pre-W2 definition f9293065 exactly: an issued, unpaid invoice can again
-- be cancelled with invoices=edit. Run as ONE transaction as postgres, AFTER the application rollback. Refuses with
-- nothing changed unless the W2-M4 definition is in place. The wrapper public.cancel_invoice (9d3ea5d5) is not touched.
set local lock_timeout = '5s';

do $rb$
begin
  if md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure)) <> '33c5d03f97c91c6fee7d0bb30ac72cc4' then
    raise exception 'w2_m4_rollback_refused: the W2-M4 definition is not in place - nothing changed' using errcode = 'P0001';
  end if;
end;
$rb$;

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

do $rb$
begin
  if md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure)) <> 'f9293065ea24240359d176eaa2ac1a2a'
     or md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure)) <> '9d3ea5d5a9ba5f5ceb8a5f683aff5648'
     or has_function_privilege('anon', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE') then
    raise exception 'w2_m4_rollback_failed: unexpected definition or ACL after the restore' using errcode = 'P0001';
  end if;
end;
$rb$;
