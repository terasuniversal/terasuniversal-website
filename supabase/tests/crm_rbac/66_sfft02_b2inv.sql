-- SF-FT02 W1 B2-INV database checks (OWNER-CRM-B2-INV-LOCAL-20261202; local Docker fixture only, synthetic data).
-- Runs after 10_seed .. 60_t1. stg.b2 = 'post' asserts the migrated state (20261202110000); anything else asserts the
-- unchanged pre-state. Every financial assertion is made against the real RPCs; nothing here bypasses a guard.
\set ON_ERROR_STOP on

-- S-A personas (Website §65): an admin without Custom Module Access, and an editor with an explicit invoices=admin grant.
insert into rbac_test.persona values
 ('AI', 'aaaaaaaa-0000-4000-8000-000000000051', 'admin',  true, false, '{}', 'Admin, role default access (no Custom Module Access)'),
 ('FA', 'aaaaaaaa-0000-4000-8000-000000000052', 'editor', true, true,  '{"invoices":"admin"}', 'Editor with an explicit Invoices Admin grant');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@rbac.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'RBAC ' || code)
from rbac_test.persona where code in ('AI', 'FA');
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = x.acl
from rbac_test.persona x where x.uid = p.id and x.code in ('AI', 'FA');
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from rbac_test.persona x, jsonb_each(x.modules) m where x.code in ('AI', 'FA');

create or replace function rbac_test.b2_check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when p_ok then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

-- Runs p_sql as persona p_code (API role), keeping the subtransaction; returns 'ok', 'ok:<value>' or 'err:<sqlstate>:<message>'.
create or replace function rbac_test.b2_as(p_code text, p_sql text) returns text language plpgsql as $$
declare v text; v_state text; v_msg text;
begin
  begin
    perform rbac_test.claims(p_code);
    execute format('set local role %I', case p_code when 'AN' then 'anon' when 'SR' then 'service_role' else 'authenticated' end);
    execute p_sql into v;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return 'ok' || coalesce(':' || v, '');
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return 'err:' || v_state || ':' || left(v_msg, 80);
  end;
end $$;

-- An issued invoice of p_amount, created as SA through the real RPCs.
create or replace function rbac_test.b2_issued_invoice(p_name text, p_amount numeric) returns uuid language plpgsql as $$
declare v_q uuid; v_inv uuid;
begin
  perform rbac_test.claims('SA');
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by, subtotal, total)
    values (rbac_test.new_opp(p_name), 'RBAC Sdn Bhd', 'draft', 'aaaaaaaa-0000-4000-8000-000000000001', p_amount, p_amount) returning id into v_q;
  insert into public.sales_quotation_items (quotation_id, description, quantity, unit_price) values (v_q, p_name || ' line', 1, p_amount);
  update public.sales_quotations set status = 'sent', sent_at = now() where id = v_q;
  perform public.accept_quotation(v_q);
  v_inv := public.create_invoice_from_quotation(v_q);
  perform public.issue_invoice(v_inv);
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  return v_inv;
end $$;

-- A pending ToyyibPay attempt on p_invoice (as record_toyyibpay_bill would leave it).
create or replace function rbac_test.b2_attempt(p_invoice uuid, p_amount numeric, p_bill text) returns uuid language sql as $$
  insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
  values (gen_random_uuid(), p_invoice, 'toyyibpay', p_amount, 'MYR', 'pending', p_bill, 'https://dev.toyyibpay.com/' || p_bill, 'aaaaaaaa-0000-4000-8000-000000000001')
  returning id;
$$;

create or replace function rbac_test.b2_invariants() returns text language sql as $$
  select format('mismatch=%s paid_with_balance=%s total_mismatch=%s',
    (select count(*) from public.invoices i where i.amount_paid <> coalesce((select sum(amount) from public.invoice_payments p where p.invoice_id = i.id and p.status = 'successful'), 0)),
    (select count(*) from public.invoices where status = 'paid' and balance_due <> 0),
    (select count(*) from public.invoices where balance_due <> grand_total - amount_paid));
$$;

do $b2$
declare
  v_post boolean := current_setting('stg.b2', true) = 'post';
  v_iss uuid; v_part uuid; v_canc uuid; v_paid uuid; v_dup uuid; v_s1 uuid;
  v_a uuid; v_r text; v_n bigint; r record; v_inv0 text;
begin
  v_inv0 := rbac_test.b2_invariants();
  perform rbac_test.b2_check('INV baseline invariants hold', v_inv0 = 'mismatch=0 paid_with_balance=0 total_mismatch=0', v_inv0);

  v_iss := rbac_test.b2_issued_invoice('B2 issued', 500);
  v_part := rbac_test.b2_issued_invoice('B2 partial', 600);
  v_canc := rbac_test.b2_issued_invoice('B2 cancelled', 700);
  v_paid := rbac_test.b2_issued_invoice('B2 paid', 300);
  v_dup := rbac_test.b2_issued_invoice('B2 duplicate', 400);
  v_s1 := rbac_test.b2_issued_invoice('B2 retry', 250);
  -- partially paid / paid / cancelled states through the real RPCs
  v_r := rbac_test.b2_as('SA', format('select public.record_manual_payment(%L::uuid, %L, null, 100, current_date, %L, null, gen_random_uuid())::text', v_part, 'bank_transfer', 'B2-PART-1'));
  perform rbac_test.b2_check('FIX partially paid invoice', v_r like 'ok%' and (select status from public.invoices where id = v_part) = 'partially_paid', v_r);
  v_r := rbac_test.b2_as('SA', format('select public.record_manual_payment(%L::uuid, %L, null, 300, current_date, %L, null, gen_random_uuid())::text', v_paid, 'bank_transfer', 'B2-PAID-1'));
  perform rbac_test.b2_check('FIX paid invoice', v_r like 'ok%' and (select status from public.invoices where id = v_paid) = 'paid', v_r);
  v_r := rbac_test.b2_as('SA', format('select public.cancel_invoice(%L::uuid, %L)::text', v_canc, 'b2 fixture'));
  perform rbac_test.b2_check('FIX cancelled invoice', v_r like 'ok%' and (select status from public.invoices where id = v_canc) = 'cancelled', v_r);

  if v_post then
    -- 1. Fixed reasons only; no default.
    v_a := rbac_test.b2_attempt(v_iss, 500, 'B2ISS1');
    v_r := rbac_test.b2_as('SA', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'because'));
    perform rbac_test.b2_check('R invalid reason refused', v_r like 'err:P0001:invalid_supersede_reason%', v_r);
    v_r := rbac_test.b2_as('SA', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, null::text)::text', v_a));
    perform rbac_test.b2_check('R null reason refused', v_r like 'err:P0001:invalid_supersede_reason%', v_r);
    perform rbac_test.b2_check('R no default on p_reason', (select pronargdefaults from pg_proc where oid = 'public.mark_toyyibpay_attempt_superseded(uuid,text)'::regprocedure) = 0);

    -- 2. invoice_cancellation_bill_inactivated: draft/issued with nothing paid; invoices edit (same as cancel_invoice today).
    for r in select * from (values ('RD', 'err:P0001:not_authorized'), ('DA', 'err:P0001:not_authorized'), ('AN', 'err:42501')) v(code, expect) loop
      v_r := rbac_test.b2_as(r.code, format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancellation_bill_inactivated'));
      perform rbac_test.b2_check('C ' || r.code || ' refused', v_r like r.expect || '%', v_r);
    end loop;
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancellation_bill_inactivated'));
    perform rbac_test.b2_check('C FS (invoices edit) supersedes for cancellation', v_r like 'ok%' and (select status from public.invoice_payments where id = v_a) = 'superseded'
      and (select metadata->>'superseded_reason' from public.invoice_payments where id = v_a) = 'invoice_cancellation_bill_inactivated', v_r);
    perform rbac_test.b2_check('C audit row carries the reason', exists (select 1 from public.audit_logs where entity_type = 'invoice_payments' and entity_id = v_a::text
      and metadata->>'reason' = 'invoice_cancellation_bill_inactivated' and summary like '%invoice cancellation; bill inactivated%'));
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancellation_bill_inactivated'));
    perform rbac_test.b2_check('C second supersede refused (attempt not pending)', v_r like 'err:P0001:attempt_not_pending%', v_r);
    v_a := rbac_test.b2_attempt(v_part, 500, 'B2PART1');
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancellation_bill_inactivated'));
    perform rbac_test.b2_check('C partially paid invoice refused', v_r like 'err:P0001:invoice_state_mismatch%', v_r);

    -- 3. invoice_cancelled_bill_inactive (S-A): app.can_module('invoices','admin'); cancelled invoice only.
    v_a := rbac_test.b2_attempt(v_canc, 700, 'B2CANC1');
    for r in select * from (values ('RD'), ('FS'), ('DA'), ('SS'), ('TO')) v(code) loop
      v_r := rbac_test.b2_as(r.code, format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancelled_bill_inactive'));
      perform rbac_test.b2_check('S-A ' || r.code || ' refused for the stale-link reason', v_r like 'err:P0001:not_authorized%' and (select status from public.invoice_payments where id = v_a) = 'pending', v_r);
    end loop;
    v_r := rbac_test.b2_as('AN', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancelled_bill_inactive'));
    perform rbac_test.b2_check('S-A anon refused', v_r like 'err:42501%', v_r);
    v_r := rbac_test.b2_as('SA', format('select public.mark_toyyibpay_attempt_superseded_unguarded(%L::uuid, %L)::text', v_a, 'invoice_cancelled_bill_inactive'));
    perform rbac_test.b2_check('S-A unguarded function not callable by authenticated', v_r like 'err:42501%', v_r);
    -- the refused callers left v_a pending: FA closes it; AI and SA each close a fresh attempt (one pending per invoice)
    for r in select * from (values ('FA'), ('AI'), ('SA')) v(code) loop
      if r.code <> 'FA' then v_a := rbac_test.b2_attempt(v_canc, 700, 'B2CANC' || r.code); end if;
      v_r := rbac_test.b2_as(r.code, format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancelled_bill_inactive'));
      perform rbac_test.b2_check('S-A ' || r.code || ' closes the stale link', v_r like 'ok%' and (select status from public.invoice_payments where id = v_a) = 'superseded'
        and (select metadata->>'superseded_reason' from public.invoice_payments where id = v_a) = 'invoice_cancelled_bill_inactive', v_r);
    end loop;
    v_a := rbac_test.b2_attempt(v_dup, 400, 'B2DUPX');
    v_r := rbac_test.b2_as('SA', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'invoice_cancelled_bill_inactive'));
    perform rbac_test.b2_check('S-A stale-link reason refused on an issued invoice', v_r like 'err:P0001:invoice_state_mismatch%', v_r);
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid)::text', v_a));  -- close it through the real RPC

    -- 4. manual_payment_recorded via the unchanged 1-arg wrapper (N-7: issued/partially_paid only).
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid)::text', (select id from public.invoice_payments where invoice_id = v_part and status = 'pending')));
    perform rbac_test.b2_check('M 1-arg on partially paid: superseded as manual_payment_recorded', v_r like 'ok%'
      and exists (select 1 from public.invoice_payments where invoice_id = v_part and metadata->>'superseded_reason' = 'manual_payment_recorded'), v_r);
    v_a := rbac_test.b2_attempt(v_paid, 1, 'B2PAID1');
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid)::text', v_a));
    perform rbac_test.b2_check('M 1-arg on a paid invoice refused (N-7)', v_r like 'err:P0001:invoice_state_mismatch%', v_r);
    v_r := rbac_test.b2_as('RD', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid)::text', gen_random_uuid()));
    perform rbac_test.b2_check('M 1-arg RD (role default) refused as before', v_r like 'err:P0001:not_authorized%', v_r);

    -- 5. Callback event types: four new ones accepted (service role only), unknown refused.
    for r in select * from (values ('provider_unsuccessful'), ('amount_mismatch'), ('multiple_successful'), ('refno_mismatch'), ('verification_failed')) v(t) loop
      v_r := rbac_test.b2_as('SR', format('select public.log_toyyibpay_callback_event(null, %L, %L::jsonb)::text', r.t, '{"billcode":"B2"}'));
      perform rbac_test.b2_check('E ' || r.t || ' accepted', v_r like 'ok%', v_r);
    end loop;
    v_r := rbac_test.b2_as('SR', format('select public.log_toyyibpay_callback_event(null, %L, null)::text', 'paid_somehow'));
    perform rbac_test.b2_check('E unknown type refused', v_r like 'err:P0001:invalid_event_type%', v_r);
    v_r := rbac_test.b2_as('SA', format('select public.log_toyyibpay_callback_event(null, %L, null)::text', 'amount_mismatch'));
    perform rbac_test.b2_check('E authenticated cannot write callback events', v_r like 'err:42501%', v_r);
  else
    perform rbac_test.b2_check('PRE 2-arg supersede absent', to_regprocedure('public.mark_toyyibpay_attempt_superseded(uuid,text)') is null);
    v_r := rbac_test.b2_as('SR', format('select public.log_toyyibpay_callback_event(null, %L, null)::text', 'provider_unsuccessful'));
    perform rbac_test.b2_check('PRE new event type refused', v_r like 'err:P0001:invalid_event_type%', v_r);
  end if;

  -- 6. Payment integrity through the real callback RPCs (unchanged by B2-INV; proven at pre and post).
  -- 6a. Late successful payment on a CANCELLED invoice (the SF-19 shape): evidence kept, nothing booked.
  v_a := rbac_test.b2_attempt(v_canc, 700, 'B2LATE1');
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 700, %L, null, now(), %L::jsonb)::text', v_a, 'B2LATE1', 'TX-LATE-1', '{}'));
  perform rbac_test.b2_check('L late success on cancelled invoice -> reconciliation_required', v_r like '%reconciliation_required%', v_r);
  perform rbac_test.b2_check('L nothing booked: attempt pending, invoice cancelled, amount_paid 0',
    (select status from public.invoice_payments where id = v_a) = 'pending' and (select status from public.invoices where id = v_canc) = 'cancelled'
    and (select amount_paid from public.invoices where id = v_canc) = 0 and not exists (select 1 from public.invoice_payments where invoice_id = v_canc and status = 'successful'));

  -- 6b. Duplicate callback (same transaction) and a different transaction after success.
  v_a := rbac_test.b2_attempt(v_dup, 400, 'B2DUP1');
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 400, %L, null, now(), %L::jsonb)::text', v_a, 'B2DUP1', 'TX-DUP-1', '{}'));
  perform rbac_test.b2_check('D first callback finalizes', v_r like '%finalized%' and (select status from public.invoices where id = v_dup) = 'paid', v_r);
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 400, %L, null, now(), %L::jsonb)::text', v_a, 'B2DUP1', 'TX-DUP-1', '{}'));
  perform rbac_test.b2_check('D replay ignored', v_r like '%duplicate_ignored%', v_r);
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 400, %L, null, now(), %L::jsonb)::text', v_a, 'B2DUP1', 'TX-DUP-2', '{}'));
  perform rbac_test.b2_check('D different transaction -> reconciliation_required', v_r like '%reconciliation_required%', v_r);
  perform rbac_test.b2_check('D booked exactly once', (select amount_paid from public.invoices where id = v_dup) = 400
    and (select count(*) from public.invoice_payments where invoice_id = v_dup and status = 'successful') = 1);

  -- 6c. Amount above the balance is never booked.
  v_a := rbac_test.b2_attempt(v_iss, 500, 'B2OVER1');
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 900, %L, null, now(), %L::jsonb)::text', v_a, 'B2OVER1', 'TX-OVER-1', '{}'));
  perform rbac_test.b2_check('O amount above balance not booked', v_r like '%amount_exceeds_balance%' and (select amount_paid from public.invoices where id = v_iss) = 0, v_r);
  v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid)::text', v_a));  -- close it through the real RPC
  perform rbac_test.b2_check('O over-balance attempt closed by the 1-arg wrapper', v_r like 'ok%', v_r);

  -- 6d. S-1: an attempt left PENDING after an unsuccessful try still settles when the retry on the same bill succeeds.
  v_a := rbac_test.b2_attempt(v_s1, 250, 'B2RETRY1');
  v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 250, %L, null, now(), %L::jsonb)::text', v_a, 'B2RETRY1', 'TX-RETRY-OK', '{}'));
  perform rbac_test.b2_check('S1 retry success on a pending attempt finalizes', v_r like '%finalized%' and (select status from public.invoices where id = v_s1) = 'paid', v_r);

  -- 6e. Cancellation is refused while a link is pending, and while money is booked.
  v_a := rbac_test.b2_attempt(v_iss, 500, 'B2CANCBLK');
  v_r := rbac_test.b2_as('FS', format('select public.cancel_invoice(%L::uuid, %L)::text', v_iss, 'x'));
  perform rbac_test.b2_check('X cancel refused with a pending link', v_r like 'err:P0001:active_toyyibpay_attempt%', v_r);
  v_r := rbac_test.b2_as('FS', format('select public.cancel_invoice(%L::uuid, %L)::text', v_dup, 'x'));
  perform rbac_test.b2_check('X cancel refused on a paid invoice', v_r like 'err:P0001:cannot_cancel_invoice_with_payments%', v_r);

  v_r := rbac_test.b2_invariants();
  perform rbac_test.b2_check('INV invariants hold after every flow', v_r = 'mismatch=0 paid_with_balance=0 total_mismatch=0', v_r);

  -- 7. ACL (post only).
  if v_post then
    perform rbac_test.b2_check('ACL 2-arg wrapper authenticated only',
      has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded(uuid,text)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded(uuid,text)', 'EXECUTE'));
    perform rbac_test.b2_check('ACL 2-arg unguarded no client role',
      not has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE'));
    perform rbac_test.b2_check('ACL callback logger service_role only',
      has_function_privilege('service_role', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.log_toyyibpay_callback_event(uuid,text,jsonb)', 'EXECUTE'));
    perform rbac_test.b2_check('ACL audit RPCs still closed to clients',
      not has_function_privilege('authenticated', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'public.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE'));
  end if;
end;
$b2$;
