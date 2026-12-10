-- SF-UX02 Q0 M-Q0a persona suite. Runs after 10_seed.sql in the same rolled-back transaction, with
-- q0.stage = 'pre' (RED: migration not applied) or 'post' (GREEN: migration applied). Prints CHECK PASS|FAIL lines.
\set ON_ERROR_STOP on

create table q0t.calls (fn text primary key, ok_sql text, bad_sql text, bad_err text);
insert into q0t.calls values
 ('refs', 'select * from public.get_opportunity_refs(array(select id from public.sales_opportunities order by id limit 5))',
          'select * from public.get_opportunity_refs(null)', 'invalid_input:ids'),
 ('fallback', 'select * from public.get_quotation_customer_fallback((select id from public.sales_quotations order by id limit 1))',
          'select * from public.get_quotation_customer_fallback(null)', 'invalid_input:quotation'),
 ('picker', 'select * from public.list_quotable_opportunities(null, 10, 0)',
          'select * from public.list_quotable_opportunities(null, 0, 0)', 'invalid_input:limit'),
 ('report', 'select public.get_sales_report_metrics(''2026-01-01'', ''2027-01-01'')',
          'select public.get_sales_report_metrics(null, null)', 'invalid_input:range');

-- Who may call what (Q0 v1.2 §3.2 gates; picker = sales_quotations edit, Q1 v1.1 §4.1(3)).
create table q0t.allow (fn text, code text, primary key (fn, code));
insert into q0t.allow values
 ('refs', 'SA'), ('refs', 'FB'), ('refs', 'FT'), ('refs', 'SS'), ('refs', 'VO'), ('refs', 'IV'),
 ('fallback', 'SA'), ('fallback', 'FB'), ('fallback', 'FT'), ('fallback', 'SS'), ('fallback', 'VO'),
 ('picker', 'SA'), ('picker', 'FT'), ('picker', 'SS'),
 ('report', 'SA'), ('report', 'FB'), ('report', 'FT'), ('report', 'SS'), ('report', 'RO');

do $suite$
declare
  v_stage text := current_setting('q0.stage');
  v_q0b text := coalesce(nullif(current_setting('q0.q0b', true), ''), 'off');
  c record; p record;
  v text; v_ok boolean; v_allowed boolean;
  v_q uuid; v_o uuid; v_ids text; v_all_ids text; v_fb uuid := (select uid from q0t.persona where code = 'FB');
begin
  -- Baseline exposure that M-Q0a does NOT change (M-Q0b closes it): Finance can read opportunity contact columns directly.
  v := q0t.try('FB', 'select contact_email from public.sales_opportunities where contact_email is not null');
  if v_q0b = 'on' then
    perform q0t.check(v_stage || ' B-1 with M-Q0b: Finance preset reads 0 opportunity rows directly', v = 'rows:0', v);
  else
    perform q0t.check(v_stage || ' B-1 Finance preset still reads opportunity contact columns directly (unchanged by M-Q0a; M-Q0b scope)', v like 'rows:%' and v <> 'rows:0', v);
  end if;
  v := q0t.try('FB', 'select status from public.sales_lead_metadata');
  if v_q0b = 'on' then
    perform q0t.check(v_stage || ' B-2 with M-Q0b: Finance preset reads 0 lead rows', v = 'rows:0', v);
  else
    perform q0t.check(v_stage || ' B-2 Finance preset lead-metadata visibility recorded (unchanged by M-Q0a)', v like 'rows:%' or v like 'err:%', v);
  end if;

  if v_stage = 'pre' then
    for c in select * from q0t.calls order by fn loop
      v := q0t.try('SA', c.ok_sql);
      perform q0t.check('pre RED ' || c.fn || ' absent before migration (42883)', v like 'err:42883:%', v);
    end loop;
    return;
  end if;

  -- Catalog shape: definer, owner postgres, search_path '', STABLE, execute only for authenticated.
  for c in select * from (values ('public.get_opportunity_refs(uuid[])'), ('public.get_quotation_customer_fallback(uuid)'),
                                  ('public.list_quotable_opportunities(text,integer,integer)'),
                                  ('public.get_sales_report_metrics(timestamptz,timestamptz)')) x(sig) loop
    select pr.prosecdef and pg_get_userbyid(pr.proowner) = 'postgres' and pr.proconfig = array['search_path=""'] and pr.provolatile = 's'
           and not has_function_privilege('anon', pr.oid, 'EXECUTE') and has_function_privilege('authenticated', pr.oid, 'EXECUTE')
           and not has_function_privilege('service_role', pr.oid, 'EXECUTE')
           and not exists (select 1 from aclexplode(pr.proacl) a where a.grantee = 0)
      into v_ok from pg_proc pr where pr.oid = to_regprocedure(c.sig);
    perform q0t.check('S-1 ' || c.sig || ' definer/owner/search_path/STABLE/grants', v_ok);
  end loop;
  perform q0t.check('S-2 no contact column in refs/picker/report result types',
    not exists (select 1 from pg_proc pr where pr.oid in (to_regprocedure('public.get_opportunity_refs(uuid[])'),
                to_regprocedure('public.list_quotable_opportunities(text,integer,integer)'), to_regprocedure('public.get_sales_report_metrics(timestamptz,timestamptz)'))
                and pg_get_function_result(pr.oid) ~* '(contact|email|phone|person)'),
    (select string_agg(pg_get_function_result(to_regprocedure(s)), ' ; ') from unnest(array['public.get_opportunity_refs(uuid[])', 'public.list_quotable_opportunities(text,integer,integer)']) s));

  -- P: permission matrix, valid input. N: same personas, invalid input -> unauthorized still get forbidden (never invalid_input).
  for c in select * from q0t.calls order by fn loop
    for p in select code, role, active from q0t.persona order by code loop
      v_allowed := exists (select 1 from q0t.allow a where a.fn = c.fn and a.code = p.code);
      v := q0t.try(p.code, c.ok_sql);
      perform q0t.check(format('P %s %s (%s%s) %s', c.fn, p.code, p.role, case when p.active then '' else ',inactive' end,
                               case when v_allowed then 'allowed' else 'forbidden' end),
                        case when v_allowed then v like 'rows:%' else v = 'err:42501:forbidden' end, v);
      v := q0t.try(p.code, c.bad_sql);
      perform q0t.check(format('N %s %s invalid input -> %s', c.fn, p.code, case when v_allowed then c.bad_err else 'forbidden (not invalid_input)' end),
                        case when v_allowed then v = 'err:P0001:' || c.bad_err else v = 'err:42501:forbidden' end, v);
    end loop;
    -- Literal arguments only: anon has no table access, so a subquery argument would fail before the call.
    v := q0t.try('ANON', case c.fn when 'refs' then 'select * from public.get_opportunity_refs(''{}''::uuid[])'
                                    when 'fallback' then format('select * from public.get_quotation_customer_fallback(%L)', gen_random_uuid())
                                    else c.ok_sql end);
    perform q0t.check('P ' || c.fn || ' anon has no EXECUTE', v like 'err:42501:permission denied for function%', v);
  end loop;

  -- V: input validation (authorized caller).
  -- Inputs are built here as postgres and passed as literals, so the narrowed M-Q0b policy cannot empty them.
  v_all_ids := (select quote_literal(array_agg(id order by id)::text) || '::uuid[]' from public.sales_opportunities);
  v := q0t.try('FT', 'select * from public.get_opportunity_refs(' || v_all_ids || ')');
  perform q0t.check('V refs 108 distinct ids -> 108 rows', v = 'rows:108', v);
  v_ids := '(' || v_all_ids || ' || array(select gen_random_uuid() from generate_series(1, 92)))';
  v := q0t.try('FT', 'select * from public.get_opportunity_refs(' || v_ids || ')');
  perform q0t.check('V refs exactly 200 distinct ids -> accepted, unknown ids ignored', v = 'rows:108', v);
  v := q0t.try('FT', 'select * from public.get_opportunity_refs(' || replace(v_ids, '1, 92', '1, 93') || ')');
  perform q0t.check('V refs 201 distinct ids -> invalid_input:ids', v = 'err:P0001:invalid_input:ids', v);
  v := q0t.try('FT', 'select * from public.get_opportunity_refs(' || v_ids || ' || (' || v_all_ids || ')[1:50] || array[null::uuid])');
  perform q0t.check('V refs 251 entries / 200 distinct + NULL -> deduplicated, accepted', v = 'rows:108', v);
  v := q0t.try('FT', 'select * from public.get_opportunity_refs(''{}''::uuid[])');
  perform q0t.check('V refs empty array -> 0 rows', v = 'rows:0', v);

  v := q0t.try('FT', 'select * from public.list_quotable_opportunities(null, 51, 0)');
  perform q0t.check('V picker limit 51 -> invalid_input:limit', v = 'err:P0001:invalid_input:limit', v);
  v := q0t.try('FT', 'select * from public.list_quotable_opportunities(null, null, null)');
  perform q0t.check('V picker null limit/offset -> defaults (20 rows)', v = 'rows:20', v);
  v := q0t.try('FT', 'select * from public.list_quotable_opportunities(null, 50, -1)');
  perform q0t.check('V picker offset -1 -> invalid_input:offset', v = 'err:P0001:invalid_input:offset', v);
  v := q0t.try('FT', 'select * from public.list_quotable_opportunities(null, 50, 10001)');
  perform q0t.check('V picker offset 10001 -> invalid_input:offset', v = 'err:P0001:invalid_input:offset', v);
  v := q0t.try('FT', 'select * from public.list_quotable_opportunities(repeat(''x'', 201), 10, 0)');
  perform q0t.check('V picker search 201 chars -> invalid_input:search', v = 'err:P0001:invalid_input:search', v);
  v := q0t.val('FT', 'select count(*) from public.list_quotable_opportunities(null, 50, 0) where stage in (''won'', ''lost'', ''cancelled'', ''archived'')');
  perform q0t.check('V picker lists open opportunities only', v = 'val:0', v);
  -- N538: test/demo opportunities are never quotable. The fixture has open is_test rows, so without the filter they would be listed.
  perform q0t.check('V picker fixture has open is_test opportunities (RED condition present)',
    (select count(*) from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and is_test) > 0,
    (select count(*)::text from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and is_test));
  v := q0t.val('SA', 'select count(*) from (select p.id from public.list_quotable_opportunities(null, 50, 0) p union all select p.id from public.list_quotable_opportunities(null, 50, 50) p) x join public.sales_opportunities o on o.id = x.id where o.is_test');
  perform q0t.check('V picker never lists is_test opportunities (N538)', v = 'val:0', v);
  v := q0t.val('SA', 'select count(*) from (select p.id from public.list_quotable_opportunities(null, 50, 0) p union all select p.id from public.list_quotable_opportunities(null, 50, 50) p) x');
  perform q0t.check('V picker lists every open real opportunity',
    v = 'val:' || (select count(*) from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and not is_test), v);
  v := q0t.val('FT', 'select count(*) from public.list_quotable_opportunities(''%'', 50, 0)');
  perform q0t.check('V picker ''%'' is literal (matches only names containing %)',
    v = 'val:' || (select count(*) from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and not is_test and company_name like '%\%%'), v);
  v := q0t.val('FT', 'select count(*) from public.list_quotable_opportunities(''_'', 50, 0)');
  perform q0t.check('V picker ''_'' is literal',
    v = 'val:' || (select count(*) from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and not is_test
                     and (company_name like '%\_%' or opportunity_no like '%\_%' or title like '%\_%')), v);
  v := q0t.val('FT', 'select count(*) from public.list_quotable_opportunities(''(,)'', 50, 0)');
  perform q0t.check('V picker '',()'' only -> treated as no search (no filter-syntax error)', v = 'val:' || least(50, (select count(*) from public.sales_opportunities where stage not in ('won', 'lost', 'cancelled', 'archived') and not is_test)), v);
  v := q0t.val('FT', 'select count(*) from public.list_quotable_opportunities(''OPP-Q0A-0001'', 50, 0)');
  perform q0t.check('V picker search by opportunity number', v ~ '^val:[01]$', v);

  v := q0t.try('RO', 'select public.get_sales_report_metrics(''2026-01-01'', ''2026-01-01'')');
  perform q0t.check('V report start = end -> invalid_input:range', v = 'err:P0001:invalid_input:range', v);
  -- MYT month boundaries: 2006-12-01 MYT = 2006-11-30 16:00 UTC; 2027-01-01 MYT = 2026-12-31 16:00 UTC.
  v := q0t.val('RO', 'select jsonb_array_length(public.get_sales_report_metrics(''2006-12-31 16:00+00'', ''2026-12-31 16:00+00'') -> ''monthly_trend'')');
  perform q0t.check('V report 240 MYT months -> accepted, 240 month keys', v = 'val:240', v);
  v := q0t.val('RO', 'select jsonb_array_length(public.get_sales_report_metrics(''2006-11-30 16:00+00'', ''2026-12-31 16:00+00'') -> ''monthly_trend'')');
  perform q0t.check('V report 241 MYT months (page cap, lib/sales/reports.ts:154) -> accepted, 241 keys', v = 'val:241', v);
  v := q0t.try('RO', 'select public.get_sales_report_metrics(''2006-11-30 15:59:59+00'', ''2026-12-31 16:00+00'')');
  perform q0t.check('V report 242 MYT months (page would truncate) -> invalid_input:range', v = 'err:P0001:invalid_input:range', v);

  -- F: fallback returns opportunity contact only where the quotation snapshot field is NULL.
  set local session_replication_role = replica;
  select q.id, q.opportunity_id into v_q, v_o from public.sales_quotations q order by q.id limit 1;
  update public.sales_quotations set customer_contact_name = null, customer_email = '', customer_phone = '+60-9-000000' where id = v_q;
  set local session_replication_role = origin;
  v := q0t.val('FB', format('select coalesce(contact_name, ''<n>'') || ''|'' || coalesce(email, ''<n>'') || ''|'' || coalesce(phone, ''<n>'') from public.get_quotation_customer_fallback(%L)', v_q));
  perform q0t.check('F null snapshot name -> opportunity contact; '''' e-mail and set phone -> no fallback',
    v = 'val:' || (select contact_person from public.sales_opportunities where id = v_o) || '|<n>|<n>', v);
  v := q0t.try('FB', format('select * from public.get_quotation_customer_fallback(%L)', gen_random_uuid()));
  perform q0t.check('F unknown quotation -> 0 rows', v = 'rows:0', v);
  v := q0t.try('IV', format('select * from public.get_quotation_customer_fallback(%L)', v_q));
  perform q0t.check('F invoices-only staff cannot use the fallback', v = 'err:42501:forbidden', v);

  -- Q1 business rule: picker is granted only by an explicit sales_quotations:edit assignment.
  v := q0t.try('SA', format('select public.set_staff_module_access(%L, %L::jsonb)', (select uid from q0t.persona where code = 'FB'),
       '[{"module_key":"hrdf_claims","access_level":"view"},{"module_key":"invoices","access_level":"edit"},{"module_key":"sales_quotations","access_level":"edit"},{"module_key":"sales_reports","access_level":"view"}]'));
  perform q0t.check('R-1 Super Admin can grant sales_quotations:edit (call succeeds)', v like 'rows:%', v);
  -- q0t.try undoes its own effect, so the grant is applied here for real (inside the rolled-back suite transaction).
  perform q0t.claims('SA');
  set local role authenticated;
  perform public.set_staff_module_access(v_fb,
       '[{"module_key":"hrdf_claims","access_level":"view"},{"module_key":"invoices","access_level":"edit"},{"module_key":"sales_quotations","access_level":"edit"},{"module_key":"sales_reports","access_level":"view"}]'::jsonb);
  reset role;
  perform q0t.unclaim();
  v := q0t.try('FB', 'select * from public.list_quotable_opportunities(null, 10, 0)');
  perform q0t.check('R-2 after explicit grant, that Finance user can use the picker', v = 'rows:10', v);
  v := q0t.try('VO', 'select * from public.list_quotable_opportunities(null, 10, 0)');
  perform q0t.check('R-3 the grant is per user: other view-only staff still forbidden', v = 'err:42501:forbidden', v);
  perform q0t.claims('SA');
  set local role authenticated;
  perform public.set_staff_module_access(v_fb,
       '[{"module_key":"hrdf_claims","access_level":"view"},{"module_key":"invoices","access_level":"edit"},{"module_key":"sales_quotations","access_level":"view"},{"module_key":"sales_reports","access_level":"view"}]'::jsonb);
  reset role;
  perform q0t.unclaim();
  v := q0t.try('FB', 'select * from public.list_quotable_opportunities(null, 10, 0)');
  perform q0t.check('R-4 after reverting to view, picker forbidden again', v = 'err:42501:forbidden', v);
  v := q0t.try('FT', format('select public.set_staff_module_access(%L, %L::jsonb)', (select uid from q0t.persona where code = 'FB'), '[{"module_key":"sales_quotations","access_level":"edit"}]'));
  perform q0t.check('R-5 a Finance editor cannot grant permissions', v = 'err:42501:forbidden', v);
  v := q0t.try('FT', format('insert into public.staff_module_access (user_id, module_key, access_level) values (%L, ''sales_quotations'', ''edit'')', (select uid from q0t.persona where code = 'FT')));
  perform q0t.check('R-6 direct insert into staff_module_access by Finance is denied (no table privilege; RLS super_all behind it)', v like 'err:42501:%', v);
  v := q0t.try('UA', format('select public.set_staff_module_access(%L, %L::jsonb)', (select uid from q0t.persona where code = 'FB'), '[{"module_key":"sales_quotations","access_level":"edit"}]'));
  perform q0t.check('R-7 OBSERVATION (pre-existing, unchanged): an admin holding users:admin can also assign module access', v like 'rows:%', v);
  perform q0t.check('Z suite reached its end', true);
end;
$suite$;
