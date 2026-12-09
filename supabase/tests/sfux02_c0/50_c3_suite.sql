-- SF-UX02 Phase C wave 2 (C3, M-C3a + M-C3b) runtime cases. OWNER-CRM-GO-C-LOCAL-v2-20261209. Synthetic data only.
-- Runs after 10_c0_suite.sql, 20_c1_suite.sql and 30_c2_suite.sql in the same transaction (c0t helpers, personas).
-- Without M-C3 (RED) the new cases fail; the C3-R19 lines must read the same with and without M-C3 (C-2 comparison).
-- New columns are read through to_jsonb() so the suite also runs where M-C3a is absent.

-- AI: Admin role with Invoices Admin = the only non-super-admin persona C-6 allows to void & revise. AD (Admin without
-- Invoices Admin) and IA (Invoices Admin without the Admin role) must both be refused.
insert into c0t.persona values
 ('AI', 'cccccccc-0000-4000-8000-000000000009', 'admin', '{"invoices":"admin","sales_quotations":"view"}', 'Admin with invoices admin');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@c0.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'C0 ' || code) from c0t.persona where code = 'AI';
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = true, access_control_enabled = true from c0t.persona x where x.uid = p.id and x.code = 'AI';
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from c0t.persona x, jsonb_each(x.modules) m where x.code = 'AI';

-- A payment with its own reference (record_manual_payment refuses a repeated reference on one invoice).
create function c0t.c3_pay(p_inv uuid, p_amount numeric) returns void language plpgsql as $$
begin
  perform c0t.claims('SA');
  perform public.record_manual_payment(p_inv, 'bank_transfer', null, p_amount, current_date, 'C3-' || left(gen_random_uuid()::text, 8), null, gen_random_uuid());
  perform c0t.unclaim();
end $$;

create function c0t.c3_pgk(p_code text, p_sql text) returns text language plpgsql as $$
-- Runs p_sql as postgres with p_code's claims and keeps the effect; 'ok' or 'err:<sqlstate>:<message prefix>'.
begin
  perform c0t.claims(p_code);
  begin
    execute p_sql;
  exception when others then
    perform c0t.unclaim();
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60);
  end;
  perform c0t.unclaim();
  return 'ok';
end $$;

-- An open opportunity with two sent quotations A and C; A accepted (opportunity won) and invoiced (issued if p_issue).
create function c0t.c3_pair(p_issue boolean) returns jsonb language plpgsql as $$
declare v_lead uuid; v_opp uuid; v_a uuid; v_c uuid; v_inv uuid; v_tag text := left(replace(gen_random_uuid()::text, '-', ''), 8);
begin
  perform c0t.claims('SA');
  v_lead := public.create_internal_sales_lead('C3 ' || v_tag, 'c3' || v_tag || '@c0.invalid', null, 'C3 Sdn Bhd', 'WAH', null, null, null, null);
  v_opp := public.convert_lead_to_opportunity(v_lead, 'C3 Opp ' || v_tag, current_date + 30, 100);
  v_a := public.create_quotation_with_items(v_opp, '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  v_c := public.create_quotation_with_items(v_opp, '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  perform public.mark_quotation_sent(v_a);
  perform public.mark_quotation_sent(v_c);
  perform public.accept_quotation(v_a);
  v_inv := public.create_invoice_from_quotation(v_a);
  if p_issue then perform public.issue_invoice(v_inv); end if;
  perform c0t.unclaim();
  return jsonb_build_object('opp', v_opp, 'a', v_a, 'c', v_c, 'inv', v_inv);
end $$;

create function c0t.c3_vr(p_inv uuid, p_reason text) returns text language sql as $$
  select format('select public.void_and_revise_invoice(%L, %L)', p_inv, p_reason)
$$;
create function c0t.c3_qrow(p_q uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('status', q.status, 'marker', to_jsonb(q) ->> 'void_and_revise_invoice_id', 'by', to_jsonb(q) ->> 'cancelled_by',
    'reason', q.cancellation_reason) from public.sales_quotations q where q.id = p_q
$$;
create function c0t.c3_latest(p_q uuid) returns uuid language sql stable as $$
  select r.id from public.sales_quotations r join public.sales_quotations q on q.quotation_no = r.quotation_no
  where q.id = p_q order by r.revision_no desc limit 1
$$;
-- The document minus the fields a cancellation may change: what R-10 requires to stay identical.
create function c0t.c3_inv_doc(p_inv uuid) returns jsonb language sql stable as $$
  select to_jsonb(i) - array['status', 'cancelled_at', 'cancellation_reason', 'cancelled_by', 'updated_at'] from public.invoices i where i.id = p_inv
$$;
create function c0t.c3_q_doc(p_q uuid) returns jsonb language sql stable as $$
  select to_jsonb(q) - array['status', 'cancelled_at', 'cancellation_reason', 'cancelled_by', 'void_and_revise_invoice_id', 'updated_at']
  from public.sales_quotations q where q.id = p_q
$$;

-- A training handoff (p_registration = false: an open schedule) or only an active registration (p_registration = true:
-- a cancelled schedule with a registered participant), linked to the opportunity. Fixture rows, triggers off.
create function c0t.c3_handoff(p_opp uuid, p_registration boolean) returns void language plpgsql as $$
declare v_cs uuid; v_p uuid;
begin
  set local session_replication_role = replica;
  insert into public.course_schedules (course_id, start_date, end_date, capacity, source_opportunity_id, status)
  values ((select id from public.courses limit 1), current_date + 10, current_date + 11, 10, p_opp,
          case when p_registration then 'cancelled' else 'open' end::public.schedule_status)
  returning id into v_cs;
  if p_registration then
    insert into public.participants (full_name) values ('C3 Fixture Participant') returning id into v_p;
    insert into public.schedule_participants (schedule_id, participant_id, registration_status) values (v_cs, v_p, 'registered');
  end if;
  set local session_replication_role = origin;
end $$;

-- R-19 / C-2: the two-argument reversal as postgres with p_code's claims. Returns the error, or the resulting state;
-- always undone, so each case starts from the same fixture.
create function c0t.c3_rev(p_code text, p_opp uuid, p_reason text) returns text language plpgsql as $$
declare v_out text; v_n0 int;
begin
  select count(*) into v_n0 from public.sales_activity where opportunity_id = p_opp;
  perform c0t.claims(p_code);
  begin
    execute format('select public.reverse_won_opportunity(%L, %L)', p_opp, p_reason);
    select 'ok|q=' || string_agg(q.status || '/' || coalesce(q.cancellation_reason, '-') || '/' || coalesce(to_jsonb(q) ->> 'cancelled_by', '-')
                                 || '/' || coalesce(to_jsonb(q) ->> 'void_and_revise_invoice_id', '-'), ',' order by q.status, q.revision_no)
           || '|o=' || (select o.stage || '/' || coalesce(o.cancellation_reason, '-') from public.sales_opportunities o where o.id = p_opp)
           || '|act=' || ((select count(*) from public.sales_activity where opportunity_id = p_opp) - v_n0)
      into v_out
    from public.sales_quotations q where q.opportunity_id = p_opp;
    raise exception 'c3_undo';
  exception when others then
    perform c0t.unclaim();
    if sqlerrm = 'c3_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60);
  end;
end $$;

do $c3$
declare
  r text; r2 text; p jsonb; o uuid; qa uuid; qc uuid; inv uuid; q2 uuid; inv2 uuid; j jsonb; d0 jsonb; d1 jsonb; w0 timestamptz;
  n0 int; n1 int; k text; s record; v_won timestamptz;
  c_reason text := 'Customer changed the course dates';
  u_ad text := 'cccccccc-0000-4000-8000-000000000009';
begin
  ---------------------------------------------------------------- R-19 / C-2: reverse mode, same codes and end state
  -- Every case on a fresh fixture; results are compared line for line between the RED and GREEN runs.
  r := c0t.c3_rev('FB', (to_jsonb(c0t.c3_pair(false)) ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19a reverse by a non-admin', r like 'err:42501:forbidden%', r);
  p := c0t.c3_pair(false);
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, '   ');
  perform c0t.check('C3-R19b reverse with a blank reason', r like 'err:P0001:reason_required%', r);
  r := c0t.c3_rev('SA', gen_random_uuid(), c_reason);
  perform c0t.check('C3-R19c reverse of an unknown opportunity', r like 'err:P0001:opportunity_not_found%', r);
  r := c0t.c3_rev('SA', c0t.id('opp_open'), c_reason);
  perform c0t.check('C3-R19d reverse of an open opportunity', r like 'err:P0001:invalid_transition: only a won opportunity%', r);
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19e reverse with a live draft invoice', r like 'err:P0001:invoice_dependency_exists%', r);
  p := c0t.c3_pair(true); perform c0t.c3_pay((p ->> 'inv')::uuid, 40);
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19f reverse with a payment', r like 'err:P0001:payment_dependency_exists%', r);
  p := c0t.c3_pair(false);
  perform c0t.c3_pgk('SA', format('select public.cancel_invoice(%L, %L)', p ->> 'inv', 'Fixture: draft withdrawn'));
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19g reverse with only a cancelled invoice succeeds (quotation and opportunity cancelled, two activity rows)',
    r = 'ok|q=cancelled/' || c_reason || '/-/-,sent/-/-/-|o=cancelled/' || c_reason || '|act=2', r);
  perform c0t.c3_handoff((p ->> 'opp')::uuid, false);
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19h reverse with a training handoff', r like 'err:P0001:training_handoff_dependency_exists%', r);
  p := c0t.c3_pair(false);
  perform c0t.c3_pgk('SA', format('select public.cancel_invoice(%L, %L)', p ->> 'inv', 'Fixture: draft withdrawn'));
  perform c0t.c3_handoff((p ->> 'opp')::uuid, true);
  r := c0t.c3_rev('SA', (p ->> 'opp')::uuid, c_reason);
  perform c0t.check('C3-R19i reverse with an active registration', r like 'err:P0001:registration_dependency_exists%', r);

  ---------------------------------------------------------------- R-18: no client EXECUTE on the reversal
  p := c0t.c3_pair(false);
  r := c0t.try('SA', format($s$select public.reverse_won_opportunity(%L, %L)$s$, p ->> 'opp', c_reason));
  perform c0t.check('C3-R18a reverse_won_opportunity(uuid,text) not executable by authenticated', r like 'err:42501:%', r);
  r := c0t.try('SA', format($s$select public.reverse_won_opportunity(%L, %L, 'reverse', null::uuid)$s$, p ->> 'opp', c_reason));
  perform c0t.check('C3-R18b core reverse_won_opportunity(uuid,text,text,uuid) not executable by authenticated', r like 'err:42501:%', r);
  perform c0t.check('C3-R18c ACL: neither signature executable by anon, authenticated or service_role; void_and_revise_invoice by authenticated only',
    to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)') is not null
    and to_regprocedure('public.void_and_revise_invoice(uuid,text)') is not null
    and not has_function_privilege('authenticated', 'public.reverse_won_opportunity(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.reverse_won_opportunity(uuid,text)', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.reverse_won_opportunity(uuid,text)', 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)'), 'EXECUTE')
    and not has_function_privilege('service_role', to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)'), 'EXECUTE')
    and has_function_privilege('authenticated', to_regprocedure('public.void_and_revise_invoice(uuid,text)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.void_and_revise_invoice(uuid,text)'), 'EXECUTE')
    and not has_function_privilege('service_role', to_regprocedure('public.void_and_revise_invoice(uuid,text)'), 'EXECUTE'));

  ---------------------------------------------------------------- N-11 / C-1: mode and invoice must agree
  p := c0t.c3_pair(false);
  perform c0t.claims('SA');
  r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L, 'undo', null::uuid)$s$, p ->> 'opp', c_reason));
  perform c0t.check('C3-N11a unknown mode refused', r like 'err:22023:invalid_reversal_mode%', r);
  r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L, null, null::uuid)$s$, p ->> 'opp', c_reason));
  perform c0t.check('C3-N11b null mode refused', r like 'err:22023:invalid_reversal_mode%', r);
  r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L, 'reverse', %L::uuid)$s$, p ->> 'opp', c_reason, p ->> 'inv'));
  perform c0t.check('C3-N11c reverse with an invoice refused', r like 'err:22023:invalid_reversal_mode_invoice%', r);
  r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L, 'void_and_revise', null::uuid)$s$, p ->> 'opp', c_reason));
  perform c0t.check('C3-N11d void_and_revise without an invoice refused', r like 'err:22023:invalid_reversal_mode_invoice%', r);
  j := c0t.c3_pair(false); perform c0t.claims('SA');
  r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L, 'void_and_revise', %L::uuid)$s$, p ->> 'opp', c_reason, j ->> 'inv'));
  perform c0t.check('C3-N11e void_and_revise with another opportunity''s invoice refused', r like 'err:P0001:invoice_opportunity_mismatch%', r);
  perform c0t.unclaim();
  perform c0t.check('C3-N11f nothing changed by the refused calls',
    (c0t.c3_qrow((p ->> 'a')::uuid) ->> 'status') = 'accepted' and (select status from public.invoices where id = (p ->> 'inv')::uuid) = 'draft');

  ---------------------------------------------------------------- C-6 / AC-7: who may void & revise
  p := c0t.c3_pair(true); inv := (p ->> 'inv')::uuid;
  foreach k in array array['AD', 'IA', 'FB', 'FT', 'SS', 'VO', 'ED'] loop
    r := c0t.try(k, c0t.c3_vr(inv, c_reason));
    perform c0t.check('C3-C6 ' || k || ' void & revise refused (not Admin with Invoices Admin)', r like 'err:P0001:not_authorized%', r);
  end loop;
  r := c0t.try('SA', c0t.c3_vr(inv, c_reason));
  perform c0t.check('C3-C6 SA void & revise allowed (issued, unpaid)', r = 'rows:1', r);
  r := c0t.try('AI', c0t.c3_vr(inv, c_reason));
  perform c0t.check('C3-C6 AI (Admin + Invoices Admin) void & revise allowed', r = 'rows:1', r);
  perform c0t.check('C3-C6 refused and undone calls changed nothing',
    (select status from public.invoices where id = inv) = 'issued' and (c0t.c3_qrow((p ->> 'a')::uuid) ->> 'status') = 'accepted');

  ---------------------------------------------------------------- Refusals of void & revise
  r := c0t.try('AI', c0t.c3_vr(inv, 'too short'));
  perform c0t.check('C3-VR-a reason under 10 characters refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('AI', c0t.c3_vr(inv, repeat('x', 501)));
  perform c0t.check('C3-VR-b reason over 500 characters refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('AI', c0t.c3_vr(gen_random_uuid(), c_reason));
  perform c0t.check('C3-VR-c unknown invoice refused', r like 'err:P0001:invoice_not_found%', r);
  -- AC-6: a pending ToyyibPay attempt blocks it (fail-closed), before anything is written.
  j := c0t.c3_pair(true);
  insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
  values (gen_random_uuid(), (j ->> 'inv')::uuid, 'toyyibpay', 100, 'MYR', 'pending', 'C3BILL' || left(j ->> 'inv', 6),
          'https://dev.toyyibpay.com/C3', 'cccccccc-0000-4000-8000-000000000001');
  r := c0t.try('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-VR-d pending ToyyibPay attempt refused (active_toyyibpay_attempt)', r like 'err:P0001:active_toyyibpay_attempt%', r);
  -- N-07: an invoice with a successful payment cannot be replaced.
  j := c0t.c3_pair(true); perform c0t.c3_pay((j ->> 'inv')::uuid, 40);
  r := c0t.try('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-N07a partially paid invoice: void & revise refused', r like 'err:P0001:payment_dependency_exists%', r);
  perform c0t.c3_pay((j ->> 'inv')::uuid, 60);
  r := c0t.try('SA', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-N07b paid invoice: void & revise refused', r like 'err:P0001:payment_dependency_exists%', r);
  perform c0t.check('C3-N07c paid invoice and its quotation unchanged',
    (select status || '/' || amount_paid from public.invoices where id = (j ->> 'inv')::uuid) = 'paid/100.00'
    and (c0t.c3_qrow((j ->> 'a')::uuid) ->> 'status') = 'accepted');
  -- Already cancelled invoice: the cancel implementation's own refusal.
  j := c0t.c3_pair(false);
  perform c0t.c3_pgk('SA', format('select public.cancel_invoice(%L, %L)', j ->> 'inv', 'Fixture: draft withdrawn'));
  r := c0t.try('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-VR-e already cancelled invoice refused', r like 'err:P0001:already_cancelled%', r);
  -- R-16: training handoff / active registration block void & revise as they block reverse.
  j := c0t.c3_pair(true); perform c0t.c3_handoff((j ->> 'opp')::uuid, false);
  r := c0t.try('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-R16a training handoff: void & revise refused', r like 'err:P0001:training_handoff_dependency_exists%', r);
  j := c0t.c3_pair(true); perform c0t.c3_handoff((j ->> 'opp')::uuid, true);
  r := c0t.try('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-R16b active registration: void & revise refused', r like 'err:P0001:registration_dependency_exists%', r);
  -- R-02: the accepted quotation with a live invoice is not voided or revised by the other paths.
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, p ->> 'a', c_reason));
  perform c0t.check('C3-R02a void_quotation on the invoiced accepted quotation: use_void_and_revise', r like 'err:P0001:use_void_and_revise%', r);
  r := c0t.try('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, p ->> 'a'));
  perform c0t.check('C3-R02b revision of the invoiced accepted quotation refused', r like 'err:P0001:invalid_transition%', r);

  ---------------------------------------------------------------- R-07 atomicity: a late failure undoes everything
  create function c0t.c3_fail_q_audit() returns trigger language plpgsql as $f$
  begin
    if new.entity_type = 'sales_quotations' then raise exception 'c3_fixture_audit_failure'; end if;
    return new;
  end $f$;
  create trigger c3_fail_q_audit before insert on public.audit_logs for each row execute function c0t.c3_fail_q_audit();
  r := c0t.try('AI', c0t.c3_vr(inv, c_reason));
  drop trigger c3_fail_q_audit on public.audit_logs;
  drop function c0t.c3_fail_q_audit();
  perform c0t.check('C3-R07b failure after the invoice cancel (quotation audit) rolls back the invoice cancel too',
    r like 'err:%c3_fixture_audit_failure%' and (select status from public.invoices where id = inv) = 'issued'
    and (c0t.c3_qrow((p ->> 'a')::uuid) ->> 'status') = 'accepted', r);

  ---------------------------------------------------------------- R-07 / R-13 / C-8 / R-10: the void & revise itself
  qa := (p ->> 'a')::uuid; qc := (p ->> 'c')::uuid; o := (p ->> 'opp')::uuid;
  d0 := c0t.c3_inv_doc(inv); d1 := c0t.c3_q_doc(qa);
  select won_at into v_won from public.sales_opportunities where id = o;
  select count(*) into n0 from public.sales_activity where opportunity_id = o;
  select count(*) into n1 from public.audit_logs where entity_id in (inv::text, qa::text);
  r := c0t.run('AI', c0t.c3_vr(inv, c_reason));
  j := c0t.c3_qrow(qa);
  perform c0t.check('C3-R07a Admin with Invoices Admin: void & revise: invoice and accepted quotation cancelled in one call, opportunity stays won',
    r = 'rows:1'
    and (select status || '/' || cancellation_reason || '/' || (to_jsonb(i) ->> 'cancelled_by') from public.invoices i where i.id = inv) = 'cancelled/' || c_reason || '/' || u_ad
    and j ->> 'status' = 'cancelled' and j ->> 'reason' = c_reason and j ->> 'by' = u_ad and j ->> 'marker' = inv::text
    and (select stage from public.sales_opportunities where id = o) = 'won'
    and (select won_at from public.sales_opportunities where id = o) = v_won, r || ' ' || j::text);
  perform c0t.check('C3-R13 two activity rows naming the documents; audit rows carry reason, actor and the voided invoice (C-8)',
    (select count(*) from public.sales_activity where opportunity_id = o) - n0 = 2
    and exists (select 1 from public.sales_activity where opportunity_id = o and type = 'invoice_cancelled' and note like '%' || c_reason)
    and exists (select 1 from public.sales_activity where opportunity_id = o and type = 'quotation_cancelled'
                and note like 'Accepted quotation % voided with invoice % for revision: ' || c_reason)
    and exists (select 1 from public.audit_logs where entity_id = qa::text and metadata ->> 'cancellation_reason' = c_reason
                and metadata ->> 'cancelled_by' = u_ad and metadata ->> 'void_and_revise_invoice_id' = inv::text)
    and exists (select 1 from public.audit_logs where entity_id = inv::text and metadata ->> 'reason' = c_reason and metadata ->> 'cancelled_by' = u_ad));
  perform c0t.check('C3-R10a original invoice and quotation unchanged apart from the cancellation fields (totals, dates, numbers, snapshots, settings version)',
    c0t.c3_inv_doc(inv) = d0 and c0t.c3_q_doc(qa) = d1);
  r := c0t.try('AI', c0t.c3_vr(inv, c_reason));
  perform c0t.check('C3-N10 second void & revise of the same invoice refused', r like 'err:P0001:%', r);

  ---------------------------------------------------------------- N-06: another family in the won opportunity stays shut
  r := c0t.try('SS', format($s$select public.accept_quotation(%L)$s$, qc));
  perform c0t.check('C3-N06 accept a sent quotation of another family in the won opportunity refused', r like 'err:P0001:invalid_transition%', r);

  ---------------------------------------------------------------- R-08 / R-09: revise, accept, replacement invoice
  r := c0t.run('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, qa));
  q2 := c0t.c3_latest(qa);
  perform c0t.check('C3-R08a revision of the void & revise quotation created in its family; the source stays cancelled',
    r = 'rows:1' and q2 <> qa
    and (select status = 'draft' and parent_quotation_id = qa and revision_no = (select revision_no + 1 from public.sales_quotations where id = qa)
         from public.sales_quotations where id = q2)
    and (c0t.c3_qrow(qa) ->> 'status') = 'cancelled', r);
  r := c0t.try('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, qa));
  perform c0t.check('C3-K04s second revision of the same cancelled quotation refused (one successor per family)', r like 'err:P0001:quotation_revision_exists%', r);
  r := c0t.run('SS', format($s$select public.mark_quotation_sent(%L)$s$, q2));
  select count(*) into n0 from public.sales_activity where opportunity_id = o;
  r := r || '/' || c0t.run('SS', format($s$select public.accept_quotation(%L)$s$, q2));
  perform c0t.check('C3-R08b the revision is accepted while the opportunity stays won (won_at unchanged, one activity row)',
    r = 'rows:1/rows:1' and (c0t.c3_qrow(q2) ->> 'status') = 'accepted'
    and (select stage from public.sales_opportunities where id = o) = 'won' and (select won_at from public.sales_opportunities where id = o) = v_won
    and (select count(*) from public.sales_activity where opportunity_id = o) - n0 = 1, r);
  r := c0t.try('SS', format($s$select public.accept_quotation(%L)$s$, qc));
  perform c0t.check('C3-N06b with the revision accepted, the other family still cannot be accepted', r like 'err:P0001:invalid_transition%', r);
  r := c0t.run('FB', format($s$select public.create_invoice_from_quotation(%L)$s$, q2));
  inv2 := (select id from public.invoices where quotation_id = q2);
  perform c0t.check('C3-R09a the revision''s invoice replaces the voided invoice, with a new number',
    r = 'rows:1' and inv2 is not null
    and (select to_jsonb(i) ->> 'replaces_invoice_id' from public.invoices i where i.id = inv2) = inv::text
    and (select invoice_no from public.invoices where id = inv2) is distinct from (select invoice_no from public.invoices where id = inv)
    and (select status from public.invoices where id = inv2) = 'draft', r);
  perform c0t.check('C3-R09b activity and audit name the replaced invoice',
    exists (select 1 from public.sales_activity where quotation_id = q2 and type = 'invoice_created' and note like '%(replaces %)')
    and exists (select 1 from public.audit_logs where entity_id = inv2::text and metadata ->> 'replaces_invoice_id' = inv::text));
  r := c0t.try('FB', format($s$select public.create_invoice_from_quotation(%L)$s$, q2));
  perform c0t.check('C3-R09c a second invoice for the revision refused (quotation_id stays unique)', r like 'err:P0001:invoice_already_exists%', r);
  perform c0t.check('C3-R10b after the replacement the original invoice and quotation are still unchanged',
    c0t.c3_inv_doc(inv) = d0 and c0t.c3_q_doc(qa) = d1 and (select status from public.invoices where id = inv) = 'cancelled');
  r := c0t.try('IA', format($s$update public.invoices set replaces_invoice_id = null where id = %L$s$, inv2));
  perform c0t.check('C3-R09d replaces_invoice_id cannot be rewritten', r like 'err:%' or r = 'rows:0', r);
  perform c0t.claims('SA');
  r := c0t.pg(format($s$update public.invoices set replaces_invoice_id = null where id = %L$s$, inv2));
  perform c0t.unclaim();
  perform c0t.check('C3-R09e replaces_invoice_id immutable even for the definer role', r like 'err:P0001:invoice_financial_fields_immutable%', r);
  -- A second cycle on the replacement links to the replacement, not again to the first invoice.
  r := c0t.run('AI', c0t.c3_vr(inv2, 'Second change of course dates'));
  r := r || '/' || c0t.run('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, q2));
  q2 := c0t.c3_latest(qa);
  r := r || '/' || c0t.run('SS', format($s$select public.mark_quotation_sent(%L)$s$, q2))
         || '/' || c0t.run('SS', format($s$select public.accept_quotation(%L)$s$, q2))
         || '/' || c0t.run('FB', format($s$select public.create_invoice_from_quotation(%L)$s$, q2));
  perform c0t.check('C3-R09f a second void & revise cycle: the new invoice replaces the second invoice',
    r = 'rows:1/rows:1/rows:1/rows:1/rows:1'
    and (select to_jsonb(i) ->> 'replaces_invoice_id' from public.invoices i where i.quotation_id = q2) = inv2::text, r);

  ---------------------------------------------------------------- R-07: a draft invoice too
  j := c0t.c3_pair(false);
  r := c0t.try('SA', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  perform c0t.check('C3-R07c void & revise of a draft invoice allowed', r = 'rows:1', r);

  ---------------------------------------------------------------- N-14 / N-13: void_quotation never opens re-acceptance
  j := c0t.c3_pair(false);
  r := c0t.run('SS', format($s$select public.void_quotation(%L, %L)$s$, j ->> 'c', c_reason));
  r := r || '/' || c0t.try('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, j ->> 'c'));
  perform c0t.check('C3-N14 revision of a quotation voided by void_quotation follows the normal rules (refused)',
    r like 'rows:1/err:P0001:invalid_transition%', r);
  -- Fixture: give that family a later sent revision directly (guards off) and try to accept it in the won opportunity.
  set local session_replication_role = replica;
  insert into public.sales_quotations (opportunity_id, quotation_no, revision_no, parent_quotation_id, valid_until, currency,
    subtotal, discount, tax, total, status, sent_at, created_by)
  select q.opportunity_id, q.quotation_no, q.revision_no + 1, q.id, date '2099-12-31', q.currency, q.subtotal, q.discount, q.tax, q.total,
         'sent', now(), q.created_by
  from public.sales_quotations q where q.id = (j ->> 'c')::uuid
  returning id into q2;
  insert into public.sales_quotation_items (quotation_id, description, quantity, unit, unit_price, discount, sort_order)
  select q2, description, quantity, unit, unit_price, discount, sort_order from public.sales_quotation_items where quotation_id = (j ->> 'c')::uuid;
  set local session_replication_role = origin;
  r := c0t.try('SS', format($s$select public.accept_quotation(%L)$s$, q2));
  perform c0t.check('C3-N13 a later revision of a quotation voided by void_quotation cannot be accepted in the won opportunity',
    r like 'err:P0001:invalid_transition: opportunity is already resolve%', r);

  ---------------------------------------------------------------- N-05: family spread over another opportunity
  j := c0t.c3_pair(true);
  r := c0t.run('AI', c0t.c3_vr((j ->> 'inv')::uuid, c_reason));
  set local session_replication_role = replica;
  insert into public.sales_quotations (opportunity_id, quotation_no, revision_no, valid_until, currency, subtotal, discount, tax, total, status, created_by)
  select c0t.id('opp_open'), q.quotation_no, 90, date '2099-12-31', q.currency, q.subtotal, q.discount, q.tax, q.total, 'draft', q.created_by
  from public.sales_quotations q where q.id = (j ->> 'a')::uuid;
  set local session_replication_role = origin;
  r := r || '/' || c0t.try('SS', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, j ->> 'a'));
  perform c0t.check('C3-N05 revision of a void & revise quotation whose family spans another opportunity refused',
    r like 'rows:1/err:P0001:quotation_family_opportunity_mismatch%', r);

  ---------------------------------------------------------------- C-5 / C-7 / N-12: the marker is written by the transition only
  j := c0t.c3_pair(false);
  perform c0t.claims('SA');
  r := c0t.pg(format($s$select set_config('app.sales_revenue_transition', 'reverse', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'x reason', cancelled_by = %L,
      void_and_revise_invoice_id = %L where id = %L$s$, 'cccccccc-0000-4000-8000-000000000001', j ->> 'inv', j ->> 'a'));
  perform c0t.check('C3-C7a marker refused on the reverse transition', r like 'err:P0001:quotation_lifecycle_field_forbidden%', r);
  r := c0t.pg(format($s$select set_config('app.sales_revenue_transition', 'void_and_revise', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'x reason', cancelled_by = %L
     where id = %L$s$, 'cccccccc-0000-4000-8000-000000000001', j ->> 'a'));
  perform c0t.check('C3-C7b the void & revise transition without the marker refused', r like 'err:P0001:quotation_lifecycle_field_forbidden%', r);
  r := c0t.pg(format($s$update public.sales_quotations set void_and_revise_invoice_id = %L where id = %L$s$, j ->> 'inv', j ->> 'c'));
  perform c0t.check('C3-C7c marker refused outside a transition', r like 'err:P0001:%', r);
  r := c0t.pg(format($s$select set_config('app.sales_revenue_transition', 'void', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'x reason', cancelled_by = %L where id = %L$s$,
    'cccccccc-0000-4000-8000-000000000001', j ->> 'a'));
  perform c0t.check('C3-C7d accepted -> cancelled under the void marker refused', r like 'err:P0001:accepted_quotation_transition_requires_governed_rpc%', r);
  perform c0t.unclaim();
  r := c0t.try('SA', format($s$update public.sales_quotations set void_and_revise_invoice_id = %L where id = %L$s$, j ->> 'inv', j ->> 'c'));
  perform c0t.check('C3-C7e client write of the marker refused', r like 'err:%' or r = 'rows:0', r);

  ---------------------------------------------------------------- invariants
  perform c0t.check('C3-INV1 no opportunity with two accepted quotations',
    not exists (select 1 from public.sales_quotations where status = 'accepted' group by opportunity_id having count(*) > 1));
  perform c0t.check('C3-INV2 no cancelled invoice with a payment',
    not exists (select 1 from public.invoices where status = 'cancelled' and amount_paid > 0));
  perform c0t.check('C3-INV3 every replacement points at a cancelled invoice marked on a quotation of the same family',
    to_regclass('public.uq_invoices_replaces_invoice_id') is not null
    and not exists (
      select 1 from public.invoices n
      where to_jsonb(n) ->> 'replaces_invoice_id' is not null
        and not exists (select 1 from public.invoices o join public.sales_quotations m on to_jsonb(m) ->> 'void_and_revise_invoice_id' = o.id::text
                        join public.sales_quotations nq on nq.id = n.quotation_id
                        where o.id::text = to_jsonb(n) ->> 'replaces_invoice_id' and o.status = 'cancelled'
                          and m.quotation_no = nq.quotation_no and m.opportunity_id = nq.opportunity_id)));
end;
$c3$;
