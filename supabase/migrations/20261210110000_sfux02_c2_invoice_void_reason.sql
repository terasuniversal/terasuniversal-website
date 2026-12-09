-- SF-UX02 Phase C M-C2: a mandatory reason and the cancelling user on every invoice void (D-C-3, D-C-8; package v1
-- §C M-C2, addendum §383 C-3/C-4/C-5/C-8). Approval: OWNER-CRM-GO-C-LOCAL-v2-20261209. LOCAL FILE ONLY until separate
-- GO-Git/Staging/Prod.
-- Changes (one logical change: invoice cancellation records why and who):
--  1. invoices.cancellation_reason text, invoices.cancelled_by uuid (FK profiles, covering index).
--  2. app.enforce_invoice_financial_immutability: both columns change only in the trusted transition into cancelled,
--     and that transition needs a 10..500 reason and cancelled_by (C-5, N-08). C-3 decision: a rule on the transition,
--     NOT the package's NOT VALID table CHECK, because app.recompute_invoice_balance() rewrites cancelled invoices
--     (updated_at) whenever an attempt on them changes (SF-19 supersede after cancel); a CHECK would make that fail for
--     every invoice cancelled before M-C2 without a reason. Runtime proof: R-20 in 30_c2_suite.sql.
--  3. public.cancel_invoice_unguarded: reason btrim 10..500 (cancellation_reason_required) checked last, after every
--     existing refusal on the locked row; writes both columns; audit/activity carry the trimmed reason and the actor. Signature, ACL and
--     every existing refusal (active_toyyibpay_attempt, cannot_cancel_invoice_with_payments, cancel_issued_requires_admin)
--     unchanged. public.cancel_invoice (wrapper) unchanged; its md5 is asserted.
-- Guarded: both functions must hold the Staging baseline bodies (package §A1) or already the M-C2 bodies (re-run =
-- no-op). Anything else = STOP, nothing changed. Legacy cancelled invoices are not backfilled.
-- Rollback: docs/security/crm-rbac/20261210110000_sfux02_c2_invoice_void_reason.rollback.sql (columns kept).

set local lock_timeout = '15s';

do $c2_pre$
begin
  if md5(pg_get_functiondef(to_regprocedure('app.enforce_invoice_financial_immutability()'))) is distinct from 'ea3ecd03a2e7c23719cfa04f2224daa7'
     and md5(pg_get_functiondef(to_regprocedure('app.enforce_invoice_financial_immutability()'))) is distinct from '0a6ea11584e4068021493a56412662e1' then
    raise exception 'c2_precondition_failed: unexpected enforce_invoice_financial_immutability body - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef(to_regprocedure('public.cancel_invoice_unguarded(uuid,text)'))) is distinct from '33c5d03f97c91c6fee7d0bb30ac72cc4'
     and md5(pg_get_functiondef(to_regprocedure('public.cancel_invoice_unguarded(uuid,text)'))) is distinct from '82810aa0a62b65ed263ecb437ddd9d5d' then
    raise exception 'c2_precondition_failed: unexpected cancel_invoice_unguarded body - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef(to_regprocedure('public.cancel_invoice(uuid,text)'))) is distinct from '9d3ea5d5a9ba5f5ceb8a5f683aff5648' then
    raise exception 'c2_precondition_failed: unexpected cancel_invoice wrapper - nothing changed' using errcode = 'P0001';
  end if;
end;
$c2_pre$;

alter table public.invoices add column if not exists cancellation_reason text;
alter table public.invoices add column if not exists cancelled_by uuid references public.profiles(id);
create index if not exists idx_invoices_cancelled_by on public.invoices (cancelled_by) where cancelled_by is not null;
CREATE OR REPLACE FUNCTION app.enforce_invoice_financial_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_trusted boolean := coalesce(current_setting('app.invoice_trusted_write', true), '') = 'on';
begin
  if new.quotation_id is distinct from old.quotation_id
     or new.opportunity_id is distinct from old.opportunity_id
     or new.company_id is distinct from old.company_id
     or new.quotation_number_snapshot is distinct from old.quotation_number_snapshot
     or new.customer_company_name is distinct from old.customer_company_name
     or new.customer_contact_name is distinct from old.customer_contact_name
     or new.customer_registration_no is distinct from old.customer_registration_no
     or new.customer_email is distinct from old.customer_email
     or new.customer_phone is distinct from old.customer_phone
     or new.training_service_address_snapshot is distinct from old.training_service_address_snapshot
     or new.currency is distinct from old.currency
     or new.subtotal is distinct from old.subtotal
     or new.discount_amount is distinct from old.discount_amount
     or new.taxable_amount is distinct from old.taxable_amount
     or new.tax_rate is distinct from old.tax_rate
     or new.tax_amount is distinct from old.tax_amount
     or new.grand_total is distinct from old.grand_total
     or new.sst_applicable is distinct from old.sst_applicable
     or new.tax_label_snapshot is distinct from old.tax_label_snapshot
     or new.tax_basis_snapshot is distinct from old.tax_basis_snapshot
     or new.sst_registration_number_snapshot is distinct from old.sst_registration_number_snapshot
     or new.sst_effective_date_snapshot is distinct from old.sst_effective_date_snapshot
  then
    raise exception 'invoice_financial_fields_immutable' using errcode = 'P0001';
  end if;

  if old.status <> 'draft' and (
       new.billing_name is distinct from old.billing_name
    or new.billing_company is distinct from old.billing_company
    or new.billing_registration_no is distinct from old.billing_registration_no
    or new.billing_address is distinct from old.billing_address
    or new.billing_email is distinct from old.billing_email
    or new.billing_phone is distinct from old.billing_phone
    or new.invoice_date is distinct from old.invoice_date
    or new.due_date is distinct from old.due_date
    or new.notes is distinct from old.notes
    or new.payment_terms is distinct from old.payment_terms
  ) then
    raise exception 'invoice_presentation_fields_immutable_after_issue' using errcode = 'P0001';
  end if;

  if not v_trusted and (
       new.status is distinct from old.status
    or new.amount_paid is distinct from old.amount_paid
    or new.balance_due is distinct from old.balance_due
    or new.issued_at is distinct from old.issued_at
    or new.paid_at is distinct from old.paid_at
    or new.cancelled_at is distinct from old.cancelled_at
  ) then
    raise exception 'invoice_system_fields_require_controlled_path' using errcode = 'P0001';
  end if;

  -- SF-UX02 M-C2 (C-3, C-5, N-08): cancellation_reason and cancelled_by are written only by the transition into
  -- cancelled, through the trusted path, and that transition must carry a 10..500 character reason and the cancelling
  -- user. This is a rule on the transition, not a table CHECK: rows cancelled before M-C2 keep no reason and stay
  -- writable by the trusted recompute/receipt paths (R-20).
  if (new.cancellation_reason is distinct from old.cancellation_reason or new.cancelled_by is distinct from old.cancelled_by)
     and not (v_trusted and old.status <> 'cancelled' and new.status = 'cancelled') then
    raise exception 'invoice_cancellation_fields_immutable' using errcode = 'P0001';
  end if;
  if old.status <> 'cancelled' and new.status = 'cancelled'
     and (char_length(btrim(coalesce(new.cancellation_reason, ''))) not between 10 and 500 or new.cancelled_by is null) then
    raise exception 'cancellation_reason_required' using errcode = 'P0001';
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.cancel_invoice_unguarded(p_invoice_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
 SET lock_timeout TO '15s'
AS $function$
declare
  v_invoice record;
  v_lead_metadata_id uuid;
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_reason text := btrim(coalesce(p_reason, ''));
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

  -- SF-UX02 M-C2 (D-C-3, C-4): a 10..500 character reason is mandatory. Checked last, on the locked row, so it only
  -- narrows: every existing refusal above keeps its precedence.
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then
    raise exception 'cancellation_reason_required' using errcode = 'P0001';
  end if;

  select lead_metadata_id into v_lead_metadata_id from public.sales_opportunities where id = v_invoice.opportunity_id;

  perform set_config('app.invoice_trusted_write', 'on', true);
  update public.invoices
  set status = 'cancelled', cancelled_at = now(), cancellation_reason = v_reason, cancelled_by = v_actor, updated_at = now()
  where id = p_invoice_id;

  perform public.log_event_as_service(v_actor, v_actor_email, 'update'::audit_action, 'invoices', p_invoice_id::text,
    format('Invoice %s cancelled: %s', v_invoice.invoice_no, v_reason),
    jsonb_build_object('invoice_id', p_invoice_id, 'reason', v_reason, 'cancelled_by', v_actor));

  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id)
  values (v_lead_metadata_id, v_invoice.opportunity_id, v_invoice.quotation_id, 'invoice_cancelled',
    format('%s cancelled: %s', v_invoice.invoice_no, v_reason), v_actor);

  return jsonb_build_object('status', 'cancelled', 'invoice_id', p_invoice_id);
end;
$function$
;

do $c2_post$
begin
  if md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> '0a6ea11584e4068021493a56412662e1'
     or md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure)) <> '82810aa0a62b65ed263ecb437ddd9d5d'
     or md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure)) <> '9d3ea5d5a9ba5f5ceb8a5f683aff5648' then
    raise exception 'c2_postcondition_failed: function bodies not as designed - rolled back' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cancel_invoice(uuid,text)', 'EXECUTE') then
    raise exception 'c2_postcondition_failed: cancel_invoice ACL changed - rolled back' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_constraint where conrelid = 'public.invoices'::regclass and conname = 'invoices_cancel_reason_required') then
    raise exception 'c2_postcondition_failed: table CHECK present, C-3 decision is the transition rule - rolled back' using errcode = 'P0001';
  end if;
end;
$c2_post$;