-- SF-UX02 ONB-1 suite (T1-T20 except the two-session T5/T14, which live in conc.sh). Runs after 10_seed.sql inside a
-- rolled-back transaction. onb1.stage = 'pre' (RED, RPCs absent) or 'post' (GREEN). Every check is written for the
-- post-state; in RED the RPC checks are expected to FAIL (function missing) and the invariant checks to PASS.
\set ON_ERROR_STOP on
do $suite$
declare
  r text; c0 text; c1 text; v_upd timestamptz; v_upd2 timestamptz; v_won timestamptz; v_stage text; v_new uuid;
begin
  -- T0 (bug reproduction, both stages): the direct UPDATE the panel used is filtered to zero rows on a Won opportunity.
  r := o1t.try('AD', format('update public.sales_opportunities set company_id = %L where id = %L', o1t.id('co_eps'), o1t.id('won_a')));
  perform o1t.check('T0 direct UPDATE company_id on Won = 0 rows (won RLS kept)', r = 'rows:0', r);

  -- T1: link an existing company to a Won opportunity.
  select updated_at into v_upd from public.sales_opportunities where id = o1t.id('won_a');
  r := o1t.link('AD', 'won_a', 'co_eps', true);
  perform o1t.check('T1 admin links existing company on Won -> linked', r = 'val:linked', r);
  perform o1t.check('T1 company_id set', o1t.opp_co('won_a') is not distinct from o1t.id('co_eps'));
  perform o1t.check('T1 one company_linked activity', o1t.acts('won_a', 'company_linked') = 1, o1t.acts('won_a', 'company_linked')::text);
  r := o1t.link('SS', 'won_c', 'co_abc');
  perform o1t.check('T1 Sales Staff (Custom editor, opportunities edit) links on Won -> linked', r = 'val:linked', r);
  r := o1t.link('CE', 'won_c', 'co_abc');
  perform o1t.check('T1 Custom editor with companies edit (not admin) may link -> linked', r = 'val:linked', r);
  r := o1t.link('AV', 'won_c', 'co_abc');
  perform o1t.check('T1 admin with companies view only may link -> linked', r = 'val:linked', r);

  -- T2: create + link on a Won opportunity, in one transaction.
  c0 := o1t.counts();
  r := o1t.mk('AD', 'won_b', '{"company_name":"Newco Teknik Sdn Bhd","registration_no":"ONB1-REG-9","city":"Shah Alam","status":"active","bogus":"x","created_by":"00000000-0000-0000-0000-000000000000"}', true);
  perform o1t.check('T2 admin creates + links on Won -> created_linked', r = 'val:created_linked', r);
  select id into v_new from public.companies where company_name = 'Newco Teknik Sdn Bhd' and deleted_at is null;
  perform o1t.check('T2 new company linked', v_new is not null and o1t.opp_co('won_b') = v_new);
  perform o1t.check('T2 whitelisted column kept, unknown keys ignored, created_by stamped by trigger not input',
    (select city = 'Shah Alam' and registration_no = 'ONB1-REG-9' and created_by is distinct from '00000000-0000-0000-0000-000000000000'::uuid
     from public.companies where id = v_new));
  perform o1t.check('T2 one company_created activity', o1t.acts('won_b', 'company_created') = 1, o1t.acts('won_b', 'company_created')::text);
  perform o1t.check('T2 exactly one new company row', split_part(o1t.counts(), '/', 1)::int = split_part(c0, '/', 1)::int + 1, c0 || ' -> ' || o1t.counts());

  -- T3: a forced failure of the link UPDATE rolls the company insert back (no orphan).
  create function o1t.boom() returns trigger language plpgsql as $b$ begin raise exception 'onb1_forced_failure'; end $b$;
  create trigger o1t_boom before update of company_id on public.sales_opportunities
    for each row when (new.id = 'dddddddd-5000-4000-8000-000000000008') execute function o1t.boom();
  c0 := o1t.counts();
  r := o1t.mk('AD', 'won_c', '{"company_name":"Orphan Check Sdn Bhd"}', true);
  c1 := o1t.counts();
  perform o1t.check('T3 forced link failure -> error', r like 'err:%onb1_forced_failure%', r);
  perform o1t.check('T3 no company, activity or link left behind', r like 'err:%onb1_forced_failure%' and c0 = c1 and not exists (select 1 from public.companies where company_name = 'Orphan Check Sdn Bhd'), c0 || ' -> ' || c1);
  drop trigger o1t_boom on public.sales_opportunities;
  drop function o1t.boom();

  -- T4 / T15: duplicates are refused with the existing id; nothing is written.
  c0 := o1t.counts();
  r := o1t.mk('AD', 'won_c', '{"company_name":"abc sdn. bhd."}');
  perform o1t.check('T4 duplicate name (case, dots) -> onb1_duplicate_name + existing id', r = 'err:P0001:onb1_duplicate_name|' || o1t.id('co_abc'), r);
  r := o1t.mk('AD', 'won_c', '{"company_name":"  ABC   SDN BHD  "}');
  perform o1t.check('T4 duplicate name (spaces) -> onb1_duplicate_name', r like 'err:P0001:onb1_duplicate_name|%', r);
  r := o1t.mk('AD', 'won_c', '{"company_name":"Totally Unique Works","registration_no":" onb1-reg-3 "}');
  perform o1t.check('T4 duplicate registration_no (lower/btrim) -> onb1_duplicate_regno + existing id', r = 'err:P0001:onb1_duplicate_regno|' || o1t.id('co_eps'), r);
  perform o1t.check('T4 refusals wrote nothing', o1t.counts() = c0, c0 || ' -> ' || o1t.counts());
  r := o1t.mk('AD', 'won_c', '{"company_name":"Gone Co Sdn Bhd"}');
  perform o1t.check('T4 a soft-deleted company does not count as a duplicate -> created_linked', r = 'val:created_linked', r);
  perform o1t.check('T15 normaliser: "ABC Sdn Bhd" = "ABC SDN. BHD."', app.normalize_company_name('ABC Sdn Bhd') = app.normalize_company_name('ABC SDN. BHD.'));

  -- T6: already linked to a different company.
  c0 := o1t.counts();
  r := o1t.link('AD', 'won_linked', 'co_eps');
  perform o1t.check('T6 link when linked to another company -> onb1_already_linked', r = 'err:P0001:onb1_already_linked', r);
  r := o1t.mk('AD', 'won_linked', '{"company_name":"Second Link Sdn Bhd"}');
  perform o1t.check('T6 create when already linked -> onb1_already_linked', r = 'err:P0001:onb1_already_linked', r);
  perform o1t.check('T6 nothing written', o1t.counts() = c0);

  -- T7 / T11: other columns of a Won opportunity stay blocked; the guard still protects stage and won_at.
  r := o1t.try('AD', format('update public.sales_opportunities set title = %L where id = %L', 'changed', o1t.id('won_a')));
  perform o1t.check('T7 direct UPDATE of another column on Won = 0 rows', r = 'rows:0', r);
  r := o1t.try('SS', format('update public.sales_opportunities set estimated_value = 1 where id = %L', o1t.id('won_b')));
  perform o1t.check('T7 Sales Staff direct UPDATE on Won = 0 rows', r = 'rows:0', r);
  select won_at, stage into v_won, v_stage from public.sales_opportunities where id = o1t.id('won_a');
  perform o1t.check('T11 after the RPC link, stage and won_at unchanged', v_stage = 'won' and v_won is not null);
  r := o1t.try('AD', format('update public.sales_opportunities set stage = %L where id = %L', 'new', o1t.id('won_a')));
  perform o1t.check('T11 direct stage change on Won = 0 rows', r = 'rows:0', r);
  perform o1t.check('T11 guard and won RLS unchanged (pins)',
    md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) = '8e44cd61066cb9c2c45ec4820b732657'
    and (select md5(qual) || md5(with_check) from pg_policies where schemaname = 'public' and tablename = 'sales_opportunities'
         and policyname = 'sales_opportunities_update') = 'bdf40f1e9fef9aae4e769d43df2a1af5bdf40f1e9fef9aae4e769d43df2a1af5'
    and (select md5(with_check) from pg_policies where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_admin_insert') = '591e7620755b7589e6e00d425387792a'
    and (select md5(qual) from pg_policies where schemaname = 'public' and tablename = 'companies' and policyname = 'companies_staff_read') = 'aa82bd4e2529fbbb404b76318ac7352f');

  -- T8 / T16 / T13: authorisation.
  c0 := o1t.counts();
  r := o1t.link('FQ', 'won_c', 'co_abc');
  perform o1t.check('T8 Finance without opportunities edit: link -> 42501', r like 'err:42501:%', r);
  r := o1t.mk('FQ', 'won_c', '{"company_name":"T8 Finance Co"}');
  perform o1t.check('T8 Finance without opportunities edit: create -> 42501', r like 'err:42501:%', r);
  r := o1t.link('IA', 'won_c', 'co_abc');
  perform o1t.check('T16 inactive admin: link -> 42501', r like 'err:42501:%', r);
  r := o1t.mk('IA', 'won_c', '{"company_name":"T16 Inactive Co"}');
  perform o1t.check('T16 inactive admin: create -> 42501', r like 'err:42501:%', r);
  r := o1t.mk('CE', 'won_c', '{"company_name":"T13 Editor Co"}');
  perform o1t.check('T13 Custom editor with companies edit, not admin: create RPC -> 42501', r like 'err:42501:%', r);
  r := o1t.try('CE', 'insert into public.companies (company_name) values (''T13 Direct Insert Co'')');
  perform o1t.check('T13 same persona: direct INSERT into companies denied (N-d parity)', r like 'err:42501:%', r);
  r := o1t.mk('AV', 'won_c', '{"company_name":"AV View Only Co"}');
  perform o1t.check('T13 admin with companies view only: create RPC -> 42501', r like 'err:42501:%', r);
  r := o1t.mk('SS', 'won_c', '{"company_name":"SS Create Co"}');
  perform o1t.check('T13 Sales Staff (no companies grant): create RPC -> 42501', r like 'err:42501:%', r);
  perform o1t.check('T8/T13/T16 refusals wrote nothing', o1t.counts() = c0, c0 || ' -> ' || o1t.counts());

  -- T9: non-Won behaviour unchanged; the RPC also works on open stages.
  r := o1t.try('SS', format('update public.sales_opportunities set company_id = %L where id = %L', o1t.id('co_eps'), o1t.id('open')));
  perform o1t.check('T9 direct UPDATE on an open opportunity still = 1 row (policy unchanged)', r = 'rows:1', r);
  r := o1t.link('SS', 'open', 'co_eps');
  perform o1t.check('T9 RPC link on qualified -> linked', r = 'val:linked', r);
  r := o1t.link('AD', 'neg', 'co_eps');
  perform o1t.check('T9 RPC link on negotiation -> linked', r = 'val:linked', r);
  r := o1t.mk('AD', 'open', '{"company_name":"Open Stage Newco"}');
  perform o1t.check('T9 RPC create on qualified -> created_linked', r = 'val:created_linked', r);

  -- T10: grants.
  perform o1t.check('T10 link ACL exactly postgres + authenticated',
    (select coalesce(proacl::text, '') from pg_proc where oid = to_regprocedure('public.link_opportunity_company(uuid,uuid)')) = '{postgres=X/postgres,authenticated=X/postgres}');
  perform o1t.check('T10 create ACL exactly postgres + authenticated',
    (select coalesce(proacl::text, '') from pg_proc where oid = to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)')) = '{postgres=X/postgres,authenticated=X/postgres}');
  perform o1t.check('T10 anon / service_role have no EXECUTE, authenticated has',
    to_regprocedure('public.link_opportunity_company(uuid,uuid)') is not null
    and not has_function_privilege('anon', 'public.link_opportunity_company(uuid,uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.link_opportunity_company(uuid,uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.link_opportunity_company(uuid,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.create_company_and_link_opportunity(uuid,jsonb)', 'execute')
    and not has_function_privilege('service_role', 'public.create_company_and_link_opportunity(uuid,jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.create_company_and_link_opportunity(uuid,jsonb)', 'execute'));
  r := o1t.as_('ANON', format('select public.link_opportunity_company(%L::uuid, %L::uuid)::text', o1t.id('won_c'), o1t.id('co_abc')), true, false);
  perform o1t.check('T10 anon call -> 42501', r like 'err:42501:%', r);
  perform o1t.check('T10 both functions SECURITY DEFINER, owner postgres, search_path empty',
    (select count(*) from pg_proc where oid in (to_regprocedure('public.link_opportunity_company(uuid,uuid)'), to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)'))
       and prosecdef and pg_get_userbyid(proowner) = 'postgres' and proconfig = array['search_path=""']) = 2);

  -- T17 / T18 / cancelled: closed stages refused for both RPCs.
  c0 := o1t.counts();
  r := o1t.link('AD', 'lost', 'co_eps');
  perform o1t.check('T17 lost: link -> onb1_opportunity_closed', r = 'err:P0001:onb1_opportunity_closed', r);
  r := o1t.mk('AD', 'lost', '{"company_name":"T17 Lost Co"}');
  perform o1t.check('T17 lost: create -> onb1_opportunity_closed', r = 'err:P0001:onb1_opportunity_closed', r);
  r := o1t.link('AD', 'archived', 'co_eps');
  perform o1t.check('T18 archived: link -> onb1_opportunity_closed', r = 'err:P0001:onb1_opportunity_closed', r);
  r := o1t.mk('AD', 'archived', '{"company_name":"T18 Archived Co"}');
  perform o1t.check('T18 archived: create -> onb1_opportunity_closed', r = 'err:P0001:onb1_opportunity_closed', r);
  r := o1t.link('AD', 'cancelled', 'co_eps');
  perform o1t.check('T18b cancelled: link -> onb1_opportunity_cancelled', r = 'err:P0001:onb1_opportunity_cancelled', r);
  r := o1t.mk('AD', 'cancelled', '{"company_name":"T18 Cancelled Co"}');
  perform o1t.check('T18b cancelled: create -> onb1_opportunity_cancelled', r = 'err:P0001:onb1_opportunity_cancelled', r);
  perform o1t.check('T17/T18 nothing written', o1t.counts() = c0);

  -- T19: a company the caller cannot see (soft-deleted / missing) and a missing opportunity.
  r := o1t.link('AD', 'won_c', 'co_gone');
  perform o1t.check('T19 soft-deleted company -> onb1_company_not_found', r = 'err:P0001:onb1_company_not_found', r);
  r := o1t.link('AD', 'won_c', 'dddddddd-2000-4000-8000-0000000000ff');
  perform o1t.check('T19 missing company -> onb1_company_not_found', r = 'err:P0001:onb1_company_not_found', r);
  r := o1t.link('AD', 'dddddddd-5000-4000-8000-0000000000ff', 'co_abc');
  perform o1t.check('T19 missing opportunity -> onb1_opportunity_not_found', r = 'err:P0001:onb1_opportunity_not_found', r);
  r := o1t.mk('AD', 'won_c', '{"company_name":"   "}');
  perform o1t.check('T19 blank company name -> onb1_invalid_input', r = 'err:P0001:onb1_invalid_input', r);

  -- T20: linking the same company again is a no-op.
  select updated_at into v_upd2 from public.sales_opportunities where id = o1t.id('won_linked');
  c0 := o1t.counts();
  r := o1t.link('AD', 'won_linked', 'co_delta');
  perform o1t.check('T20 same company again -> already_linked_same', r = 'val:already_linked_same', r);
  r := o1t.link('AD', 'won_linked', 'co_delta', true);
  perform o1t.check('T20 no activity, no updated_at change', r = 'val:already_linked_same' and o1t.counts() = c0 and o1t.acts('won_linked', 'company_linked') = 0
    and (select updated_at from public.sales_opportunities where id = o1t.id('won_linked')) = v_upd2, r);
end
$suite$;
