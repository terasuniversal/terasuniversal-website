-- SF-UX02 Phase C M-C0 persona suite (OWNER-CRM-GO-C-LOCAL-v2-20261209). Local Docker fixture only, synthetic data.
-- Run inside a transaction the caller rolls back. psql variable c0.stage = 'pre' asserts the RBAC M-04 policy (the
-- BL-SFUX02-OPP-RLS exposure is reproduced: RED), 'post' asserts M-C0 (GREEN). Positive cases must pass in both.
-- Output: 'CHECK PASS|FAIL <label> (detail)'. Details carry row counts and error codes only.
\set ON_ERROR_STOP on
create schema c0t;

create table c0t.persona (code text primary key, uid uuid, role public.user_role, modules jsonb, note text);
insert into c0t.persona values
 ('SA', 'cccccccc-0000-4000-8000-000000000001', 'super_admin', '{}', 'Super Admin'),
 ('FB', 'cccccccc-0000-4000-8000-000000000002', 'editor', '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"view","sales_reports":"view"}', 'Finance BASELINE (= Aida Prod 2b6fdffb shape)'),
 ('FT', 'cccccccc-0000-4000-8000-000000000003', 'editor', '{"hrdf_claims":"view","invoices":"edit","sales_quotations":"edit","sales_reports":"view"}', 'Finance TARGET_B (A2 shape)'),
 ('SS', 'cccccccc-0000-4000-8000-000000000004', 'editor', '{"sales":"view","sales_leads":"edit","sales_opportunities":"edit","sales_quotations":"edit","sales_followups":"edit","sales_tasks":"edit","sales_reports":"view","hrdf_claims":"view"}', 'Sales Staff preset'),
 ('AD', 'cccccccc-0000-4000-8000-000000000005', 'admin', '{"companies":"edit","sales_opportunities":"edit","sales_leads":"edit"}', 'Admin with companies + opportunities edit (createCompany link)'),
 ('VO', 'cccccccc-0000-4000-8000-000000000006', 'editor', '{"sales_quotations":"view","sales_leads":"view","invoices":"view"}', 'View-only staff');

insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@c0.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'C0 ' || code) from c0t.persona;
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = true, access_control_enabled = (x.role <> 'super_admin')
from c0t.persona x where x.uid = p.id;
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from c0t.persona x, jsonb_each(x.modules) m;

create function c0t.claims(p_code text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select uid from c0t.persona where code = p_code), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select uid::text from c0t.persona where code = p_code), true),
         set_config('request.jwt.claim.role', 'authenticated', true);
$$;
create function c0t.unclaim() returns void language sql as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
$$;

-- Runs p_sql as persona p_code through role authenticated. keep=true keeps the effect; keep=false undoes it.
-- Returns 'rows:<n>' or 'err:<sqlstate>:<message prefix>'.
create function c0t.as_(p_code text, p_sql text, p_keep boolean) returns text language plpgsql as $$
declare v_n int; v_out text;
begin
  begin
    perform c0t.claims(p_code);
    set local role authenticated;
    execute p_sql;
    get diagnostics v_n = row_count;
    reset role;
    perform c0t.unclaim();
    v_out := 'rows:' || v_n;
    if not p_keep then raise exception 'c0_undo'; end if;
  exception when others then
    reset role;
    perform c0t.unclaim();
    if sqlerrm = 'c0_undo' then return v_out; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 50);
  end;
  return v_out;
end $$;
create function c0t.try(p_code text, p_sql text) returns text language sql as $$ select c0t.as_(p_code, p_sql, false) $$;
create function c0t.run(p_code text, p_sql text) returns text language sql as $$ select c0t.as_(p_code, p_sql, true) $$;

create function c0t.check(p_label text, p_ok boolean, p_detail text default '') returns void language plpgsql as $$
begin
  raise notice '%', case when coalesce(p_ok, false) then 'CHECK PASS ' else 'CHECK FAIL ' end || p_label
    || case when coalesce(p_detail, '') <> '' then ' (' || p_detail || ')' else '' end;
end $$;

create table c0t.ids (k text primary key, id uuid);
create function c0t.id(p_k text) returns uuid language sql stable as $$ select id from c0t.ids where k = p_k $$;
create function c0t.items() returns text language sql immutable as $$ select '[{"description":"C0 course","quantity":1,"unit":"pax","unit_price":100}]' $$;

-- Synthetic business data, created as SA through the real RPCs.
do $seed$
declare v_lead uuid; v_opp uuid; v_q uuid; k text;
begin
  perform c0t.claims('SA');
  foreach k in array array['open', 'lost', 'arch', 'won', 'p01', 'p02', 'p03', 'p04', 'p05', 'ss_lost'] loop
    v_lead := public.create_internal_sales_lead('C0 ' || k, k || '@c0.invalid', null, 'C0 Sdn Bhd', 'WAH', null, null, null, null);
    v_opp := public.convert_lead_to_opportunity(v_lead, 'C0 Opp ' || k, current_date + 30, 1000);
    insert into c0t.ids values ('opp_' || k, v_opp);
  end loop;
  v_lead := public.create_internal_sales_lead('C0 lead04', 'lead04@c0.invalid', null, 'C0 Sdn Bhd', 'WAH', null, null, null, null);
  insert into c0t.ids values ('lead_p04', v_lead);
  -- open opportunity with a sent quotation (stage moves with the quotation as in Production)
  v_q := public.create_quotation_with_items(c0t.id('opp_open'), '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  perform public.mark_quotation_sent(v_q);
  -- won opportunity through the governed accept path
  v_q := public.create_quotation_with_items(c0t.id('opp_won'), '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  perform public.mark_quotation_sent(v_q);
  perform public.accept_quotation(v_q);
  -- quotation for P-02 reject
  v_q := public.create_quotation_with_items(c0t.id('opp_p02'), '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  perform public.mark_quotation_sent(v_q);
  insert into c0t.ids values ('q_p02', v_q);
  -- lost opportunity through the governed lost path
  perform public.mark_opportunity_lost(c0t.id('opp_lost'), 'other');
  perform c0t.unclaim();
  -- archived has no RPC; shaped directly as postgres (RLS not applicable to the fixture owner)
  update public.sales_opportunities set stage = 'archived' where id = c0t.id('opp_arch');
  insert into public.companies (company_name) values ('C0 Link Co') returning id into v_opp;
  insert into c0t.ids values ('company', v_opp);
end $seed$;

do $suite$
declare
  v_post boolean := current_setting('c0.stage') = 'post';
  v_exp text := case when current_setting('c0.stage') = 'post' then 'rows:0' else 'rows:1' end;
  r text; o uuid := c0t.id('opp_open'); s text;
begin
  -- Fixture sanity
  select stage into s from public.sales_opportunities where id = o;
  perform c0t.check('FX open opportunity is open', s not in ('won', 'lost', 'cancelled', 'archived'), 'stage=' || s);
  select stage into s from public.sales_opportunities where id = c0t.id('opp_won');  perform c0t.check('FX won fixture', s = 'won', s);
  select stage into s from public.sales_opportunities where id = c0t.id('opp_lost'); perform c0t.check('FX lost fixture', s = 'lost', s);
  select stage into s from public.sales_opportunities where id = c0t.id('opp_arch'); perform c0t.check('FX archived fixture', s = 'archived', s);

  -- O-01..O-04: Finance TARGET_B direct UPDATE (RED pre = 1 row, GREEN post = 0 rows)
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'lost' where id = %L$s$, o));
  perform c0t.check('O-01 FT open->lost', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'archived' where id = %L$s$, o));
  perform c0t.check('O-02 FT open->archived', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set contact_person = 'X', contact_email = 'x@c0.invalid', contact_phone = '0', estimated_value = 1 where id = %L$s$, o));
  perform c0t.check('O-03 FT contact/value edit on open', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = stage where id = %L$s$, c0t.id('opp_lost')));
  perform c0t.check('O-04a FT edit existing lost', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'quotation' where id = %L$s$, c0t.id('opp_lost')));
  perform c0t.check('O-04b FT reopen lost', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = stage where id = %L$s$, c0t.id('opp_arch')));
  perform c0t.check('O-04c FT edit existing archived', r = v_exp, r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'quotation' where id = %L$s$, c0t.id('opp_arch')));
  perform c0t.check('O-04d FT reopen archived', r = v_exp, r);
  -- O-05: won/cancelled stay refused in both states (guard error pre; 0 rows post)
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'won' where id = %L$s$, o));
  perform c0t.check('O-05a FT open->won refused', r = 'rows:0' or r like 'err:%', r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = 'cancelled' where id = %L$s$, o));
  perform c0t.check('O-05b FT open->cancelled refused', r = 'rows:0' or r like 'err:%', r);
  r := c0t.try('FT', format($s$insert into public.sales_opportunities (title, stage) values ('C0 FT insert', 'new')$s$));
  perform c0t.check('O-06 FT insert refused', r like 'err:42501%', r);

  -- N-17: BASELINE Finance and View-only: no UPDATE in either state
  r := c0t.try('FB', format($s$update public.sales_opportunities set stage = 'lost' where id = %L$s$, o));
  perform c0t.check('N-17a FB open->lost', r = 'rows:0', r);
  r := c0t.try('FB', format($s$update public.sales_opportunities set contact_person = 'X' where id = %L$s$, o));
  perform c0t.check('N-17b FB contact edit', r = 'rows:0', r);
  r := c0t.try('VO', format($s$update public.sales_opportunities set stage = 'archived' where id = %L$s$, o));
  perform c0t.check('N-17c VO open->archived', r = 'rows:0', r);
  -- N-18: nobody edits won directly
  r := c0t.try('SS', format($s$update public.sales_opportunities set stage = stage where id = %L$s$, c0t.id('opp_won')));
  perform c0t.check('N-18a SS edit won', r = 'rows:0', r);
  r := c0t.try('FT', format($s$update public.sales_opportunities set stage = stage where id = %L$s$, c0t.id('opp_won')));
  perform c0t.check('N-18b FT edit won', r = 'rows:0', r);

  -- P-03: Sales direct writes unchanged (stage, assignment, company link)
  r := c0t.try('SS', format($s$update public.sales_opportunities set stage = 'negotiation', updated_at = now() where id = %L$s$, c0t.id('opp_p03')));
  perform c0t.check('P-03a SS stage change', r = 'rows:1', r);
  r := c0t.try('SS', format($s$update public.sales_opportunities set assigned_to = %L, updated_at = now() where id = %L$s$, 'cccccccc-0000-4000-8000-000000000004', c0t.id('opp_p03')));
  perform c0t.check('P-03b SS assignment', r = 'rows:1', r);
  r := c0t.try('SS', format($s$update public.sales_opportunities set company_id = %L, updated_at = now() where id = %L$s$, c0t.id('company'), c0t.id('opp_p03')));
  perform c0t.check('P-03c SS company link', r = 'rows:1', r);
  r := c0t.try('SS', format($s$update public.sales_opportunities set title = 'C0 edited', estimated_value = 2000, updated_at = now() where id = %L$s$, c0t.id('opp_p03')));
  perform c0t.check('P-03d SS edit details', r = 'rows:1', r);
  -- Sales keeps direct lost (BL-SFUX02-OPP-STAGE: unchanged by design)
  r := c0t.try('SS', format($s$update public.sales_opportunities set stage = 'lost' where id = %L$s$, c0t.id('opp_ss_lost')));
  perform c0t.check('P-03e SS direct lost unchanged', r = 'rows:1', r);
  -- P-04: Sales RPCs
  r := c0t.try('SS', format($s$select public.mark_opportunity_lost(%L, 'other')$s$, c0t.id('opp_p04')));
  perform c0t.check('P-04a SS mark_opportunity_lost', r = 'rows:1', r);
  r := c0t.try('SS', format($s$select public.convert_lead_to_opportunity(%L, 'C0 conv', current_date + 7, 10)$s$, c0t.id('lead_p04')));
  perform c0t.check('P-04b SS convert_lead_to_opportunity', r = 'rows:1', r);
  -- P-05: Admin createCompany link step (companies:edit + sales_opportunities:edit)
  r := c0t.try('AD', format($s$update public.sales_opportunities set company_id = %L, updated_at = now() where id = %L$s$, c0t.id('company'), c0t.id('opp_p05')));
  perform c0t.check('P-05 AD company link', r = 'rows:1', r);

  -- P-02: Finance TARGET_B quotation RPCs
  r := c0t.try('FT', format($s$select public.reject_quotation(%L, 'C0 reject')$s$, c0t.id('q_p02')));
  perform c0t.check('P-02a FT reject_quotation', r = 'rows:1', r);
  r := c0t.try('FT', format($s$select public.create_quotation_revision(%L, %L)$s$, c0t.id('q_p02'), gen_random_uuid()));
  perform c0t.check('P-02b FT create_quotation_revision', r = 'rows:1', r);
  -- P-01a: Finance TARGET_B end to end; the opportunity becomes won through definer paths only (kept, then checked)
  r := c0t.run('FT', format($s$select set_config('c0.q', public.create_quotation_with_items(%L, '{"valid_until":"2099-12-31"}'::jsonb, %L::jsonb, %L)::text, true)$s$,
    c0t.id('opp_p01'), c0t.items(), gen_random_uuid()));
  perform c0t.check('P-01a.1 FT create_quotation_with_items', r = 'rows:1', r);
  r := c0t.run('FT', format($s$select public.mark_quotation_sent(%L)$s$, current_setting('c0.q', true)));
  perform c0t.check('P-01a.2 FT mark_quotation_sent', r = 'rows:1', r);
  r := c0t.run('FT', format($s$select public.accept_quotation(%L)$s$, current_setting('c0.q', true)));
  perform c0t.check('P-01a.3 FT accept_quotation', r = 'rows:1', r);
  select stage into s from public.sales_opportunities where id = c0t.id('opp_p01');
  perform c0t.check('P-01a.4 opportunity won via definer path', s = 'won', 'stage=' || s);
  -- Baseline Finance still cannot run quotation RPCs (unchanged)
  r := c0t.try('FB', format($s$select public.reject_quotation(%L, 'x')$s$, c0t.id('q_p02')));
  perform c0t.check('N-17d FB reject_quotation refused', r like 'err:42501%', r);
end $suite$;

-- Policy state under test
select 'POLICY ' || md5(qual) || ' ' || md5(with_check) from pg_policies where tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update';
