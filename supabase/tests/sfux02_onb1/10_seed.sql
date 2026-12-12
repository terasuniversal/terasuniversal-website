-- SF-UX02 ONB-1 local regression: personas, helpers and synthetic data. Local Docker fixture only (--network none).
-- Runs inside a transaction the caller rolls back (conc.sh commits it in its own throwaway container). Every name,
-- e-mail and phone is synthetic (*.invalid). Pattern copied from supabase/tests/sfux02_q1/10_seed.sql.
\set ON_ERROR_STOP on
create schema o1t;

create table o1t.persona (code text primary key, uid uuid, role public.user_role, active boolean, modules jsonb, note text);
insert into o1t.persona values
 ('AD', 'dddddddd-1000-4000-8000-000000000001', 'admin', true, '{"companies":"edit","sales":"view","sales_opportunities":"edit","sales_leads":"edit"}', 'Admin with companies + opportunities edit'),
 ('SS', 'dddddddd-1000-4000-8000-000000000002', 'editor', true, '{"sales":"view","sales_leads":"edit","sales_opportunities":"edit","sales_quotations":"edit"}', 'Sales Staff preset (Custom-access editor)'),
 ('CE', 'dddddddd-1000-4000-8000-000000000003', 'editor', true, '{"companies":"edit","sales":"view","sales_opportunities":"edit"}', 'Custom-access editor with companies edit, not admin (T13)'),
 ('FQ', 'dddddddd-1000-4000-8000-000000000004', 'editor', true, '{"invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Finance with sales_quotations edit, no opportunities edit (T8)'),
 ('IA', 'dddddddd-1000-4000-8000-000000000005', 'admin', false, '{"companies":"edit","sales_opportunities":"edit"}', 'Inactive admin with all grants (T16)'),
 ('AV', 'dddddddd-1000-4000-8000-000000000006', 'admin', true, '{"companies":"view","sales_opportunities":"edit"}', 'Admin with companies view only');

insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@onb1.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'ONB1 ' || code) from o1t.persona;
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = (x.role <> 'super_admin'),
       full_name = 'ONB1 ' || x.code
from o1t.persona x where x.uid = p.id;
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from o1t.persona x, jsonb_each(x.modules) m;

create function o1t.claims(p_code text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from o1t.persona where code = p_code), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select uid::text from o1t.persona where code = p_code), true),
         set_config('request.jwt.claim.role', 'authenticated', true);
$$;
create function o1t.unclaim() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
$$;

-- Runs p_sql as persona p_code (role authenticated; 'ANON' = role anon). p_keep = false always undoes the effect.
-- Returns 'rows:<n>', 'val:<first column>' (p_val) or 'err:<sqlstate>:<message prefix>[|<detail>]'.
create function o1t.as_(p_code text, p_sql text, p_val boolean, p_keep boolean) returns text language plpgsql as $$
declare v_n int; v_out text; v_v text; v_d text;
begin
  begin
    if p_code = 'ANON' then
      set local role anon;
    else
      perform o1t.claims(p_code);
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
    reset role;
    perform o1t.unclaim();
    if not p_keep then raise exception 'o1_undo'; end if;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    reset role;
    perform o1t.unclaim();
    if sqlerrm = 'o1_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60) || case when coalesce(v_d, '') <> '' then '|' || v_d else '' end;
  end;
  return v_out;
end $$;
create function o1t.try(p_code text, p_sql text) returns text language sql as $$ select o1t.as_(p_code, p_sql, false, false) $$;
create function o1t.val(p_code text, p_sql text) returns text language sql as $$ select o1t.as_(p_code, p_sql, true, false) $$;
create function o1t.keep(p_code text, p_sql text) returns text language sql as $$ select o1t.as_(p_code, p_sql, true, true) $$;

create function o1t.check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

create table o1t.ids (k text primary key, id uuid);
create function o1t.id(p_k text) returns uuid language sql stable as $$ select id from o1t.ids where k = p_k $$;

-- Row counts a call may change; compared before/after to prove "nothing written" on refusal.
create function o1t.counts() returns text language sql stable as $$
  select (select count(*) from public.companies) || '/' || (select count(*) from public.sales_activity)
    || '/' || (select count(*) from public.sales_opportunities where company_id is not null);
$$;

-- Synthetic companies and opportunities, inserted with triggers off so stages are exact.
set local session_replication_role = replica;
insert into public.companies (id, company_name, registration_no, created_at, updated_at, deleted_at)
values ('dddddddd-2000-4000-8000-000000000001', 'Delta Teknik Sdn Bhd', 'ONB1-REG-1', now() - interval '30 days', now(), null),
       ('dddddddd-2000-4000-8000-000000000002', 'Gone Co Sdn Bhd', 'ONB1-REG-2', now() - interval '30 days', now(), now()),
       ('dddddddd-2000-4000-8000-000000000003', 'Epsilon Works', 'ONB1-REG-3', now() - interval '30 days', now(), null),
       ('dddddddd-2000-4000-8000-000000000004', 'ABC Sdn Bhd', null, now() - interval '30 days', now(), null);

insert into public.sales_lead_metadata (id, lead_source, source_id, status, priority, created_at, updated_at, is_test, qualification_status)
select ('dddddddd-3000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'enquiry', ('dddddddd-4000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'qualified', 'medium', now() - interval '20 days', now(), false, 'pending'
from generate_series(1, 9) as i;
insert into public.sales_opportunities (id, lead_metadata_id, opportunity_no, company_name, contact_person, title, stage,
                                        company_id, won_at, created_at, updated_at, is_test)
values
 ('dddddddd-5000-4000-8000-000000000001', 'dddddddd-3000-4000-8000-000000000001', 'OPP-O1-0001', 'Wonco One', 'ONB1 C1', 'won A', 'won', null, now() - interval '5 days', now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000002', 'dddddddd-3000-4000-8000-000000000002', 'OPP-O1-0002', 'Wonco Two', 'ONB1 C2', 'won B', 'won', null, now() - interval '5 days', now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000003', 'dddddddd-3000-4000-8000-000000000003', 'OPP-O1-0003', 'Openco', 'ONB1 C3', 'open', 'qualified', null, null, now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000004', 'dddddddd-3000-4000-8000-000000000004', 'OPP-O1-0004', 'Lostco', 'ONB1 C4', 'lost', 'lost', null, null, now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000005', 'dddddddd-3000-4000-8000-000000000005', 'OPP-O1-0005', 'Archco', 'ONB1 C5', 'archived', 'archived', null, null, now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000006', 'dddddddd-3000-4000-8000-000000000006', 'OPP-O1-0006', 'Cancco', 'ONB1 C6', 'cancelled', 'cancelled', null, null, now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000007', 'dddddddd-3000-4000-8000-000000000007', 'OPP-O1-0007', 'Delta Teknik Sdn Bhd', 'ONB1 C7', 'won linked', 'won', 'dddddddd-2000-4000-8000-000000000001', now() - interval '5 days', now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000008', 'dddddddd-3000-4000-8000-000000000008', 'OPP-O1-0008', 'Wonco Three', 'ONB1 C8', 'won C', 'won', null, now() - interval '5 days', now() - interval '19 days', now() - interval '2 days', false),
 ('dddddddd-5000-4000-8000-000000000009', 'dddddddd-3000-4000-8000-000000000009', 'OPP-O1-0009', 'Negco', 'ONB1 C9', 'negotiation', 'negotiation', null, null, now() - interval '19 days', now() - interval '2 days', false);
set local session_replication_role = origin;

insert into o1t.ids values
 ('won_a', 'dddddddd-5000-4000-8000-000000000001'), ('won_b', 'dddddddd-5000-4000-8000-000000000002'),
 ('open', 'dddddddd-5000-4000-8000-000000000003'), ('lost', 'dddddddd-5000-4000-8000-000000000004'),
 ('archived', 'dddddddd-5000-4000-8000-000000000005'), ('cancelled', 'dddddddd-5000-4000-8000-000000000006'),
 ('won_linked', 'dddddddd-5000-4000-8000-000000000007'), ('won_c', 'dddddddd-5000-4000-8000-000000000008'),
 ('neg', 'dddddddd-5000-4000-8000-000000000009'),
 ('co_delta', 'dddddddd-2000-4000-8000-000000000001'), ('co_gone', 'dddddddd-2000-4000-8000-000000000002'),
 ('co_eps', 'dddddddd-2000-4000-8000-000000000003'), ('co_abc', 'dddddddd-2000-4000-8000-000000000004');

-- A course with a commercial profile, so the q1c intake in conc.sh (T14) can build quotation items.
insert into public.courses (id, course_name, title, slug, created_at, updated_at)
values ('dddddddd-6000-4000-8000-000000000001', 'ONB1 Working at Height', 'ONB1 Working at Height', 'onb1-working-at-height', now(), now());
insert into public.course_commercial_profiles (course_id, standard_display_name, quotation_description)
values ('dddddddd-6000-4000-8000-000000000001', 'Working at Height', 'ONB1 WAH training');
create function o1t.items() returns text language sql immutable as $$
  select '[{"description":"ONB1 course","quantity":1,"unit":"pax","unit_price":100,"course_id":"dddddddd-6000-4000-8000-000000000001","course_name_snapshot":"Working at Height"}]' $$;

-- Calls the two RPCs as a persona. keep = true leaves the effect in the surrounding (rolled-back) transaction.
create function o1t.link(p_code text, p_opp text, p_co text, p_keep boolean default false) returns text language sql as $$
  select o1t.as_(p_code, format('select (public.link_opportunity_company(%L::uuid, %L::uuid)) ->> ''status''',
                                coalesce(o1t.id(p_opp)::text, p_opp), coalesce(o1t.id(p_co)::text, p_co)), true, p_keep) $$;
create function o1t.mk(p_code text, p_opp text, p_company jsonb, p_keep boolean default false) returns text language sql as $$
  select o1t.as_(p_code, format('select (public.create_company_and_link_opportunity(%L::uuid, %L::jsonb)) ->> ''status''',
                                coalesce(o1t.id(p_opp)::text, p_opp), p_company::text), true, p_keep) $$;
create function o1t.acts(p_opp text, p_type text) returns int language sql stable as $$
  select count(*)::int from public.sales_activity where opportunity_id = o1t.id(p_opp) and type = p_type $$;
create function o1t.opp_co(p_opp text) returns uuid language sql stable as $$
  select company_id from public.sales_opportunities where id = o1t.id(p_opp) $$;