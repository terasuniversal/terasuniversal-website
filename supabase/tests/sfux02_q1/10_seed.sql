-- SF-UX02 Q1 local regression: personas, helpers and synthetic data. Local Docker fixture only (--network none). Runs
-- inside a transaction the caller rolls back (conc.sh commits it in its own throwaway container). Every name, e-mail
-- and phone is synthetic (*.invalid).
\set ON_ERROR_STOP on
create schema q1t;

create table q1t.persona (code text primary key, uid uuid, role public.user_role, active boolean, modules jsonb, note text);
insert into q1t.persona values
 ('SA', 'eeeeeeee-1000-4000-8000-000000000001', 'super_admin', true, '{}', 'Super Admin'),
 ('FB', 'eeeeeeee-1000-4000-8000-000000000002', 'editor', true, '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"view","sales_reports":"view"}', 'Finance preset (sales_quotations view)'),
 ('FT', 'eeeeeeee-1000-4000-8000-000000000003', 'editor', true, '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Finance with an explicit sales_quotations edit grant'),
 ('SS', 'eeeeeeee-1000-4000-8000-000000000004', 'editor', true, '{"sales":"view","sales_leads":"edit","sales_opportunities":"edit","sales_quotations":"edit","sales_followups":"edit","sales_tasks":"edit","sales_reports":"view","hrdf_claims":"view"}', 'Sales Staff preset'),
 ('SL', 'eeeeeeee-1000-4000-8000-000000000005', 'editor', true, '{"sales":"view","sales_leads":"edit","sales_quotations":"edit"}', 'Sales leads edit without opportunities edit (M-05 gate)'),
 ('VO', 'eeeeeeee-1000-4000-8000-000000000006', 'editor', true, '{"sales_quotations":"view","sales_leads":"view","invoices":"view"}', 'View-only staff'),
 ('NM', 'eeeeeeee-1000-4000-8000-000000000007', 'editor', true, '{"courses":"edit"}', 'Editor with no Sales/Finance module'),
 ('TR', 'eeeeeeee-1000-4000-8000-000000000008', 'trainer', true, '{"invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Trainer role holding sales_quotations edit'),
 ('IN', 'eeeeeeee-1000-4000-8000-000000000009', 'editor', false, '{"sales_quotations":"edit"}', 'Inactive editor with sales_quotations edit'),
 ('F2', 'eeeeeeee-1000-4000-8000-00000000000a', 'editor', true, '{"invoices":"edit","sales_quotations":"edit"}', 'Second Finance user (concurrency)');

insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@q1.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'Q1 ' || code) from q1t.persona;
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = (x.role <> 'super_admin'),
       full_name = 'Q1 ' || x.code
from q1t.persona x where x.uid = p.id;
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from q1t.persona x, jsonb_each(x.modules) m;

create function q1t.claims(p_code text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from q1t.persona where code = p_code), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select uid::text from q1t.persona where code = p_code), true),
         set_config('request.jwt.claim.role', 'authenticated', true);
$$;
create function q1t.unclaim() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
$$;

-- Runs p_sql as persona p_code (role authenticated; 'ANON' = role anon, no claims). p_keep = false always undoes the
-- effect. Returns 'rows:<n>', 'val:<first column of first row>' (p_val) or 'err:<sqlstate>:<message prefix>'.
create function q1t.as_(p_code text, p_sql text, p_val boolean, p_keep boolean) returns text language plpgsql as $$
declare v_n int; v_out text; v_v text;
begin
  begin
    if p_code = 'ANON' then
      set local role anon;
    else
      perform q1t.claims(p_code);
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
    perform q1t.unclaim();
    if not p_keep then raise exception 'q1_undo'; end if;
  exception when others then
    reset role;
    perform q1t.unclaim();
    if sqlerrm = 'q1_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60);
  end;
  return v_out;
end $$;
create function q1t.try(p_code text, p_sql text) returns text language sql as $$ select q1t.as_(p_code, p_sql, false, false) $$;
create function q1t.val(p_code text, p_sql text) returns text language sql as $$ select q1t.as_(p_code, p_sql, true, false) $$;
create function q1t.keep(p_code text, p_sql text) returns text language sql as $$ select q1t.as_(p_code, p_sql, true, true) $$;

create function q1t.check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

create table q1t.ids (k text primary key, id uuid);
create function q1t.id(p_k text) returns uuid language sql stable as $$ select id from q1t.ids where k = p_k $$;
-- A course with a commercial profile, so quotation items can carry a course snapshot (prepareQuotationItems rules).
insert into public.courses (id, course_name, title, slug, created_at, updated_at)
values ('eeeeeeee-6000-4000-8000-000000000001', 'Q1 Working at Height', 'Q1 Working at Height', 'q1-working-at-height', now(), now());
insert into public.course_commercial_profiles (course_id, standard_display_name, quotation_description)
values ('eeeeeeee-6000-4000-8000-000000000001', 'Working at Height', 'Q1 WAH training');
create function q1t.items() returns text language sql immutable as $$
  select '[{"description":"Q1 course","quantity":2,"unit":"pax","unit_price":150,"course_id":"eeeeeeee-6000-4000-8000-000000000001","course_name_snapshot":"Working at Height"}]' $$;

-- Row counts that an intake call may change. Used before/after a call to prove "no rows" on refusal.
create function q1t.counts() returns text language sql stable as $$
  select (select count(*) from public.sales_internal_lead_sources) || '/' || (select count(*) from public.sales_lead_metadata)
    || '/' || (select count(*) from public.sales_activity) || '/' || (select count(*) from public.sales_opportunities)
    || '/' || (select count(*) from public.sales_quotations) || '/' || (select count(*) from public.sales_quotation_requests)
    || '/' || (select count(*) from public.sales_lead_attributions);
$$;

-- Synthetic companies and opportunities, inserted directly with triggers off so stages and is_test are exact.
set local session_replication_role = replica;
insert into public.companies (id, company_name, registration_no, person_in_charge, pic_email, pic_phone, billing_address, address, created_at, updated_at, deleted_at)
values ('eeeeeeee-2000-4000-8000-000000000001', 'Delta Teknik Sdn Bhd', 'Q1-REG-1', 'Q1 PIC One', 'pic1@q1.invalid', '+60-9-000001', 'Q1 Billing Street 1', 'Q1 Office 1', now(), now(), null),
       ('eeeeeeee-2000-4000-8000-000000000002', 'Gone Co Sdn Bhd', 'Q1-REG-2', null, null, null, null, null, now(), now(), now()),
       ('eeeeeeee-2000-4000-8000-000000000003', 'Epsilon Works', 'Q1-REG-3', 'Q1 PIC Three', 'pic3@q1.invalid', null, null, 'Q1 Office 3', now(), now(), null),
       ('eeeeeeee-2000-4000-8000-000000000004', 'Zeta Archive Bhd', 'Q1-REG-4', null, null, null, null, null, now(), now(), null);

insert into public.sales_lead_metadata (id, lead_source, source_id, status, priority, created_at, updated_at, is_test, qualification_status)
select ('eeeeeeee-3000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'enquiry', ('eeeeeeee-4000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       'qualified', 'medium', now() - interval '20 days', now(), (i = 3), 'pending'
from generate_series(1, 6) as i;
insert into public.sales_opportunities (id, lead_metadata_id, opportunity_no, company_name, contact_person, contact_email, contact_phone, title, stage,
                                        company_id, created_at, updated_at, is_test)
values
 ('eeeeeeee-5000-4000-8000-000000000001', 'eeeeeeee-3000-4000-8000-000000000001', 'OPP-Q1-0001', 'ABC Sdn. Bhd.', 'Q1 Opp Contact 1', 'oc1@q1.invalid', '+60-8-000001', 'Q1 open', 'qualified', null, now() - interval '19 days', now(), false),
 ('eeeeeeee-5000-4000-8000-000000000002', 'eeeeeeee-3000-4000-8000-000000000002', 'OPP-Q1-0002', 'Zeta Archive Bhd', 'Q1 Opp Contact 2', 'oc2@q1.invalid', null, 'Q1 archived', 'archived', 'eeeeeeee-2000-4000-8000-000000000004', now() - interval '19 days', now(), false),
 ('eeeeeeee-5000-4000-8000-000000000003', 'eeeeeeee-3000-4000-8000-000000000003', 'OPP-Q1-0003', 'Testco Sdn Bhd', 'Q1 Opp Contact 3', 'oc3@q1.invalid', null, 'Q1 test', 'qualified', null, now() - interval '19 days', now(), true),
 ('eeeeeeee-5000-4000-8000-000000000004', 'eeeeeeee-3000-4000-8000-000000000004', 'OPP-Q1-0004', 'Wonco Berhad', 'Q1 Opp Contact 4', 'oc4@q1.invalid', null, 'Q1 won', 'won', null, now() - interval '19 days', now(), false),
 ('eeeeeeee-5000-4000-8000-000000000005', 'eeeeeeee-3000-4000-8000-000000000005', 'OPP-Q1-0005', 'Delta Teknik Sdn Bhd', 'Q1 Opp Contact 5', 'oc5@q1.invalid', null, 'Q1 company open', 'quotation', 'eeeeeeee-2000-4000-8000-000000000001', now() - interval '19 days', now(), false),
 ('eeeeeeee-5000-4000-8000-000000000006', 'eeeeeeee-3000-4000-8000-000000000006', 'OPP-Q1-0006', 'Lostco PLT', 'Q1 Opp Contact 6', 'oc6@q1.invalid', null, 'Q1 lost', 'lost', null, now() - interval '19 days', now(), false);
set local session_replication_role = origin;

insert into q1t.ids values
 ('opp_open', 'eeeeeeee-5000-4000-8000-000000000001'), ('opp_archived', 'eeeeeeee-5000-4000-8000-000000000002'),
 ('opp_test', 'eeeeeeee-5000-4000-8000-000000000003'), ('opp_won', 'eeeeeeee-5000-4000-8000-000000000004'),
 ('opp_company', 'eeeeeeee-5000-4000-8000-000000000005'), ('opp_lost', 'eeeeeeee-5000-4000-8000-000000000006'),
 ('co_delta', 'eeeeeeee-2000-4000-8000-000000000001'), ('co_gone', 'eeeeeeee-2000-4000-8000-000000000002'),
 ('co_eps', 'eeeeeeee-2000-4000-8000-000000000003'), ('co_zeta', 'eeeeeeee-2000-4000-8000-000000000004');
