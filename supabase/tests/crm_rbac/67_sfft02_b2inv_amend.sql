-- SF-FT02 W1 B2-INV amendment database checks (OWNER-CRM-B2-INV-AMEND-20261202; local Docker fixture only, synthetic
-- data). Runs after 66_sfft02_b2inv.sql (reuses its personas AI/FA and rbac_test.b2_* helpers). stg.amend = 'post'
-- asserts the migrated state (20261202120000); anything else asserts the unchanged pre-state. Every assertion uses the
-- real RPCs and real personas; nothing bypasses a guard except the fixture lines marked FIXTURE (postgres only).
\set ON_ERROR_STOP on

-- FIXTURE helper (postgres only): an inactivation-evidence audit row of a given age, exactly as the RPC writes it.
create or replace function rbac_test.am_evidence(p_attempt uuid, p_outcome text, p_age interval) returns void language sql as $$
  insert into public.audit_logs (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, created_at)
  values (null, null, 'update', 'invoice_payments', p_attempt::text, 'FIXTURE inactivation evidence',
          jsonb_build_object('event', 'bill_inactivation_evidence', 'outcome', p_outcome, 'source', 'app_reported'), now() - p_age);
$$;
create or replace function rbac_test.am_evidence_at(p_attempt uuid) returns timestamptz language sql as $$
  select greatest(max(created_at) filter (where metadata->>'outcome' = 'inactivated'), min(created_at) filter (where metadata->>'outcome' = 'already_inactive'))
  from public.audit_logs where entity_type = 'invoice_payments' and entity_id = p_attempt::text and metadata->>'event' = 'bill_inactivation_evidence';
$$;

do $amend$
declare
  v_post boolean := current_setting('stg.amend', true) = 'post';
  v_iss uuid; v_canc uuid; v_paid uuid; v_other uuid; v_a uuid; v_b uuid; v_r text; v_n bigint; r record; v_inv0 text; v_ts text;
  v_def text; v_paid_before numeric;
  v_ok_assess constant text := '{"kind":"pending_only","pending":1,"successful":0,"inactivation_outcome":"already_inactive","assessed_at":"2026-12-03T00:00:00Z"}';
begin
  v_inv0 := rbac_test.b2_invariants();
  perform rbac_test.b2_check('AM baseline invariants hold', v_inv0 = 'mismatch=0 paid_with_balance=0 total_mismatch=0', v_inv0);

  v_iss := rbac_test.b2_issued_invoice('AM issued', 500);
  v_canc := rbac_test.b2_issued_invoice('AM cancelled', 700);
  v_paid := rbac_test.b2_issued_invoice('AM paid', 300);
  v_other := rbac_test.b2_issued_invoice('AM other', 200);
  v_r := rbac_test.b2_as('SA', format('select public.cancel_invoice(%L::uuid, %L)::text', v_canc, 'amend fixture'));
  perform rbac_test.b2_check('AM FIX cancelled invoice', v_r like 'ok%', v_r);
  v_r := rbac_test.b2_as('SA', format('select public.record_manual_payment(%L::uuid, %L, null, 300, current_date, %L, null, gen_random_uuid())::text', v_paid, 'bank_transfer', 'AM-PAID-1'));
  perform rbac_test.b2_check('AM FIX paid invoice', v_r like 'ok%' and (select status from public.invoices where id = v_paid) = 'paid', v_r);

  if not v_post then
    perform rbac_test.b2_check('AM PRE amendment functions absent',
      to_regprocedure('public.record_toyyibpay_bill_inactivation(uuid,text)') is null and to_regprocedure('public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)') is null
      and to_regprocedure('public.get_invoice_reconciliation_items(uuid)') is null);
    v_a := rbac_test.b2_attempt(v_iss, 500, 'AMPRE1');
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'manual_payment_open_link_acknowledged'));
    perform rbac_test.b2_check('AM PRE new reason refused (new app on old DB fails closed)', v_r like 'err:P0001:invalid_supersede_reason%' and (select status from public.invoice_payments where id = v_a) = 'pending', v_r);
  else
    -- 1. New supersede reason (A): invoices edit, issued / partially paid only, acknowledgement kept with the actor.
    v_a := rbac_test.b2_attempt(v_iss, 500, 'AMACK1');
    for r in select * from (values ('RD', 'err:P0001:not_authorized'), ('TO', 'err:P0001:not_authorized'), ('AN', 'err:42501')) v(code, expect) loop
      v_r := rbac_test.b2_as(r.code, format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'manual_payment_open_link_acknowledged'));
      perform rbac_test.b2_check('A ' || r.code || ' refused the acknowledged supersede', v_r like r.expect || '%', v_r);
    end loop;
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_a, 'manual_payment_open_link_acknowledged'));
    perform rbac_test.b2_check('A FS supersedes with manual_payment_open_link_acknowledged; ack + actor kept', v_r like 'ok%'
      and (select status = 'superseded' and metadata->>'superseded_reason' = 'manual_payment_open_link_acknowledged' and (metadata->>'link_opened_ack')::boolean
           and metadata->>'link_opened_ack_by' = (select uid::text from rbac_test.persona where code = 'FS') from public.invoice_payments where id = v_a), v_r);
    v_b := rbac_test.b2_attempt(v_canc, 700, 'AMACK2');
    v_r := rbac_test.b2_as('FS', format('select public.mark_toyyibpay_attempt_superseded(%L::uuid, %L)::text', v_b, 'manual_payment_open_link_acknowledged'));
    perform rbac_test.b2_check('A acknowledged supersede refused on a cancelled invoice', v_r like 'err:P0001:invoice_state_mismatch%', v_r);
    update public.invoice_payments set status = 'superseded' where id = v_b; -- FIXTURE: free the cancelled invoice for section 3

    -- 2. Inactivation evidence (B.1): invoices edit; fixed outcomes; first already_inactive kept; inactivated restarts.
    v_a := rbac_test.b2_attempt(v_other, 200, 'AMEV1');
    for r in select * from (values ('RD', 'err:P0001:not_authorized'), ('TO', 'err:P0001:not_authorized'), ('AN', 'err:42501'), ('SR', 'err:42501')) v(code, expect) loop
      v_r := rbac_test.b2_as(r.code, format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'already_inactive'));
      perform rbac_test.b2_check('E ' || r.code || ' refused', v_r like r.expect || '%', v_r);
    end loop;
    v_r := rbac_test.b2_as('FS', format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'paid'));
    perform rbac_test.b2_check('E invalid outcome refused', v_r like 'err:P0001:invalid_inactivation_outcome%', v_r);
    v_r := rbac_test.b2_as('FS', format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'already_inactive'));
    perform rbac_test.b2_check('E FS records evidence (audit row, app_reported, database time); the attempt row is untouched', v_r like 'ok%'
      and rbac_test.am_evidence_at(v_a) = now() and (select status = 'pending' and not (coalesce(metadata, '{}') ? 'bill_inactivated_at') from public.invoice_payments where id = v_a), v_r);
    perform rbac_test.am_evidence(v_a, 'already_inactive', interval '30 hours'); -- FIXTURE: an older observation
    v_r := rbac_test.b2_as('FS', format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'already_inactive'));
    perform rbac_test.b2_check('E already_inactive keeps the earliest evidence', v_r like 'ok%' and rbac_test.am_evidence_at(v_a) = now() - interval '30 hours', v_r);
    v_r := rbac_test.b2_as('FS', format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'inactivated'));
    perform rbac_test.b2_check('E inactivated restarts the clock (S-1: the bill was active until now)', v_r like 'ok%' and rbac_test.am_evidence_at(v_a) = now(), v_r);
    perform rbac_test.b2_check('E every observation is an audit row with the session actor', (select count(*) from public.audit_logs where entity_type = 'invoice_payments' and entity_id = v_a::text
      and metadata->>'event' = 'bill_inactivation_evidence' and actor_id = (select uid from rbac_test.persona where code = 'FS')) = 3);
    update public.invoice_payments set status = 'failed' where id = v_a; -- FIXTURE: a terminal attempt
    v_r := rbac_test.b2_as('FS', format('select public.record_toyyibpay_bill_inactivation(%L::uuid, %L)::text', v_a, 'already_inactive'));
    perform rbac_test.b2_check('E terminal attempt refused', v_r like 'err:P0001:attempt_not_pending%', v_r);

    -- 3. Attested close (B.2): the real Super Admin only.
    v_a := rbac_test.b2_attempt(v_canc, 700, 'AMATT1');
    perform rbac_test.am_evidence(v_a, 'already_inactive', interval '25 hours'); -- FIXTURE: evidence 25 h old
    for r in select * from (values ('DA', 'err:P0001:not_authorized'), ('AI', 'err:P0001:not_authorized'), ('FA', 'err:P0001:not_authorized'),
                                   ('FS', 'err:P0001:not_authorized'), ('RD', 'err:P0001:not_authorized'), ('TO', 'err:P0001:not_authorized'),
                                   ('SS', 'err:P0001:not_authorized'), ('AN', 'err:42501'), ('SR', 'err:42501')) v(code, expect) loop
      v_r := rbac_test.b2_as(r.code, format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, 'Owner checked ToyyibPay records', 'OWNER-REF-1', v_ok_assess));
      perform rbac_test.b2_check('ATT ' || r.code || ' refused', v_r like r.expect || '%' and (select status from public.invoice_payments where id = v_a) = 'pending', v_r);
    end loop;
    for r in select * from (values ('short', 'OWNER-REF-1'), ('Owner checked ToyyibPay records', 'ab'), ('          x', 'OWNER-REF-1'), (null, 'OWNER-REF-1'), ('Owner checked ToyyibPay records', null)) v(rs, ev) loop
      v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, r.rs, r.ev, v_ok_assess));
      perform rbac_test.b2_check('ATT invalid reason/evidence refused: ' || coalesce(r.rs, 'null') || '|' || coalesce(r.ev, 'null'), v_r like 'err:P0001:invalid_attestation%', v_r);
    end loop;
    for r in select * from (values ('{"kind":"successful","pending":0,"successful":1,"inactivation_outcome":"already_inactive"}'),
                                   ('{"kind":"pending_only","pending":1,"successful":1,"inactivation_outcome":"already_inactive"}'),
                                   ('{"kind":"pending_only","pending":1,"successful":0,"inactivation_outcome":"inactivated"}'),
                                   ('{"kind":"stop","pending":0,"successful":0,"inactivation_outcome":"already_inactive"}'),
                                   ('{"kind":"pending_only","successful":0,"inactivation_outcome":"already_inactive"}'),
                                   ('[]'), ('null')) v(js) loop
      v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, 'Owner checked ToyyibPay records', 'OWNER-REF-1', r.js));
      perform rbac_test.b2_check('ATT non-closable assessment refused: ' || r.js, v_r like 'err:P0001:provider_assessment_not_closable%', v_r);
    end loop;
    -- 24-hour threshold (database clock): none / 23 h refused, >= 24 h accepted.
    v_b := rbac_test.b2_attempt(v_iss, 500, 'AMATT2');
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-2', v_ok_assess));
    perform rbac_test.b2_check('ATT no evidence -> too early', v_r like 'err:P0001:attestation_too_early%', v_r);
    perform rbac_test.am_evidence(v_b, 'already_inactive', interval '23 hours 59 minutes'); -- FIXTURE
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-2', v_ok_assess));
    perform rbac_test.b2_check('ATT 23 h 59 m -> too early', v_r like 'err:P0001:attestation_too_early%' and (select status from public.invoice_payments where id = v_b) = 'pending', v_r);
    insert into public.audit_logs (action, entity_type, entity_id, summary, metadata, created_at) values ('update', 'invoice_payments', v_b::text, 'FIXTURE unrelated',
      jsonb_build_object('outcome', 'already_inactive'), now() - interval '40 hours'); -- FIXTURE: an old row that is NOT evidence
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-2', v_ok_assess));
    perform rbac_test.b2_check('ATT only evidence rows count (an unrelated old audit row does not)', v_r like 'err:P0001:attestation_too_early%', v_r);
    perform rbac_test.am_evidence(v_b, 'inactivated', interval '1 hour'); -- FIXTURE: the bill was found ACTIVE an hour ago
    perform rbac_test.am_evidence(v_b, 'already_inactive', interval '30 hours'); -- FIXTURE: even with an older planted observation
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-2', v_ok_assess));
    perform rbac_test.b2_check('ATT S-1: a later "inactivated" observation restarts the 24 h (planted older evidence ignored)', v_r like 'err:P0001:attestation_too_early%', v_r);
    update public.invoice_payments set status = 'superseded' where id = v_b; -- FIXTURE: free the issued invoice

    -- Audit failure -> the whole attestation rolls back (atomic).
    v_def := pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure);
    -- FIXTURE: the same signature with a body that fails (derived from the live definition, restored right after).
    execute regexp_replace(regexp_replace(v_def, 'LANGUAGE \w+', 'LANGUAGE plpgsql'), '\$function\$.*\$function\$', '$function$ begin raise exception ''audit_down''; end $function$');
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, 'Owner checked ToyyibPay records', 'OWNER-REF-1', v_ok_assess));
    execute v_def;
    perform rbac_test.b2_check('ATT audit failure -> refused and NOTHING changed (atomic)', v_r like 'err:P0001:audit_down%'
      and (select status = 'pending' and not (metadata ? 'superseded_reason') and not (metadata ? 'attested_by') from public.invoice_payments where id = v_a), v_r);

    -- Success: superseded with the fixed reason; actor from the session (no actor parameter); app-reported assessment.
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, '  Owner checked ToyyibPay records  ', ' OWNER-REF-1 ', v_ok_assess));
    perform rbac_test.b2_check('ATT SA attests after >= 24 h', v_r like 'ok%attested_closed%' and (select status = 'superseded' and metadata->>'superseded_reason' = 'super_admin_attested_close'
      and metadata->>'attestation_reason' = 'Owner checked ToyyibPay records' and metadata->>'attestation_evidence_ref' = 'OWNER-REF-1'
      and metadata->'attestation_assessment'->>'source' = 'app_reported' and metadata->>'attested_by' = (select uid::text from rbac_test.persona where code = 'SA')
      from public.invoice_payments where id = v_a), v_r);
    perform rbac_test.b2_check('ATT audit row: session actor, app_reported, no payment change', (select count(*) from public.audit_logs where entity_type = 'invoice_payments' and entity_id = v_a::text
      and metadata->>'reason' = 'super_admin_attested_close' and metadata->>'assessment_source' = 'app_reported'
      and actor_id = (select uid from rbac_test.persona where code = 'SA') and summary like '%app-reported assessment; no payment changed%') = 1);
    perform rbac_test.b2_check('ATT signature has no actor parameter (no spoofing)', pg_get_function_identity_arguments('public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)'::regprocedure)
      = 'p_attempt_id uuid, p_reason text, p_evidence_ref text, p_assessment jsonb');
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_a, 'Owner checked ToyyibPay records', 'OWNER-REF-1', v_ok_assess));
    perform rbac_test.b2_check('ATT idempotent: second call -> already_closed, one audit row', v_r like 'ok%already_closed%'
      and (select count(*) from public.audit_logs where entity_type = 'invoice_payments' and entity_id = v_a::text and metadata->>'reason' = 'super_admin_attested_close') = 1, v_r);

    -- Late success after the attested close: never booked, escalated (reconciliation_required), visible to Finance.
    v_paid_before := (select amount_paid from public.invoices where id = v_canc);
    v_r := rbac_test.b2_as('SR', format('select public.finalize_toyyibpay_payment_from_callback(%L::uuid, %L, 700, %L, null, now(), %L::jsonb)::text', v_a, 'AMATT1', 'TX-AM-LATE', '{}'));
    perform rbac_test.b2_check('LATE success after attested close -> reconciliation_required, nothing booked', v_r like 'ok%reconciliation_required%'
      and (select amount_paid from public.invoices where id = v_canc) = v_paid_before
      and not exists (select 1 from public.invoice_payments where invoice_id = v_canc and status = 'successful'), v_r);

    -- Paid invoice / terminal attempt refused.
    v_b := rbac_test.b2_attempt(v_paid, 300, 'AMATT3');
    perform rbac_test.am_evidence(v_b, 'already_inactive', interval '48 hours'); -- FIXTURE
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-3', v_ok_assess));
    perform rbac_test.b2_check('ATT paid invoice refused', v_r like 'err:P0001:invoice_state_mismatch%', v_r);
    update public.invoice_payments set status = 'failed' where id = v_b; -- FIXTURE
    v_r := rbac_test.b2_as('SA', format('select public.attest_close_toyyibpay_attempt(%L::uuid, %L, %L, %L::jsonb)::text', v_b, 'Owner checked ToyyibPay records', 'OWNER-REF-3', v_ok_assess));
    perform rbac_test.b2_check('ATT terminal attempt refused', v_r like 'err:P0001:attempt_not_pending%', v_r);

    -- 4. Finance reconciliation list (C).
    v_b := rbac_test.b2_attempt(v_canc, 700, 'AMREI1'); -- pending on a cancelled invoice
    perform rbac_test.am_evidence(v_b, 'already_inactive', interval '2 hours'); -- FIXTURE
    v_r := rbac_test.b2_as('FS', format('select string_agg(item_type, %L order by item_type) from public.get_invoice_reconciliation_items(%L::uuid)', ',', v_canc));
    perform rbac_test.b2_check('REI FS sees open link, blocked closure, late-success watch and the unbooked payment',
      v_r = 'ok:closure_blocked_pending,late_success_watch,open_link_on_cancelled,provider_payment_unbooked', v_r);
    v_r := rbac_test.b2_as('FS', format('select count(*)::text from public.get_invoice_reconciliation_items(%L::uuid) where item_type = %L and amount = 700', v_canc, 'provider_payment_unbooked'));
    perform rbac_test.b2_check('REI unbooked payment carries the verified amount only', v_r = 'ok:1', v_r);
    v_r := rbac_test.b2_as('FS', format('select count(*)::text from public.get_invoice_reconciliation_items(%L::uuid) where item_type = %L', v_iss, 'late_success_watch'));
    perform rbac_test.b2_check('REI acknowledged manual payment is a late-success watch item', v_r = 'ok:1', v_r);
    v_r := rbac_test.b2_as('FS', format('select count(*)::text from public.get_invoice_reconciliation_items(%L::uuid)', v_paid));
    perform rbac_test.b2_check('REI another invoice -> only its own items (N-3)', v_r = 'ok:0', v_r);
    perform rbac_test.b2_check('REI returns exactly five minimal columns (no summary, email, actor or raw)',
      pg_get_function_result('public.get_invoice_reconciliation_items(uuid)'::regprocedure) = 'TABLE(item_type text, attempt_id uuid, occurred_at timestamp with time zone, amount numeric, next_action text)');
    -- Same rule as reading the invoice: for every persona, RPC allowed <=> the invoice row is visible through RLS.
    for r in select code from rbac_test.persona where code in ('SA', 'DA', 'AI', 'FA', 'FS', 'RD', 'SS', 'TO', 'AN') loop
      v_r := rbac_test.b2_as(r.code, format('select count(*)::text from public.get_invoice_reconciliation_items(%L::uuid)', v_canc));
      v_ts := rbac_test.b2_as(r.code, format('select count(*)::text from public.invoices where id = %L::uuid', v_canc));
      perform rbac_test.b2_check('REI ' || r.code || ' allowed exactly when the invoice is readable',
        (v_r like 'ok%') = (v_ts = 'ok:1') and (v_r like 'ok%' or v_r like 'err:P0001:not_authorized%' or v_r like 'err:42501%'), v_r || ' / invoice ' || v_ts);
    end loop;
    v_r := rbac_test.b2_as('SR', format('select count(*)::text from public.get_invoice_reconciliation_items(%L::uuid)', v_canc));
    perform rbac_test.b2_check('REI service_role refused (N-4)', v_r like 'err:42501%', v_r);

    -- 5. ACL (N-4) and unchanged surroundings.
    perform rbac_test.b2_check('ACL amendment functions: authenticated only',
      has_function_privilege('authenticated', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.record_toyyibpay_bill_inactivation(uuid,text)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.get_invoice_reconciliation_items(uuid)', 'EXECUTE'));
    perform rbac_test.b2_check('ACL supersede unguarded still not client-callable',
      not has_function_privilege('authenticated', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.mark_toyyibpay_attempt_superseded_unguarded(uuid,text)', 'EXECUTE'));
    perform rbac_test.b2_check('DEF all amendment functions are SECURITY DEFINER with a fixed search_path',
      (select bool_and(prosecdef and proconfig is not null) from pg_proc where oid in ('public.record_toyyibpay_bill_inactivation(uuid,text)'::regprocedure,
        'public.attest_close_toyyibpay_attempt(uuid,text,text,jsonb)'::regprocedure, 'public.get_invoice_reconciliation_items(uuid)'::regprocedure)));
  end if;

  v_r := rbac_test.b2_invariants();
  perform rbac_test.b2_check('AM invariants hold at the end', v_r = 'mismatch=0 paid_with_balance=0 total_mismatch=0', v_r);
end;
$amend$;
