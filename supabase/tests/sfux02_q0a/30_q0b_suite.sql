-- SF-UX02 Q0 M-Q0b persona suite (Q0 L-1 v1.2 §4: Q0-T1, T2, T7, T8, T9, T11, T14; T3-T5/T12/T13 are re-run by
-- 20_q0a_suite.sql with M-Q0b applied; T6 by parity.mts; T10 by run.sh). Runs after 10_seed.sql and M-Q0a in the same
-- rolled-back transaction, with q0.stage = 'pre' (RED: M-Q0b not applied) or 'post' (GREEN: M-Q0b applied).
-- Prints CHECK PASS|FAIL lines.
\set ON_ERROR_STOP on

-- C526-1 persona: an admin whose only custom module is companies (edit), as on companies/new.
insert into q0t.persona values ('CA', 'dddddddd-0000-4000-8000-000000000010', 'admin', true, '{"companies":"edit"}', 'Admin, companies only (C526-1)');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
values ('dddddddd-0000-4000-8000-000000000010', 'ca@q0a.invalid', 'authenticated', 'authenticated', '{"full_name":"Q0A CA"}');
alter table public.profiles disable trigger user;
update public.profiles set role = 'admin', is_active = true, access_control_enabled = true, full_name = 'Q0A CA'
where id = 'dddddddd-0000-4000-8000-000000000010';
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level) values ('dddddddd-0000-4000-8000-000000000010', 'companies', 'edit');

do $q0b$
declare
  v_stage text := current_setting('q0.stage');
  v text; v_all_opp text; v_all_lead text; c record;
  -- Opportunity 33 exists (33 % 4 <> 0) and has no quotation (33 % 3 = 0): its contact name is reachable only through
  -- the opportunity row (Q0-T11).
  v_term text := 'Q0A Contact 33';
  v_opp uuid := 'cccccccc-0000-4000-8000-000000000033';
begin
  v_all_opp := 'rows:' || (select count(*) from public.sales_opportunities);
  v_all_lead := 'rows:' || (select count(*) from public.sales_lead_metadata);
  perform q0t.check(v_stage || ' fixture has opportunity 33 without quotation',
    exists (select 1 from public.sales_opportunities where id = v_opp and contact_person = v_term)
    and not exists (select 1 from public.sales_quotations where opportunity_id = v_opp));

  -- Q0-T1 / T14 (DB part): direct reads of opportunity rows (the contact columns are what is at stake).
  for c in select * from (values
      ('FB', 'Finance preset'), ('FT', 'Finance TARGET_B'), ('RO', 'Reports only'), ('IV', 'Invoices only'),
      ('CO', 'Companies view only'), ('CA', 'Admin, companies only'), ('TR', 'Trainer with Finance modules')) x(code, label) loop
    v := q0t.try(c.code, 'select contact_person, contact_email, contact_phone from public.sales_opportunities');
    if c.code = 'TR' then
      -- Trainer is below editor: never had row access, before or after.
      perform q0t.check(format('%s T1 %s (%s) opportunity rows: 0 at both stages', v_stage, c.code, c.label), v = 'rows:0', v);
    elsif v_stage = 'pre' then
      perform q0t.check(format('pre RED T1 %s (%s) reads every opportunity contact row', c.code, c.label), v = v_all_opp, v);
    else
      perform q0t.check(format('post GREEN T1 %s (%s) reads 0 opportunity rows', c.code, c.label), v = 'rows:0', v);
    end if;
  end loop;

  -- Q0-T2: lead metadata rows for Finance / Reports-only.
  for c in select * from (values ('FB', 'Finance preset'), ('FT', 'Finance TARGET_B'), ('RO', 'Reports only')) x(code, label) loop
    v := q0t.try(c.code, 'select id, status, assigned_to from public.sales_lead_metadata');
    if v_stage = 'pre' then
      perform q0t.check(format('pre RED T2 %s (%s) reads every lead row (via sales_reports)', c.code, c.label), v = v_all_lead, v);
    else
      perform q0t.check(format('post GREEN T2 %s (%s) reads 0 lead rows', c.code, c.label), v = 'rows:0', v);
    end if;
  end loop;
  -- Invoices-only and companies-only never had lead rows (not in sales_lead_metadata_select).
  for c in select * from (values ('IV'), ('CO'), ('CA')) x(code) loop
    v := q0t.try(c.code, 'select id from public.sales_lead_metadata');
    perform q0t.check(format('%s T2 %s lead rows: 0 at both stages', v_stage, c.code), v = 'rows:0', v);
  end loop;

  -- Q0-T7 / T8: Sales, admin with Sales modules, view-only with a Sales module and Super Admin are unchanged.
  for c in select * from (values ('SS', 'Sales Staff'), ('AD', 'Admin with opportunities'), ('VO', 'View-only with sales_leads'), ('SA', 'Super Admin')) x(code, label) loop
    v := q0t.try(c.code, 'select contact_person from public.sales_opportunities');
    perform q0t.check(format('%s T7 %s (%s) still reads every opportunity row', v_stage, c.code, c.label), v = v_all_opp, v);
    v := q0t.try(c.code, 'select id from public.sales_lead_metadata');
    perform q0t.check(format('%s T7 %s (%s) still reads every lead row', v_stage, c.code, c.label), v = v_all_lead, v);
  end loop;
  -- Marketing Contacts keeps lead metadata (M10 rule) and never had opportunity rows from that module.
  insert into q0t.persona values ('MC', 'dddddddd-0000-4000-8000-000000000011', 'editor', true, '{"marketing_contacts":"view"}', 'Marketing contacts view');
  insert into auth.users (id, email, aud, role) values ('dddddddd-0000-4000-8000-000000000011', 'mc@q0a.invalid', 'authenticated', 'authenticated');
  alter table public.profiles disable trigger user;
  update public.profiles set role = 'editor', is_active = true, access_control_enabled = true, full_name = 'Q0A MC' where id = 'dddddddd-0000-4000-8000-000000000011';
  alter table public.profiles enable trigger user;
  insert into public.staff_module_access (user_id, module_key, access_level) values ('dddddddd-0000-4000-8000-000000000011', 'marketing_contacts', 'view');
  v := q0t.try('MC', 'select id from public.sales_lead_metadata');
  perform q0t.check(v_stage || ' T7 MC (marketing_contacts view) still reads lead rows', v = v_all_lead, v);
  v := q0t.try('MC', 'select id from public.sales_opportunities');
  perform q0t.check(v_stage || ' T7 MC opportunity rows: 0 at both stages', v = 'rows:0', v);

  -- Writers are untouched: the Sales Staff update path still sees its rows (UPDATE policy unchanged). The UPDATE
  -- policy refuses won/cancelled stages, so the row is an open one chosen here as postgres.
  v := q0t.try('SS', format('update public.sales_opportunities set title = title where id = %L',
         (select id from public.sales_opportunities where stage not in ('won', 'cancelled') order by id limit 1)));
  perform q0t.check(v_stage || ' T7 SS update policy unchanged (1 row)', v = 'rows:1', v);

  -- Q0-T11: contact-name oracle. Old list search (46486032 quotations/page.tsx:42-45) looked the term up in
  -- sales_opportunities.company_name/contact_person; the new one (lib/sales/search.ts) searches only the quotation's
  -- own quotation_no / customer_company_name / customer_contact_name.
  v := q0t.try('FB', format('select id from public.sales_opportunities where company_name ilike %L or contact_person ilike %L', '%' || v_term || '%', '%' || v_term || '%'));
  perform q0t.check(format('%s T11 old search path as Finance: %s', v_stage, case when v_stage = 'pre' then 'oracle hit (RED)' else '0 rows (closed by M-Q0b)' end),
    case when v_stage = 'pre' then v = 'rows:1' else v = 'rows:0' end, v);
  v := q0t.try('FB', format('select id from public.sales_quotations where quotation_no ilike %1$L or customer_company_name ilike %1$L or customer_contact_name ilike %1$L', '%' || v_term || '%'));
  perform q0t.check(v_stage || ' T11 new quotation search as Finance: contact name only on an opportunity without a QT -> 0 hits', v = 'rows:0', v);
  v := q0t.val('FB', 'select count(*) from public.sales_quotations where quotation_no ilike ''%Snap Contact 5%'' or customer_company_name ilike ''%Snap Contact 5%'' or customer_contact_name ilike ''%Snap Contact 5%''');
  perform q0t.check(v_stage || ' T11 new quotation search still finds a snapshot contact name',
    v = 'val:' || (select count(*) from public.sales_quotations where customer_contact_name ilike '%Snap Contact 5%'), v);

  -- Q0-T9 (DB part): the sanitised term for "A_B% (Test), x" (sanitizeSearchTerm -> "A B   Test   x") is a plain
  -- ILIKE value; the node check in run.sh covers the PostgREST filter string itself.
  v := q0t.try('FB', 'select id from public.sales_quotations where quotation_no ilike ''%A B   Test   x%'' or customer_company_name ilike ''%A B   Test   x%'' or customer_contact_name ilike ''%A B   Test   x%''');
  perform q0t.check(v_stage || ' T9 sanitised punctuation search runs without error', v like 'rows:%', v);

  -- Q0-T14 (page part): companies/new?opportunityId=... runs exactly this read for the companies-only admin.
  v := q0t.try('CA', format('select opportunity_no, company_name, contact_person, contact_email, contact_phone from public.sales_opportunities where id = %L', v_opp));
  perform q0t.check(format('%s T14 companies-only admin prefill read: %s', v_stage, case when v_stage = 'pre' then '1 row with contact (RED)' else '0 rows -> no prefill' end),
    case when v_stage = 'pre' then v = 'rows:1' else v = 'rows:0' end, v);

  -- The M-Q0a RPCs keep serving Finance under the narrowed policy (definer reads are not RLS-bound).
  v := q0t.try('FB', format('select * from public.get_opportunity_refs(array[%L]::uuid[])', v_opp));
  perform q0t.check(v_stage || ' T3 Finance refs still resolve opportunity 33', v = 'rows:1', v);
  v := q0t.val('RO', 'select (public.get_sales_report_metrics(''2026-01-01'', ''2027-01-01'') -> ''funnel'' ->> ''lead_count'')');
  perform q0t.check(v_stage || ' T6 report RPC for Reports-only unchanged by M-Q0b',
    v = 'val:' || (select count(*) from public.sales_lead_metadata where is_test = false and created_at >= '2026-01-01' and created_at < '2027-01-01'), v);

  perform q0t.check(v_stage || ' Z q0b suite reached its end', true);
end;
$q0b$;
