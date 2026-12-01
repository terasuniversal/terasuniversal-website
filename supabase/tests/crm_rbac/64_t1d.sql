-- T1-d (G6-F7) database checks (OWNER-CRM-G6F7-LOCAL-20261201; local Docker fixture only, synthetic data).
-- Runs after 10_seed .. 61_t1_c4 (+ 63_t1c optional). Adds the partial-grant personas of the T1-d QA plan.
-- Stage-independent lines "T1D COUNT|POL|RPC|AUTO ..." are diffed between the pre (without T1-d) and post stages by the
-- runner; "CHECK PASS/FAIL" lines assert the post-state when stg.t1d = 'post' and the unchanged pre-state otherwise.
\set ON_ERROR_STOP on

insert into rbac_test.persona values
 ('TD', 'aaaaaaaa-0000-4000-8000-000000000041', 'editor', true, true, '{"dashboard":"view"}', 'Dashboard-only editor (Staging TN shape, G6-F7)'),
 ('PA', 'aaaaaaaa-0000-4000-8000-000000000042', 'editor', true, true, '{"attendance":"view"}', 'Partial: Attendance View only'),
 ('PE', 'aaaaaaaa-0000-4000-8000-000000000043', 'editor', true, true, '{"assessment":"edit"}', 'Partial: Assessment Edit only'),
 ('PV', 'aaaaaaaa-0000-4000-8000-000000000044', 'editor', true, true, '{"participants":"view"}', 'Partial: Participants View only'),
 ('AU', 'aaaaaaaa-0000-4000-8000-000000000045', 'admin', true, true, '{"automation":"view"}', 'Admin, Automation only (W-1)'),
 ('AX', 'aaaaaaaa-0000-4000-8000-000000000046', 'admin', true, true, '{"automation":"view","schedules":"view"}', 'Admin, Automation + Schedules (W-1 partial)'),
 ('AQ', 'aaaaaaaa-0000-4000-8000-000000000047', 'admin', true, true, '{"invoices":"view"}', 'Admin without Training/Sales modules (W-2 registration queue)'),
 ('FB', 'aaaaaaaa-0000-4000-8000-000000000048', 'admin', true, true, '{"feedback":"view"}', 'Admin, Feedback only'),
 ('OP', 'aaaaaaaa-0000-4000-8000-000000000049', 'editor', true, true, '{"sales_opportunities":"view"}', 'Sales Opportunities View only');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@rbac.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'RBAC ' || code)
from rbac_test.persona where code in ('TD', 'PA', 'PE', 'PV', 'AU', 'AX', 'AQ', 'FB', 'OP');
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = x.acl
from rbac_test.persona x where x.uid = p.id and x.code in ('TD', 'PA', 'PE', 'PV', 'AU', 'AX', 'AQ', 'FB', 'OP');
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from rbac_test.persona x, jsonb_each(x.modules) m where x.code in ('TD', 'PA', 'PE', 'PV', 'AU', 'AX', 'AQ', 'FB', 'OP');

-- T1 matrix (60_t1.sql, stage F) expectations that T1-d deliberately changes, applied only for the post-T1-d stage:
-- R02/R03 (Option B: 'dashboard' no longer reads assessor/group assignments) and R05 (the role floor that 60_t1.sql
-- documented as a known limitation is G6-F7 itself; reads now follow assessment/certificates/participants grants).
do $t1d_matrix$
begin
  if current_setting('stg.t1d', true) = 'post' and to_regclass('rbac_test.t1_cases') is not null then
    update rbac_test.t1_cases set post = 'A=SA,RD,TR,TO,TV,AT' where id in ('R02', 'R03');
    update rbac_test.t1_cases set descr = 'SELECT assessments (T1-d: assessment/certificates/participants grant)', post = 'A=SA,RD,VO,TR,TO,TV,AT' where id = 'R05';
  end if;
end;
$t1d_matrix$;

create or replace function rbac_test.t1d_check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when p_ok then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

do $t1d$
declare
  v_post boolean := current_setting('stg.t1d', true) = 'post';
  -- Expected visibility after T1-d, hand-derived from the approved module sets (not from the policy text):
  -- one character per table in this order; 1 = every row visible, 0 = no row.
  v_tables text[] := array['course_schedules', 'schedule_participants', 'attendance', 'assessments', 'participant_skill_results',
                           'certificate_skill_results', 'schedule_assessors', 'schedule_groups'];
  v_exp jsonb := '{
    "SA":"11111111", "RD":"11111111", "TR":"11111111", "TO":"11111111",
    "AT":"11111011", "TV":"11111011", "CV":"11111100", "VO":"11110000",
    "SS":"11000000", "FS":"11000000", "MD":"11000000", "LS":"11000000", "LF":"11000000", "LM":"11000000", "MG":"11000000",
    "FI":"10000000", "RP":"10000000", "TN":"10000000", "TG":"10000000",
    "CE":"00000000", "CL":"00000000", "DA":"00000000", "MK":"00000000", "MV":"00000000", "NG":"00000000",
    "IN":"00000000", "IT":"00000000", "TI":"00000000", "AN":"00000000",
    "TD":"00000000", "PA":"11100011", "PE":"11011011", "PV":"11110000", "AU":"10000000", "AX":"11000011",
    "AQ":"00000000", "FB":"11000000", "OP":"10000000"}';
  v_code text; v_i int; v_res text; v_all text; v_want char; v_sched uuid; v_p uuid; v_p2 uuid; v_seats int; v_seats2 int;
  r record; v_n int;
begin
  -- 0. Fixture sanity: every table has rows (otherwise "0 rows" would prove nothing).
  for v_i in 1 .. array_length(v_tables, 1) loop
    execute format('select count(*) from public.%I', v_tables[v_i]) into v_n;
    perform rbac_test.t1d_check(format('fixture: %s has rows', v_tables[v_i]), v_n > 0, v_n::text);
  end loop;

  -- 1. Direct REST equivalent: row visibility per persona and table (G6-F7).
  for v_code in select jsonb_object_keys(v_exp) order by 1 loop
    for v_i in 1 .. array_length(v_tables, 1) loop
      v_res := rbac_test.probe(v_code, format('select count(*)::text from public.%I', v_tables[v_i]));
      raise notice 'T1D COUNT % % %', v_code, v_tables[v_i], v_res;
      if v_post then
        -- Reference = every row, counted as the table owner (RLS not applied), so a policy that hides rows from
        -- everyone (including Super Admin) is detected too.
        execute format('select count(*) from public.%I', v_tables[v_i]) into v_n;
        v_all := 'ok:' || v_n;
        v_want := substr(v_exp ->> v_code, v_i, 1);
        perform rbac_test.t1d_check(format('G6-F7 %s %s %s', v_code, case v_want when '1' then 'reads all rows of' else 'reads no row of' end, v_tables[v_i]),
          case v_want when '1' then v_res = v_all else v_res = 'ok:0' or v_res like 'err:42501%' end, v_res || ' / SA ' || v_all);
      end if;
    end loop;
  end loop;

  -- 2. Policy contract (every policy on the eight tables is printed; the runner diffs pre vs post).
  for r in select tablename, policyname, cmd, roles::text roles, permissive, md5(coalesce(qual, '')) mq, md5(coalesce(with_check, '')) mc
             from pg_policies where schemaname = 'public' and tablename = any (v_tables) order by 1, 2 loop
    raise notice 'T1D POL %.% % % % % %', r.tablename, r.policyname, r.cmd, r.roles, r.permissive, r.mq, r.mc;
  end loop;
  if v_post then
    perform rbac_test.t1d_check('contract: eight SELECT policies are authenticated/PERMISSIVE/no WITH CHECK',
      (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT' and roles::text = '{authenticated}'
         and permissive = 'PERMISSIVE' and with_check is null
         and policyname in ('course_schedules_select', 'schedule_participants_select', 'attendance_select', 'assessments_select',
                            'participant_skill_results_select', 'certificate_skill_results_select', 'schedule_assessors_read', 'schedule_groups_read')) = 8);
    perform rbac_test.t1d_check('contract: no Training SELECT policy is role-only any more',
      not exists (select 1 from pg_policies where schemaname = 'public' and tablename = any (v_tables) and cmd = 'SELECT'
                    and roles::text = '{authenticated}' and qual = 'app.has_min_role(''trainer''::user_role)'));
    perform rbac_test.t1d_check('contract: dashboard no longer grants schedule_assessors / schedule_groups (Option B)',
      not exists (select 1 from pg_policies where schemaname = 'public' and policyname in ('schedule_assessors_read', 'schedule_groups_read')
                    and qual like '%''dashboard''%'));
  end if;

  -- 3. D-AUTO (W-1(a), accepted limitation) and D-REGQ (W-2, accepted limitation).
  foreach v_code in array array['SA', 'TO', 'CV', 'AU', 'AX'] loop
    v_res := rbac_test.probe(v_code, 'select count(*)::text || ''/'' || count(*) filter (where eligible)::text from public.v_certificate_eligibility');
    raise notice 'T1D AUTO % %', v_code, v_res;
  end loop;
  if v_post then
    v_all := rbac_test.probe('SA', 'select count(*)::text || ''/'' || count(*) filter (where eligible)::text from public.v_certificate_eligibility');
    perform rbac_test.t1d_check('D-AUTO certificates holder (CV) sees the full eligibility list', rbac_test.probe('CV', 'select count(*)::text || ''/'' || count(*) filter (where eligible)::text from public.v_certificate_eligibility') = v_all, v_all);
    perform rbac_test.t1d_check('D-AUTO Training Ops (TO) sees the full eligibility list', rbac_test.probe('TO', 'select count(*)::text || ''/'' || count(*) filter (where eligible)::text from public.v_certificate_eligibility') = v_all, v_all);
    perform rbac_test.t1d_check('D-AUTO W-1(a) Automation-only Admin sees no eligibility row (accepted limitation)', rbac_test.probe('AU', 'select count(*)::text from public.v_certificate_eligibility') = 'ok:0');
    v_res := rbac_test.probe('AX', 'select count(*) filter (where eligible)::text from public.v_certificate_eligibility');
    perform rbac_test.t1d_check('D-AUTO W-1(a) Automation+Schedules Admin: eligible count is incomplete, never higher than the full count (accepted limitation)',
      v_res like 'ok:%' and substr(v_res, 4)::int <= split_part(substr(v_all, 4), '/', 2)::int, v_res || ' vs ' || v_all);
    perform rbac_test.t1d_check('D-REGQ W-2 Admin without Training/Sales modules: registration queue schedule details hidden',
      rbac_test.probe('AQ', 'select count(*)::text from public.course_schedules') = 'ok:0'
      and rbac_test.probe('AQ', 'select count(*)::text from public.schedule_participants') = 'ok:0'
      and rbac_test.probe('AQ', 'select count(*)::text from public.public_registrations') like 'ok:%');
  end if;

  -- 4. Public Website RPCs (anonymous): output must be identical before and after T1-d (runner diff).
  v_sched := (select id from rbac_test.ids where k = 'sched');
  raise notice 'T1D RPC upcoming_all %', rbac_test.probe('AN', 'select md5(coalesce(string_agg(t::text, '','' order by t::text), '''')) from public.get_public_upcoming_schedules(true) t');
  raise notice 'T1D RPC upcoming_open %', rbac_test.probe('AN', 'select md5(coalesce(string_agg(t::text, '','' order by t::text), '''')) from public.get_public_upcoming_schedules(false) t');
  raise notice 'T1D RPC registration_schedule %', rbac_test.probe('AN', format('select md5(coalesce(string_agg(t::text, '',''), '''')) from public.get_public_registration_schedule(%L) t', v_sched));
  raise notice 'T1D RPC feedback_token %', rbac_test.probe('AN', 'select count(*)::text from public.feedback_get_by_token(''FB-M11TOKEN'')');
  raise notice 'T1D RPC verify_number %', rbac_test.probe('AN', 'select string_agg(coalesce(status::text, ''''), '','') from public.verify_and_log(''M11-0001'', ''number'', ''192.0.2.41'', ''rbac-t1d'')');
  raise notice 'T1D RPC verify_unknown %', rbac_test.probe('AN', 'select count(*)::text from public.verify_and_log(''T1D-NOPE'', ''number'', ''192.0.2.41'', ''rbac-t1d'')');

  if v_post then
    -- 5. Writes that need SELECT on the same table keep working for the granted personas.
    v_p := (select id from rbac_test.ids where k = 'p');
    v_res := rbac_test.probe('TO', format($s$insert into public.attendance (schedule_id, participant_id, session_date, attendance_status) values (%L, %L, current_date, 'late')
      on conflict (schedule_id, participant_id, session_date) do update set attendance_status = excluded.attendance_status$s$, v_sched, v_p));
    perform rbac_test.t1d_check('write: Training Ops upserts attendance (ON CONFLICT needs SELECT)', v_res = 'ok:1', v_res);
    v_res := rbac_test.probe('PA', format($s$insert into public.attendance (schedule_id, participant_id, session_date, attendance_status) values (%L, %L, current_date, 'late')
      on conflict (schedule_id, participant_id, session_date) do update set attendance_status = excluded.attendance_status$s$, v_sched, v_p));
    perform rbac_test.t1d_check('write: Attendance View only cannot write attendance', v_res like 'err:42501%', v_res);
    v_res := rbac_test.probe('PE', format($s$update public.assessments set remarks = 'rbac t1d' where schedule_id = %L and participant_id = %L$s$, v_sched, v_p));
    -- The row is reached (RLS USING passes, so the T1-b accountability guard runs); without SELECT it would be ok:0.
    perform rbac_test.t1d_check('write: Assessment Edit only reaches an unlocked assessment row (WHERE needs SELECT; T1-b guard then applies)',
      v_res = 'ok:1' or v_res like 'err:23514:Select the Assessor%', v_res);
    v_res := rbac_test.probe('PA', format($s$update public.assessments set remarks = 'rbac t1d' where schedule_id = %L and participant_id = %L$s$, v_sched, v_p));
    perform rbac_test.t1d_check('write: Attendance View only cannot reach an assessment row', v_res = 'ok:0', v_res);
    v_res := rbac_test.probe('SS', 'select count(*)::text from public.course_schedules where deleted_at is null and status not in (''completed'', ''cancelled'')');
    perform rbac_test.t1d_check('D-REG Sales lead registration still lists eligible schedules',
      v_res = rbac_test.probe('SA', 'select count(*)::text from public.course_schedules where deleted_at is null and status not in (''completed'', ''cancelled'')') and v_res <> 'ok:0', v_res);
    -- Trainer (role) with Custom Module Access and no Training grant: reads nothing (recorded: its INSERT path is the
    -- pre-existing trainer branch of the write policies, outside T1-d scope).
    v_res := rbac_test.probe('TG', format($s$insert into public.attendance (schedule_id, participant_id, session_date, attendance_status) values (%L, %L, current_date + 400, 'present')$s$, v_sched, v_p));
    raise notice 'T1D INFO TG plain attendance insert %', v_res;

    -- D-TRG: enrolment by Training Ops fires app.sync_schedule_seats (SECURITY INVOKER) which updates course_schedules.
    v_p2 := (select id from rbac_test.ids where k = 'p2');
    select seats_taken into v_seats from public.course_schedules where id = v_sched;
    begin
      perform rbac_test.claims('TO');
      set local role authenticated;
      insert into public.schedule_participants (schedule_id, participant_id, registration_status) values (v_sched, v_p2, 'registered');
      reset role;
      select seats_taken into v_seats2 from public.course_schedules where id = v_sched;
      perform rbac_test.t1d_check('D-TRG Training Ops enrolment updates seats_taken through the invoker trigger', v_seats2 = coalesce(v_seats, 0) + 1, coalesce(v_seats, 0) || ' -> ' || v_seats2);
      raise exception using errcode = 'RB000', message = 'undo';
    exception
      when sqlstate 'RB000' then reset role;
      when others then reset role; perform rbac_test.t1d_check('D-TRG Training Ops enrolment updates seats_taken through the invoker trigger', false, sqlstate || ' ' || sqlerrm);
    end;
  end if;
end;
$t1d$;
