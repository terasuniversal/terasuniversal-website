-- T1-c (G6-F1) and SF-16/R2 database checks (OWNER-CRM-T1-REMEDIATION-20261201; local Docker fixture only, synthetic data).
-- Runs after 10_seed .. 60_t1 (personas SA SS FS MD VO LS LF TN TO TV TI AT AN SR; fixtures q2 q4 opp_open course).
-- Stage-independent lines "T1C COUNT <persona> <table> <n>" are compared between the pre (AF) and post (AFC) stages by
-- the runner; "CHECK PASS/FAIL" lines assert the post-state when stg.t1c = 'post' and the unchanged pre-state otherwise.
\set ON_ERROR_STOP on

create or replace function rbac_test.t1c_check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when p_ok then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

do $t1c$
declare
  v_post boolean := current_setting('stg.t1c', true) = 'post';
  v_oppc uuid := (select opportunity_id from public.sales_quotations where id = (select id from rbac_test.ids where k = 'q4'));
  v_q4 uuid := (select id from rbac_test.ids where k = 'q4');
  v_q2 uuid := (select id from rbac_test.ids where k = 'q2');
  v_open uuid := (select id from rbac_test.ids where k = 'opp_open');
  v_cancel uuid; v_res text; v_code text; v_tbl text; n int; v_cols text; v_sr uuid := 'aaaaaaaa-0000-4000-8000-000000000030';
  v_actor_before bigint;
begin
  -- fixture: a Won opportunity that was later cancelled (must never be returned by the handover lookup)
  perform rbac_test.claims('SA');
  v_cancel := rbac_test.new_opp('T1C Cancelled Won');
  update public.sales_opportunities set stage = 'won', won_at = now(), cancelled_at = now(), cancellation_reason = 'rbac t1c' where id = v_cancel;
  perform rbac_test.t1c_check('fixture: opportunity of q4 is Won', (select stage from public.sales_opportunities where id = v_oppc) = 'won', (select stage from public.sales_opportunities where id = v_oppc));

  -- 1. Row visibility of the four Sales tables per persona (compared pre vs post by the runner).
  foreach v_code in array array['SA', 'SS', 'FS', 'MD', 'VO', 'LS', 'LF', 'CE', 'NG', 'TN', 'TO', 'TV', 'TI', 'AT', 'AN'] loop
    foreach v_tbl in array array['sales_quotations', 'sales_opportunities', 'sales_quotation_items', 'sales_activity'] loop
      v_res := rbac_test.probe(v_code, format('select count(*)::text from public.%I', v_tbl));
      raise notice 'T1C COUNT % % %', v_code, v_tbl, v_res;
      if v_post and v_code in ('TO', 'TV', 'TI', 'AT', 'TN', 'NG', 'AN') then
        perform rbac_test.t1c_check(format('R1 %s reads 0 rows of %s (API)', v_code, v_tbl), v_res in ('ok:0') or v_res like 'err:42501%', v_res);
      end if;
    end loop;
  end loop;
  -- Training Ops cannot reach any single Sales record by id either (record-level, not only listing).
  if v_post then
    v_res := rbac_test.probe('TO', format('select count(*)::text from public.sales_opportunities where id = %L', v_oppc));
    perform rbac_test.t1c_check('R1 TO direct lookup of a Won opportunity by id returns 0 rows', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('TO', format('select count(customer_email)::text from public.sales_quotations where id = %L', v_q4));
    perform rbac_test.t1c_check('R1 TO cannot read quotation contact fields by id', v_res = 'ok:0', v_res);
  end if;

  if not v_post then
    perform rbac_test.t1c_check('pre-state: training_handoff_refs absent', to_regprocedure('public.training_handoff_refs(uuid,uuid)') is null);
  else
    -- 2. RPC contract: exactly four output fields, SECURITY DEFINER, fixed search_path, EXECUTE authenticated only.
    select string_agg(a.attname, ',' order by a.attnum) into v_cols
      from pg_proc p, unnest(p.proallargtypes, p.proargmodes, p.proargnames) with ordinality as a(t, m, attname, attnum)
     where p.oid = 'public.training_handoff_refs(uuid,uuid)'::regprocedure and a.m = 't';
    perform rbac_test.t1c_check('R1 RPC returns exactly opportunity_no, quotation_no, is_won, lead_metadata_id', v_cols = 'opportunity_no,quotation_no,is_won,lead_metadata_id', v_cols);
    perform rbac_test.t1c_check('R1 RPC is SECURITY DEFINER with search_path public, pg_temp',
      (select prosecdef and proconfig = array['search_path=public, pg_temp'] from pg_proc where oid = 'public.training_handoff_refs(uuid,uuid)'::regprocedure));
    perform rbac_test.t1c_check('R1 RPC EXECUTE: authenticated yes, anon no, PUBLIC no',
      has_function_privilege('authenticated', 'public.training_handoff_refs(uuid,uuid)', 'execute')
      and not has_function_privilege('anon', 'public.training_handoff_refs(uuid,uuid)', 'execute')
      and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.training_handoff_refs(uuid,uuid)'::regprocedure and a.grantee = 0));

    -- 3. Authorised callers (Schedules Edit): Training Ops Editor and Training Admin.
    foreach v_code in array array['TO', 'AT', 'SA'] loop
      v_res := rbac_test.probe(v_code, format('select concat_ws(%L, r.opportunity_no is not null, r.quotation_no is not null, r.is_won, r.lead_metadata_id is not null) from public.training_handoff_refs(%L, %L) r', '|', v_oppc, v_q4));
      perform rbac_test.t1c_check(format('R1 %s gets the Won handover row (numbers, is_won, lead)', v_code), v_res = 'ok:t|t|t|t', v_res);
    end loop;
    v_res := rbac_test.probe('TO', format('select r.opportunity_no || %L || coalesce(r.quotation_no, %L) from public.training_handoff_refs(%L, %L) r', '|', '-', v_oppc, v_q4));
    perform rbac_test.t1c_check('R1 RPC values equal the real numbers',
      v_res = 'ok:' || (select opportunity_no from public.sales_opportunities where id = v_oppc) || '|' || (select quotation_no from public.sales_quotations where id = v_q4), v_res);

    -- 4. Refused callers: no Schedules Edit (Sales-only, Finance-only, multi-department Sales, TN, Schedules VIEW only,
    --    inactive Training Ops, Admin without schedules), service role without a user, anonymous.
    foreach v_code in array array['SS', 'FS', 'MD', 'VO', 'LS', 'LF', 'TN', 'TV', 'TI', 'NG', 'CE', 'SR'] loop
      v_res := rbac_test.probe(v_code, format('select count(*)::text from public.training_handoff_refs(%L, %L)', v_oppc, v_q4));
      perform rbac_test.t1c_check(format('R1 %s refused by the handover RPC (42501)', v_code), v_res like 'err:42501%', v_res);
    end loop;
    v_res := rbac_test.probe('AN', format('select count(*)::text from public.training_handoff_refs(%L, %L)', v_oppc, v_q4));
    perform rbac_test.t1c_check('R1 anonymous cannot execute the handover RPC', v_res like 'err:42501%', v_res);

    -- 5. Record-level limits / no enumeration oracle.
    v_res := rbac_test.probe('TO', format('select count(*)::text from public.training_handoff_refs(%L, null)', v_open));
    perform rbac_test.t1c_check('R1 non-Won opportunity returns no row', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('TO', format('select count(*)::text from public.training_handoff_refs(%L, null)', v_cancel));
    perform rbac_test.t1c_check('R1 cancelled Won opportunity returns no row', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('TO', format('select count(*)::text from public.training_handoff_refs(%L, null)', gen_random_uuid()));
    perform rbac_test.t1c_check('R1 unknown opportunity id returns no row (same as non-Won)', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('TO', 'select count(*)::text from public.training_handoff_refs(null, null)');
    perform rbac_test.t1c_check('R1 null opportunity returns no row', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('TO', format('select coalesce(r.quotation_no, %L) from public.training_handoff_refs(%L, %L) r', 'NULL', v_oppc, v_q2));
    perform rbac_test.t1c_check('R1 a quotation of another opportunity is not disclosed', v_res = 'ok:NULL', v_res);
  end if;

  -- 6. Training handover workflows are preserved at both stages: Admin with Schedules Edit (no Sales grant) creates a
  --    schedule from the Won opportunity and writes the training_handoff_created timeline entry; Training Ops (Editor)
  --    keeps its previous result for the timeline write (refused before and after - Admin-only by F1 design).
  v_res := rbac_test.probe('AT', format('insert into public.course_schedules (course_id, start_date, end_date, capacity, source_opportunity_id, source_quotation_id) values (%L, current_date, current_date + 1, 5, %L, %L)', (select id from rbac_test.ids where k = 'course'), v_oppc, v_q4));
  perform rbac_test.t1c_check('workflow: Training Admin creates a schedule from the Won opportunity', v_res = 'ok:1', v_res);
  v_res := rbac_test.probe('AT', format('insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id) values (%L, %L, %L, %L, %L, auth.uid())',
    (select lead_metadata_id from public.sales_opportunities where id = v_oppc), v_oppc, v_q4, 'training_handoff_created', 'rbac t1c'));
  perform rbac_test.t1c_check('workflow: Training Admin writes the training_handoff_created timeline entry', v_res = 'ok:1', v_res);
  v_res := rbac_test.probe('TO', format('insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id) values (%L, %L, %L, %L, %L, auth.uid())',
    (select lead_metadata_id from public.sales_opportunities where id = v_oppc), v_oppc, v_q4, 'training_handoff_created', 'rbac t1c'));
  perform rbac_test.t1c_check('workflow: Training Ops Editor timeline write unchanged (refused, Admin-only)', v_res like 'err:42501%', v_res);

  -- 7. R2 database boundary (unchanged by T1-c): authenticated sessions can call neither log_event nor
  --    log_event_as_service; only the service role writes an audit row, with the actor it is given.
  perform rbac_test.t1c_check('R2 log_event_as_service EXECUTE: authenticated no, anon no, service_role yes',
    not has_function_privilege('authenticated', 'public.log_event_as_service(uuid,text,audit_action,text,text,text,jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.log_event_as_service(uuid,text,audit_action,text,text,text,jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.log_event_as_service(uuid,text,audit_action,text,text,text,jsonb)', 'execute'));
  perform rbac_test.t1c_check('R2 log_event EXECUTE: authenticated no (C1-a kept)',
    not has_function_privilege('authenticated', 'public.log_event(audit_action,text,text,text,jsonb)', 'execute'));
  foreach v_code in array array['TO', 'SA', 'AN'] loop
    v_res := rbac_test.probe(v_code, format('select public.log_event_as_service(%L, %L, %L, %L, null, %L, %L::jsonb)::text', v_sr, 'x@rbac.invalid', 'export', 'attendance', 'forged', '{}'));
    perform rbac_test.t1c_check(format('R2 %s cannot forge an audit row through log_event_as_service', v_code), v_res like 'err:42501%', v_res);
  end loop;
  select max(id) into v_actor_before from public.audit_logs;
  v_res := rbac_test.probe('SR', format('select public.log_event_as_service(%L, %L, %L, %L, null, %L, %L::jsonb)::text', v_sr, 'to@rbac.invalid', 'export', 'attendance', 'rbac t1c export', '{"rows":2}'));
  perform rbac_test.t1c_check('R2 service role writes the audit row (probe rolls it back)', v_res like 'ok:%', v_res);
  v_res := rbac_test.probe('SR', format('select public.log_event_as_service(null, %L, %L, %L, null, %L, %L::jsonb)::text', 'x@rbac.invalid', 'export', 'attendance', 'no actor', '{}'));
  perform rbac_test.t1c_check('R2 service role without an actor is refused (audit_actor_required)', v_res like 'err:42501%', v_res);
  perform rbac_test.t1c_check('R2 refused calls left no audit row', (select max(id) from public.audit_logs) = v_actor_before);
end
$t1c$;
