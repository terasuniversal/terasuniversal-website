-- SF-FT02 W1 B1 database checks (O-1 + audit-RPC privileges). OWNER-CRM-SF-FT02-20261202; local Docker fixture only,
-- synthetic data. Runs after 10_seed .. 60_t1. stg.b1 = 'post' asserts the migrated state (20261202100000), anything
-- else asserts the unchanged pre-state (O-1 reproduced: marking a lead writes no audit row).
\set ON_ERROR_STOP on

create or replace function rbac_test.b1_check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when p_ok then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

-- Runs p_sql as persona p_code with the API role, inside a subtransaction that is KEPT (unlike rbac_test.probe).
-- Returns 'ok' or 'err:<sqlstate>'.
create or replace function rbac_test.b1_as(p_code text, p_sql text) returns text language plpgsql as $$
declare v_state text;
begin
  begin
    perform rbac_test.claims(p_code);
    execute format('set local role %I', case p_code when 'AN' then 'anon' when 'SR' then 'service_role' else 'authenticated' end);
    execute p_sql;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return 'ok';
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    reset role;
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    return 'err:' || v_state;
  end;
end $$;

do $b1$
declare
  v_post boolean := current_setting('stg.b1', true) = 'post';
  v_lead uuid := (select id from rbac_test.ids where k = 'lead2');
  v_sa uuid := (select uid from rbac_test.persona where code = 'SA');
  v_audit0 bigint;
  v_r text;
  r record;
  v_n bigint;
begin
  -- 1. Super Admin marks a lead as test data through the guarded RPC.
  select count(*) into v_audit0 from public.audit_logs;
  v_r := rbac_test.b1_as('SA', format('select public.mark_lead_test(%L::uuid, true)', v_lead));
  perform rbac_test.b1_check('O1 SA mark_lead_test succeeds', v_r = 'ok', v_r);
  perform rbac_test.b1_check('O1 lead is_test now true', (select is_test from public.sales_lead_metadata where id = v_lead));
  select count(*) into v_n from public.audit_logs where entity_type = 'sales_lead_metadata' and entity_id = v_lead::text;
  if v_post then
    perform rbac_test.b1_check('O1 exactly one audit row for the mark', v_n = 1, v_n::text);
    select * into r from public.audit_logs where entity_type = 'sales_lead_metadata' and entity_id = v_lead::text order by created_at desc limit 1;
    perform rbac_test.b1_check('O1 audit actor = verified caller (SA)', r.actor_id = v_sa, coalesce(r.actor_id::text, 'null'));
    perform rbac_test.b1_check('O1 audit action/summary/metadata', r.action = 'update' and r.summary = 'Lead marked as test data'
      and r.metadata = jsonb_build_object('is_test', true, 'previous_is_test', false), r.action || ' ' || r.metadata::text);
    perform rbac_test.b1_check('O1 audit email from profile', r.actor_email = (select email from public.profiles where id = v_sa));
  else
    perform rbac_test.b1_check('O1 PRE reproduced: no audit row for the mark', v_n = 0, v_n::text);
  end if;

  -- 2. Unmark.
  v_r := rbac_test.b1_as('SA', format('select public.mark_lead_test(%L::uuid, false)', v_lead));
  perform rbac_test.b1_check('O1 SA unmark succeeds', v_r = 'ok' and not (select is_test from public.sales_lead_metadata where id = v_lead), v_r);
  select count(*) into v_n from public.audit_logs where entity_type = 'sales_lead_metadata' and entity_id = v_lead::text;
  perform rbac_test.b1_check('O1 audit rows after unmark', v_n = case when v_post then 2 else 0 end, v_n::text);
  if v_post then
    perform rbac_test.b1_check('O1 unmark audit metadata', exists (select 1 from public.audit_logs where entity_type = 'sales_lead_metadata'
      and entity_id = v_lead::text and summary = 'Lead test-data mark removed' and metadata = jsonb_build_object('is_test', false, 'previous_is_test', true) and actor_id = v_sa));
  end if;

  -- 3. Unauthorised callers: no change, no audit row (guard unchanged).
  for r in select * from (values ('SS'), ('FS'), ('TO'), ('DA')) v(code) where exists (select 1 from rbac_test.persona p where p.code = v.code) loop
    select count(*) into v_audit0 from public.audit_logs;
    v_r := rbac_test.b1_as(r.code, format('select public.mark_lead_test(%L::uuid, true)', v_lead));
    perform rbac_test.b1_check('O1 ' || r.code || ' mark_lead_test rejected 42501', v_r = 'err:42501', v_r);
    perform rbac_test.b1_check('O1 ' || r.code || ' no change, no audit row', not (select is_test from public.sales_lead_metadata where id = v_lead)
      and (select count(*) from public.audit_logs) = v_audit0);
  end loop;
  v_r := rbac_test.b1_as('AN', format('select public.mark_lead_test(%L::uuid, true)', v_lead));
  perform rbac_test.b1_check('O1 anon mark_lead_test rejected 42501', v_r = 'err:42501', v_r);
  v_r := rbac_test.b1_as('SA', format('select public.mark_lead_test_unguarded(%L::uuid, true)', v_lead));
  perform rbac_test.b1_check('O1 unguarded function not callable by authenticated (even SA)', v_r = 'err:42501', v_r);

  -- 4. Actor spoofing / privileged audit RPCs: no client role can write an audit row directly.
  select count(*) into v_audit0 from public.audit_logs;
  for r in select * from (values ('SA'), ('SS'), ('AN')) v(code) loop
    v_r := rbac_test.b1_as(r.code, format('select public.log_event_as_service(%L::uuid, %L, %L::public.audit_action, %L, null, %L, %L::jsonb)',
      'aaaaaaaa-0000-4000-8000-000000000003', 'spoof@rbac.invalid', 'export', 'sales_leads', 'spoofed export', '{}'));
    perform rbac_test.b1_check('SPOOF ' || r.code || ' log_event_as_service denied', v_r = 'err:42501', v_r);
    v_r := rbac_test.b1_as(r.code, format('select public.log_event(%L::public.audit_action, %L, null, %L, %L::jsonb)', 'export', 'sales_leads', 'spoofed export', '{}'));
    perform rbac_test.b1_check('SPOOF ' || r.code || ' public.log_event denied', v_r = 'err:42501', v_r);
    if to_regprocedure('app.log_event(public.audit_action,text,text,text,jsonb)') is not null then
      v_r := rbac_test.b1_as(r.code, format('select app.log_event(%L::public.audit_action, %L, null, %L, %L::jsonb)', 'export', 'sales_leads', 'spoofed export', '{}'));
      perform rbac_test.b1_check('SPOOF ' || r.code || ' app.log_event denied', v_r like 'err:%', v_r);
    end if;
    v_r := rbac_test.b1_as(r.code, $q$insert into public.audit_logs (actor_id, action, entity_type, summary) values ('aaaaaaaa-0000-4000-8000-000000000003', 'export', 'sales_leads', 'spoofed')$q$);
    perform rbac_test.b1_check('SPOOF ' || r.code || ' direct audit_logs insert denied', v_r like 'err:%', v_r);
  end loop;
  perform rbac_test.b1_check('SPOOF no audit row written by any denied call', (select count(*) from public.audit_logs) = v_audit0);
  -- service_role without an actor is rejected by log_event_as_service itself (unchanged).
  v_r := rbac_test.b1_as('SR', format('select public.log_event_as_service(null, null, %L::public.audit_action, %L, null, %L, %L::jsonb)', 'export', 'sales_leads', 'x', '{}'));
  perform rbac_test.b1_check('SR log_event_as_service without actor rejected', v_r = 'err:42501', v_r);

  -- 5. ACL (Website N-3): unchanged and not widened.
  perform rbac_test.b1_check('ACL log_event_as_service authenticated/anon false',
    not has_function_privilege('authenticated', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE'));
  perform rbac_test.b1_check('ACL public.log_event authenticated/anon false',
    not has_function_privilege('authenticated', 'public.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE'));
  if to_regprocedure('app.log_event(public.audit_action,text,text,text,jsonb)') is not null then
    perform rbac_test.b1_check('ACL app.log_event authenticated/anon false',
      not has_function_privilege('authenticated', 'app.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'app.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE'));
  end if;
  perform rbac_test.b1_check('ACL mark_lead_test authenticated true, anon false',
    has_function_privilege('authenticated', 'public.mark_lead_test(uuid,boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.mark_lead_test(uuid,boolean)', 'EXECUTE'));
  perform rbac_test.b1_check('ACL mark_lead_test_unguarded no client role',
    not has_function_privilege('authenticated', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE'));
  perform rbac_test.b1_check('DEF mark_lead_test_unguarded md5', md5(pg_get_functiondef('public.mark_lead_test_unguarded(uuid,boolean)'::regprocedure))
    = case when v_post then '1f23f6b6d5557f1b77d8a1b1584e7b8c' else '3637c045180110685c6f2b2f2994393c' end);
end;
$b1$;

-- 6. Fail closed (post only): if the audit row cannot be written, the mark does not happen. A temporary trigger that
-- rejects audit_logs inserts simulates the failure inside a subtransaction; everything is rolled back by the runner.
do $b1_failclosed$
declare
  v_post boolean := current_setting('stg.b1', true) = 'post';
  v_lead uuid := (select id from rbac_test.ids where k = 'lead2');
  v_r text;
begin
  create function rbac_test.b1_reject_audit() returns trigger language plpgsql as $f$ begin raise exception 'audit store unavailable' using errcode = 'XX000'; end $f$;
  create trigger b1_reject_audit before insert on public.audit_logs for each row execute function rbac_test.b1_reject_audit();
  v_r := rbac_test.b1_as('SA', format('select public.mark_lead_test(%L::uuid, true)', v_lead));
  if v_post then
    perform rbac_test.b1_check('FAILCLOSED audit failure aborts the mark', v_r like 'err:%' and not (select is_test from public.sales_lead_metadata where id = v_lead), v_r);
  else
    perform rbac_test.b1_check('FAILCLOSED PRE: mark succeeds without audit (O-1)', v_r = 'ok', v_r);
  end if;
  drop trigger b1_reject_audit on public.audit_logs;
  drop function rbac_test.b1_reject_audit();
end;
$b1_failclosed$;
