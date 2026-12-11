-- SF-UX02 Q0 M-Q0a local regression: personas and synthetic data. Local Docker fixture only (--network none). Runs
-- inside a transaction the caller rolls back. Every name, e-mail and phone is synthetic (*.invalid).
\set ON_ERROR_STOP on
create schema q0t;

create table q0t.persona (code text primary key, uid uuid, role public.user_role, active boolean, modules jsonb, note text);
insert into q0t.persona values
 ('SA', 'dddddddd-0000-4000-8000-000000000001', 'super_admin', true, '{}', 'Super Admin'),
 ('FB', 'dddddddd-0000-4000-8000-000000000002', 'editor', true, '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"view","sales_reports":"view"}', 'Finance preset (sales_quotations view)'),
 ('FT', 'dddddddd-0000-4000-8000-000000000003', 'editor', true, '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Finance TARGET_B shape (V-0 e18eea9b)'),
 ('SS', 'dddddddd-0000-4000-8000-000000000004', 'editor', true, '{"sales":"view","sales_leads":"edit","sales_opportunities":"edit","sales_quotations":"edit","sales_followups":"edit","sales_tasks":"edit","sales_reports":"view","hrdf_claims":"view"}', 'Sales Staff preset'),
 ('AD', 'dddddddd-0000-4000-8000-000000000005', 'admin', true, '{"companies":"edit","sales_opportunities":"edit","sales_leads":"edit"}', 'Admin, companies + opportunities'),
 ('VO', 'dddddddd-0000-4000-8000-000000000006', 'editor', true, '{"sales_quotations":"view","sales_leads":"view","invoices":"view"}', 'View-only staff'),
 ('NM', 'dddddddd-0000-4000-8000-000000000007', 'editor', true, '{"courses":"edit"}', 'Editor with no Sales/Finance module'),
 ('RO', 'dddddddd-0000-4000-8000-000000000008', 'editor', true, '{"sales_reports":"view"}', 'Reports view only'),
 ('CO', 'dddddddd-0000-4000-8000-000000000009', 'editor', true, '{"companies":"view"}', 'Companies view only (C526-1)'),
 ('IV', 'dddddddd-0000-4000-8000-00000000000a', 'editor', true, '{"invoices":"edit"}', 'Invoices only'),
 ('TR', 'dddddddd-0000-4000-8000-00000000000b', 'trainer', true, '{"invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Trainer role holding Finance modules'),
 ('IN', 'dddddddd-0000-4000-8000-00000000000c', 'editor', false, '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Inactive editor with TARGET_B modules'),
 ('UA', 'dddddddd-0000-4000-8000-00000000000d', 'admin', true, '{"users":"admin"}', 'Admin with users:admin (delegated staff management)'),
 ('XO', 'dddddddd-0000-4000-8000-00000000000e', 'editor', false, '{}', 'Inactive former owner'),
 ('BN', 'dddddddd-0000-4000-8000-00000000000f', 'editor', true, '{}', 'Active owner with a blank display name');

insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@q0a.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'Q0A ' || code) from q0t.persona;
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = (x.role <> 'super_admin'),
       full_name = case when x.code = 'BN' then '   ' else 'Q0A ' || x.code end
from q0t.persona x where x.uid = p.id;
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from q0t.persona x, jsonb_each(x.modules) m;

create function q0t.claims(p_code text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from q0t.persona where code = p_code), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select uid::text from q0t.persona where code = p_code), true),
         set_config('request.jwt.claim.role', 'authenticated', true);
$$;
create function q0t.unclaim() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
$$;

-- Runs p_sql as persona p_code (role authenticated; 'ANON' = role anon, no claims) and always undoes its effect.
-- Returns 'rows:<n>', 'val:<text of the first column of the first row>' (p_val) or 'err:<sqlstate>:<message prefix>'.
create function q0t.as_(p_code text, p_sql text, p_val boolean) returns text language plpgsql as $$
declare v_n int; v_out text; v_v text;
begin
  begin
    if p_code = 'ANON' then
      set local role anon;
    else
      perform q0t.claims(p_code);
      set local role authenticated;
    end if;
    if p_val then
      execute p_sql into v_v;
      v_out := 'val:' || coalesce(v_v, '<null>');
    else
      execute p_sql;
      get diagnostics v_n = row_count;
      v_out := 'rows:' || v_n;
    end if;
    raise exception 'q0_undo';
  exception when others then
    reset role;
    perform q0t.unclaim();
    if sqlerrm = 'q0_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60);
  end;
end $$;
create function q0t.try(p_code text, p_sql text) returns text language sql as $$ select q0t.as_(p_code, p_sql, false) $$;
create function q0t.val(p_code text, p_sql text) returns text language sql as $$ select q0t.as_(p_code, p_sql, true) $$;

create function q0t.check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

-- Synthetic business data. Inserted directly with triggers off (session_replication_role = replica) so timestamps,
-- stages and is_test flags can be placed exactly on Malaysia month boundaries; the governed RPC paths are exercised by
-- the Phase C suites, not here. Deterministic: no random().
set local session_replication_role = replica;

create table q0t.anchor (k int primary key, ts timestamptz);
insert into q0t.anchor values
 (0, '2026-06-10 02:00:00+00'), (1, '2026-09-30 15:59:59+00'), (2, '2026-09-30 16:00:00+00'), (3, '2026-10-15 03:00:00+00'),
 (4, '2026-10-31 15:59:59.999+00'), (5, '2026-10-31 16:00:00+00'), (6, '2026-11-14 23:30:00+00'), (7, '2026-11-30 15:59:59+00'),
 (8, '2026-11-30 16:00:00+00'), (9, '2026-12-20 08:00:00+00'), (10, '2026-12-31 15:59:59+00'), (11, '2026-12-31 16:00:00+00');

create table q0t.owner_cycle (k int primary key, uid uuid);
insert into q0t.owner_cycle select k, uid from (values
  (0, 'dddddddd-0000-4000-8000-000000000004'::uuid), (1, 'dddddddd-0000-4000-8000-000000000003'::uuid), (2, null::uuid),
  (3, 'dddddddd-0000-4000-8000-00000000000e'::uuid), (4, 'dddddddd-0000-4000-8000-00000000000f'::uuid),
  (5, 'dddddddd-0000-4000-8000-000000000005'::uuid), (6, 'dddddddd-0000-4000-8000-000000000001'::uuid)) v(k, uid);

insert into public.sales_lead_metadata (id, lead_source, source_id, status, assigned_to, follow_up_at, priority, created_at, updated_at, is_test, qualification_status)
select ('aaaaaaaa-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       (array['enquiry', 'proposal_request', 'marketing_contact', 'internal'])[1 + i % 4],
       ('bbbbbbbb-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       (array['new', 'contacted', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost', 'archived'])[1 + (i * 3) % 8],
       (select uid from q0t.owner_cycle where k = i % 7),
       case when i % 3 = 0 then (select ts from q0t.anchor where k = i % 12) + interval '5 days' end,
       'medium',
       (select ts from q0t.anchor where k = i % 12) + ((i / 12) * interval '1 second'),
       now(), (i % 9 = 0), 'pending'
from generate_series(1, 144) as i;

insert into public.sales_opportunities (id, lead_metadata_id, opportunity_no, company_name, contact_person, contact_email, contact_phone, title, programme, stage,
                                        assigned_to, estimated_value, lost_reason, created_at, updated_at, won_at, lost_at, is_test)
select ('cccccccc-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       ('aaaaaaaa-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'OPP-Q0A-' || lpad(i::text, 4, '0'),
       case when i % 10 = 0 then 'A_B% (Test) Sdn Bhd' else 'Q0A Co ' || (i % 6) end,
       'Q0A Contact ' || i, 'contact' || i || '@q0a.invalid', '+60-0-' || lpad(i::text, 6, '0'),
       'Q0A Opp ' || i,
       (array['WAH', '  WAH ', 'Confined Space', null, '', E' Scaffold ', 'Confined Space'])[1 + i % 7],
       st.stage,
       (select uid from q0t.owner_cycle where k = (i + 2) % 7),
       1000,
       case when st.stage = 'lost' then (array['price', 'no_budget', 'no_response', 'timing', 'competitor', 'requirement_changed', 'duplicate', 'other'])[1 + i % 8] end,
       (select ts from q0t.anchor where k = i % 12) + ((i / 12) * interval '1 second') + ((i % 5) * interval '9 hours'),
       now(),
       case when st.stage = 'won' and i % 17 <> 0 then (select ts from q0t.anchor where k = (i + 3) % 12) end,
       case when st.stage = 'lost' then (select ts from q0t.anchor where k = (i + 5) % 12) end,
       (i % 9 = 0) or (i % 13 = 0)
from generate_series(1, 144) as i
cross join lateral (select (array['new', 'qualified', 'quotation', 'negotiation', 'won', 'lost', 'archived', 'cancelled', 'won', 'won'])[1 + (i * 7) % 10] as stage) st
where i % 4 <> 0;

insert into public.sales_quotations (id, opportunity_id, quotation_no, revision_no, status, total, subtotal, created_at, updated_at, sent_at, accepted_at, is_test,
                                     customer_company_name, customer_contact_name, customer_email, customer_phone)
select ('eeeeeeee-0000-4000-8' || kk || '00-' || lpad(i::text, 12, '0'))::uuid,
       ('cccccccc-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'QT-Q0A-' || lpad(i::text, 4, '0') || '-' || kk, kk,
       qs.status,
       i * 100 + 0.55, i * 100 + 0.55,
       (select ts from q0t.anchor where k = (i + kk) % 12),
       now(),
       case when qs.status <> 'draft' then (select ts from q0t.anchor where k = (i + kk + 1) % 12) end,
       case when qs.status = 'accepted' and i % 19 <> 0 then (select ts from q0t.anchor where k = (i + kk + 2) % 12) end,
       (i % 11 = 0),
       case when i % 5 = 0 then null else 'Q0A Co ' || (i % 6) end,
       case when i % 3 = 0 then null when i % 3 = 1 then '' else 'Snap Contact ' || i end,
       case when i % 4 = 0 then null else 'snap' || i || '@q0a.invalid' end,
       case when i % 2 = 0 then null else '+60-1-' || lpad(i::text, 6, '0') end
from generate_series(1, 144) as i
cross join generate_series(1, 2) as kk
cross join lateral (select (array['draft', 'sent', 'accepted', 'rejected', 'expired', 'superseded', 'cancelled', 'accepted'])[1 + (i + kk * 3) % 8] as status) qs
where i % 4 <> 0 and i % 3 <> 0 and (kk = 1 or i % 2 = 0);

insert into public.sales_tasks (id, title, status, priority, due_at, assigned_to, lead_metadata_id, opportunity_id, quotation_id, created_at, updated_at, deleted_at)
select gen_random_uuid(), 'Q0A task ' || i,
       (array['open', 'in_progress', 'completed', 'cancelled', 'open'])[1 + i % 5], 'medium',
       case when i % 23 = 0 then null else (select ts from q0t.anchor where k = (i * 5) % 12) + interval '2 hours' end,
       (select uid from q0t.owner_cycle where k = (i + 1) % 7),
       case when i % 4 = 0 then ('aaaaaaaa-0000-4000-8000-' || lpad((1 + (i * 7) % 144)::text, 12, '0'))::uuid end,
       case when i % 4 = 1 then ('cccccccc-0000-4000-8000-' || lpad((1 + (i * 5) % 143)::text, 12, '0'))::uuid end,
       case when i % 4 in (1, 2) then (select q.id from public.sales_quotations q order by q.quotation_no offset (i % 40) limit 1) end,
       now(), now(),
       case when i % 7 = 0 then now() end
from generate_series(1, 90) as i;

insert into public.course_schedules (id, course_id, start_date, end_date, source_opportunity_id, created_at, updated_at)
select ('ffffffff-0000-4000-8000-' || lpad(o.n::text, 12, '0'))::uuid, gen_random_uuid(), date '2027-01-10', date '2027-01-12', o.id, now(), now()
from (select s.id, row_number() over (order by s.id) as n from public.sales_opportunities s where s.stage = 'won') o
where o.n % 2 = 0;  -- course_schedules_source_opportunity_unique: at most one schedule per opportunity

insert into public.schedule_participants (id, schedule_id, participant_id, registration_status, created_at, updated_at, deleted_at)
select gen_random_uuid(), cs.id, gen_random_uuid(),
       (array['registered', 'confirmed', 'cancelled', 'completed'])[1 + j % 4], now(), now(),
       case when j = 3 then now() end
from public.course_schedules cs
cross join generate_series(1, 5) as j
where cs.source_opportunity_id is not null and cs.id::text like 'ffffffff-%';

set local session_replication_role = origin;
