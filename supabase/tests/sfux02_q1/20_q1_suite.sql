-- SF-UX02 Q1 suite (design v1.1 §5 T-1..T-16, C530-1 T-17/T-18, R532-1 T-19..T-21, readiness v1.1 §5/§11 T-22..T-30).
-- Runs inside the caller's transaction after 10_seed.sql. GUC q1.stage: 'pre' = Q1 migrations absent (RED: every Q1
-- check fails, every "unchanged" check passes), 'post' = M-Q1a..d applied (GREEN). Output 'CHECK PASS|FAIL <label>'.
-- Details carry counts, error codes and opportunity numbers only. T-12 and the real-path T-25 (two sessions) are in conc.sh;
-- T-28 (report key diff) is in 30_t28.sql; T-29 (rollback cycle) is in run.sh.
\set ON_ERROR_STOP on

create function q1t.intake(p_customer jsonb, p_title text default 'Q1 intake', p_header jsonb default '{"valid_until":"2099-12-31"}',
                           p_items jsonb default q1t.items()::jsonb, p_request uuid default gen_random_uuid(), p_override text default null)
returns text language sql as $$
  select format('select public.create_finance_quotation_intake(%L::jsonb, %L, %L::jsonb, %L::jsonb, %L::uuid, %L)::text',
                p_customer, p_title, p_header, p_items, p_request, p_override);
$$;
create function q1t.cust(p_name text, p_email text default 'buyer@q1.invalid') returns jsonb language sql as $$
  select jsonb_build_object('company_name', p_name, 'contact_name', 'Q1 Buyer', 'email', p_email, 'phone', '+60-1-111111');
$$;

do $suite$
declare
  v text; v2 text; c0 text; c1 text; r jsonb; r2 jsonb; v_opp uuid; v_qt uuid; v_lead uuid; v_req uuid := gen_random_uuid();
  v_stage text := current_setting('q1.stage');
  k text; e record; v_core text; v_int text; v_ok boolean; v_n int; v_bad text := '';
begin
  -- ===== T-1: Finance (sales_quotations edit only) creates customer -> lead -> opportunity -> quotation.
  v := q1t.keep('FT', q1t.intake(jsonb_build_object('company_name', 'Kappa Mekanikal Sdn Bhd', 'contact_name', '  Q1 Buyer One  ',
                  'email', ' Buyer.One@Q1.invalid ', 'phone', '+60-1-200001', 'billing_address', 'Q1 Bill 1'),
                  'Kappa WAH', '{"valid_until":"2099-12-31","notes":"Q1 note"}', q1t.items()::jsonb, v_req));
  if v like 'val:%' then
    r := substr(v, 5)::jsonb; v_opp := (r ->> 'opportunity_id')::uuid; v_qt := (r ->> 'quotation_id')::uuid;
    select o.lead_metadata_id into v_lead from public.sales_opportunities o where o.id = v_opp;
    insert into q1t.ids values ('t1_opp', v_opp), ('t1_qt', v_qt), ('t1_lead', v_lead), ('t1_req', v_req);
  end if;
  perform q1t.check('T-1 Finance intake returns quotation_id + opportunity_id', v like 'val:{%' and r ? 'quotation_id' and r ? 'opportunity_id' and v_lead is not null, left(v, 40));
  perform q1t.check('T-1 lead marked finance_intake, internal, no attribution (T-17)',
    (select to_jsonb(s) ->> 'intake_channel' = 'finance_intake' and m.lead_source = 'internal' and s.contact_name = 'Q1 Buyer One' and s.email = 'buyer.one@q1.invalid'
            and s.created_by = (select uid from q1t.persona where code = 'FT') and not exists (select 1 from public.sales_lead_attributions a where a.lead_metadata_id = m.id)
     from public.sales_lead_metadata m join public.sales_internal_lead_sources s on s.id = m.source_id where m.id = v_lead));
  perform q1t.check('T-1 opportunity: stage quotation, title, programme from course, contact = entered, estimated value = QT total',
    (select o.stage = 'quotation' and o.title = 'Kappa WAH' and o.programme = 'Working at Height' and o.contact_person = 'Q1 Buyer One'
            and o.company_name = 'Kappa Mekanikal Sdn Bhd' and o.company_id is null and o.is_test = false
            and o.estimated_value = (select q.total from public.sales_quotations q where q.id = v_qt)
            and o.created_by = (select uid from q1t.persona where code = 'FT')
     from public.sales_opportunities o where o.id = v_opp));
  perform q1t.check('T-1 quotation: draft, customer snapshot = entered, items + total',
    (select q.status = 'draft' and q.customer_company_name = 'Kappa Mekanikal Sdn Bhd' and q.customer_contact_name = 'Q1 Buyer One'
            and q.customer_email = 'buyer.one@q1.invalid' and q.customer_phone = '+60-1-200001' and q.billing_address = 'Q1 Bill 1'
            and q.notes = 'Q1 note' and q.total = 300 and (select count(*) from public.sales_quotation_items i where i.quotation_id = q.id) = 1
     from public.sales_quotations q where q.id = v_qt));
  perform q1t.check('T-1 lead status qualified; activities lead_created, opportunity_created, quotation_created',
    (select m.status = 'qualified' from public.sales_lead_metadata m where m.id = v_lead)
    and (select array_agg(a.type order by a.type) from public.sales_activity a where a.lead_metadata_id = v_lead)
        = array['lead_created', 'opportunity_created', 'quotation_created']);
  perform q1t.check('T-1 audit event finance_quotation_intake (override false, no contact data)',
    (select count(*) = 1 and bool_and(l.metadata ->> 'override' = 'false') and bool_and(l.metadata::text not like '%q1.invalid%')
     from public.audit_logs l where l.metadata ->> 'event' = 'finance_quotation_intake' and l.entity_id = v_opp::text));

  -- ===== T-7: same request id again -> same quotation, no second lead. Different payload -> idempotency_key_reused.
  c0 := q1t.counts();
  v := q1t.keep('FT', q1t.intake(jsonb_build_object('company_name', 'Kappa Mekanikal Sdn Bhd', 'contact_name', '  Q1 Buyer One  ',
                  'email', ' Buyer.One@Q1.invalid ', 'phone', '+60-1-200001', 'billing_address', 'Q1 Bill 1'),
                  'Kappa WAH', '{"valid_until":"2099-12-31","notes":"Q1 note"}', q1t.items()::jsonb, v_req));
  perform q1t.check('T-7 replay returns the same quotation, no new rows', v_qt is not null and v like '%' || v_qt::text || '%' and q1t.counts() = c0, left(v, 40));
  v := q1t.try('FT', q1t.intake(q1t.cust('Kappa Mekanikal Sdn Bhd'), 'Other title', p_request => v_req));
  perform q1t.check('T-7 same key, different payload -> idempotency_key_reused', v like 'err:P0001:idempotency_key_reused%', v);

  -- ===== T-2 / T-22: no edit grant, view only, below editor, inactive, anonymous -> forbidden before anything.
  c0 := q1t.counts();
  foreach k in array array['FB', 'VO', 'NM', 'TR', 'IN', 'SL'] loop
    v := q1t.try(k, q1t.intake(q1t.cust('Lambda ' || k || ' Sdn Bhd')));
    if k = 'SL' then
      -- SL holds sales_quotations edit (Sales lead user): allowed by permission (D-Q1-2 is a UI choice).
      perform q1t.check('T-2 SL (sales_leads + sales_quotations edit) is allowed by the RPC', v like 'rows:1', v);
    else
      perform q1t.check('T-2/T-22 ' || k || ' -> forbidden 42501, not invalid_input', v like 'err:42501:forbidden%', v);
    end if;
  end loop;
  v := q1t.try('TR', q1t.intake('{"stage":"won"}'::jsonb));
  perform q1t.check('T-22 trainer with bad input still gets forbidden (gate first)', v like 'err:42501:forbidden%', v);
  v := q1t.try('ANON', q1t.intake(q1t.cust('Anon Co')));
  perform q1t.check('T-2 anon -> no EXECUTE (42501)', v like 'err:42501:%', v);
  perform q1t.check('T-2/T-22 refused calls left no rows', q1t.counts() = c0);

  -- ===== T-3 / T-14 / C530-1: fixed-value contract.
  foreach k in array array['stage', 'owner', 'assigned_to', 'lead_source', 'is_test', 'intake_channel', 'estimated_value',
                           'expected_close_date', 'source_channel', 'campaign_id', 'attribution_notes', 'lead_metadata_id',
                           'opportunity_id', 'created_by'] loop
    v := q1t.try('FT', q1t.intake(q1t.cust('Mu ' || k || ' Sdn Bhd') || jsonb_build_object(k, 'x')));
    perform q1t.check('T-3 extra customer key ' || k || ' -> invalid_input:customer', v like 'err:P0001:invalid_input:customer%', v);
  end loop;
  v := q1t.try('FT', q1t.intake(q1t.cust('Mu Number Sdn Bhd') || '{"phone": 60123}'::jsonb));
  perform q1t.check('T-3 non-string customer value -> invalid_input:customer', v like 'err:P0001:invalid_input:customer%', v);
  foreach k in array array['lead_metadata_id', 'opportunity_id', 'customer_contact_name', 'customer_email', 'billing_address', 'assigned_to'] loop
    v := q1t.try('FT', q1t.intake(q1t.cust('Nu ' || k || ' Sdn Bhd'), p_header => jsonb_build_object('valid_until', '2099-12-31', k, 'x')));
    perform q1t.check('T-14 header key ' || k || ' -> invalid_input:header', v like 'err:P0001:invalid_input:header%', v);
  end loop;
  v := q1t.try('FT', q1t.intake(q1t.cust('Both Sdn Bhd') || jsonb_build_object('company_id', q1t.id('co_eps'))));
  perform q1t.check('R532-1 company_id and company_name together -> invalid_input:customer', v like 'err:P0001:invalid_input:customer%', v);

  -- ===== T-4: company_id unknown or soft-deleted.
  v := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', gen_random_uuid(), 'contact_name', 'Q1 Buyer', 'email', 'b@q1.invalid')));
  v2 := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', q1t.id('co_gone'), 'contact_name', 'Q1 Buyer', 'email', 'b@q1.invalid')));
  perform q1t.check('T-4 unknown / soft-deleted company_id -> invalid_input:company',
    v like 'err:P0001:invalid_input:company%' and v2 like 'err:P0001:invalid_input:company%', v || ' | ' || v2);
  v := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', 'not-a-uuid', 'contact_name', 'Q1 Buyer', 'email', 'b@q1.invalid')));
  perform q1t.check('T-4 malformed company_id -> invalid_input:customer', v like 'err:P0001:invalid_input:customer%', v);

  -- ===== T-5: duplicate open opportunity by normalised name or by company id; T-31 resolved/archived/test do not block.
  foreach k in array array['ABC Sdn. Bhd.', 'abc sdn bhd', '  A.B.C   SDN  BHD ', 'ABC'] loop
    v := q1t.try('FT', q1t.intake(q1t.cust(k)));
    perform q1t.check('T-5 "' || k || '" -> open_opportunity_exists', v like 'err:P0001:open_opportunity_exists%', v);
  end loop;
  begin
    r := q1t.cust('abc sdn bhd'); r2 := q1t.items()::jsonb;
    perform q1t.claims('FT'); set local role authenticated;
    perform public.create_finance_quotation_intake(r, 'x', '{"valid_until":"2099-12-31"}', r2, gen_random_uuid(), null);
    reset role; perform q1t.unclaim(); v := 'no error';
  exception when others then
    get stacked diagnostics v = pg_exception_detail, v2 = message_text; reset role; perform q1t.unclaim();
  end;
  perform q1t.check('T-5 DETAIL carries only the opportunity number', v = 'OPP-Q1-0001' and v2 = 'open_opportunity_exists', coalesce(v, '<null>') || ' / ' || coalesce(v2, '<null>'));
  v := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', q1t.id('co_delta'), 'contact_name', 'Q1 Buyer', 'email', 'b@q1.invalid')));
  perform q1t.check('T-5 company_id with an open opportunity -> open_opportunity_exists', v like 'err:P0001:open_opportunity_exists%', v);
  foreach k in array array['Zeta Archive Bhd', 'Testco Sdn Bhd', 'Wonco Berhad', 'Lostco PLT'] loop
    v := q1t.try('FT', q1t.intake(q1t.cust(k)));
    perform q1t.check('T-31 only archived/test/won/lost "' || k || '" -> allowed', v like 'rows:1', v);
  end loop;
  v := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', q1t.id('co_zeta'), 'contact_name', 'Q1 Buyer', 'email', 'b@q1.invalid')));
  perform q1t.check('T-31 company_id whose only opportunity is archived -> allowed', v like 'rows:1', v);

  -- ===== T-6: override reason 9 / 10 / 501 characters.
  v := q1t.try('FT', q1t.intake(q1t.cust('ABC Sdn Bhd'), p_override => '123456789'));
  perform q1t.check('T-6 override 9 chars -> invalid_input:override_reason', v like 'err:P0001:invalid_input:override_reason%', v);
  v := q1t.try('FT', q1t.intake(q1t.cust('ABC Sdn Bhd'), p_override => repeat('x', 501)));
  perform q1t.check('T-6 override 501 chars -> invalid_input:override_reason', v like 'err:P0001:invalid_input:override_reason%', v);
  v := q1t.keep('FT', q1t.intake(q1t.cust('ABC Sdn Bhd'), p_override => ' 1234567890 '));
  if v like 'val:%' then r := substr(v, 5)::jsonb; insert into q1t.ids values ('t6_opp', (r ->> 'opportunity_id')::uuid); end if;
  perform q1t.check('T-6 override 10 chars -> created', v like 'val:%', left(v, 40));
  perform q1t.check('T-6 override recorded: activity note_added (kind, matched no) and audit override=true',
    (select count(*) = 1 from public.sales_activity a where a.opportunity_id = q1t.id('t6_opp') and a.type = 'note_added'
       and a.metadata ->> 'kind' = 'finance_intake_duplicate_override' and a.metadata ->> 'matched_opportunity_no' = 'OPP-Q1-0001'
       and a.note like '%1234567890')
    and (select count(*) = 1 from public.audit_logs l where l.entity_id = q1t.id('t6_opp')::text and l.metadata ->> 'override' = 'true'));

  -- ===== T-8: quotation step fails -> no lead/opportunity left behind.
  c0 := q1t.counts();
  v := q1t.try('FT', q1t.intake(q1t.cust('Omicron Sdn Bhd'), p_items => '[{"description":"","quantity":-1,"unit_price":1}]'));
  perform q1t.check('T-8 invalid items -> error from the quotation step, no rows', v like 'err:P0001:invalid_input:%' and q1t.counts() = c0, v);
  v := q1t.try('FT', q1t.intake(q1t.cust('Omicron Sdn Bhd'), p_header => '{"valid_until":"31-12-2099"}'));
  perform q1t.check('T-8 invalid header value -> invalid_input:valid_until, no rows', v like 'err:P0001:invalid_input:valid_until%' and q1t.counts() = c0, v);

  -- ===== T-9 / T-13: Finance cannot reach the lead/convert functions directly; the core has no client EXECUTE.
  v := q1t.try('FT', $q$select public.create_internal_sales_lead('X', 'x@q1.invalid', null, 'X Co', null, null, null, null, null)$q$);
  perform q1t.check('T-9 FT create_internal_sales_lead -> forbidden', v like 'err:42501:forbidden%', v);
  v := q1t.try('FT', format('select public.convert_lead_to_opportunity(%L, %L, null, null)', q1t.id('t1_lead'), 'x'));
  perform q1t.check('T-9 FT convert_lead_to_opportunity -> forbidden', v like 'err:42501:forbidden%', v);
  foreach k in array array['public.convert_lead_to_opportunity_core(uuid,text,date,numeric)', 'public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)',
                           'public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'] loop
    v := q1t.try('FT', format('select %s(null, null, null, null)', split_part(k, '(', 1)));
    perform q1t.check('T-9 FT ' || split_part(k, '(', 1) || ' -> no EXECUTE', v like 'err:42501:permission denied%', v);
  end loop;
  perform q1t.check('T-13 core ACL: no EXECUTE for public/anon/authenticated/service_role',
    case when to_regprocedure('public.convert_lead_to_opportunity_core(uuid,text,date,numeric)') is null then false else
    not has_function_privilege('anon', 'public.convert_lead_to_opportunity_core(uuid,text,date,numeric)', 'execute')
    and not has_function_privilege('authenticated', 'public.convert_lead_to_opportunity_core(uuid,text,date,numeric)', 'execute')
    and not has_function_privilege('service_role', 'public.convert_lead_to_opportunity_core(uuid,text,date,numeric)', 'execute') end);
  perform q1t.check('QC-5 normalize_company_name: immutable, invoker, no anon/authenticated EXECUTE',
    case when to_regprocedure('app.normalize_company_name(text)') is null then false else
    (select p.provolatile = 'i' and not p.prosecdef from pg_proc p where p.oid = to_regprocedure('app.normalize_company_name(text)'))
    and not has_function_privilege('anon', 'app.normalize_company_name(text)', 'execute')
    and not has_function_privilege('authenticated', 'app.normalize_company_name(text)', 'execute') end);

  -- ===== T-10: Sales path unchanged (wrapper + _unguarded + M-05 gate). Passes in pre and post.
  v := q1t.keep('SS', $q$select public.create_internal_sales_lead('Q1 Sales Contact', 'sales.contact@q1.invalid', null, 'Sigma Sales Sdn Bhd', 'Scaffold', 'n', null, null, null)::text$q$);
  if v like 'val:%' then insert into q1t.ids values ('sales_lead', substr(v, 5)::uuid); end if;
  v := q1t.keep('SS', format('select public.convert_lead_to_opportunity(%L, %L, %L, 5000)::text', q1t.id('sales_lead'), ' Sigma Opp ', '2099-01-31'));
  if v like 'val:%' then insert into q1t.ids values ('sales_opp', substr(v, 5)::uuid); end if;
  perform q1t.check('T-10 Sales wrapper convert works; row values as before',
    (select o.stage = 'qualified' and o.title = 'Sigma Opp' and o.programme = 'Scaffold' and o.contact_person = 'Q1 Sales Contact'
            and o.contact_email = 'sales.contact@q1.invalid' and o.company_name = 'Sigma Sales Sdn Bhd' and o.expected_close_date = '2099-01-31'
            and o.estimated_value = 5000 and o.created_by = (select uid from q1t.persona where code = 'SS')
     from public.sales_opportunities o where o.id = q1t.id('sales_opp'))
    and (select m.status = 'qualified' from public.sales_lead_metadata m where m.id = q1t.id('sales_lead'))
    and (select string_agg(a.type || ':' || coalesce(a.note, ''), ',' order by a.type) from public.sales_activity a where a.lead_metadata_id = q1t.id('sales_lead'))
        = 'lead_created:Lead created manually in Sales CRM,opportunity_created:Converted to opportunity', v);
  v := q1t.try('SS', format('select public.convert_lead_to_opportunity(%L, %L, null, null)', q1t.id('sales_lead'), 'again'));
  perform q1t.check('T-10 second conversion -> opportunity_already_exists', v like 'err:P0001:opportunity_already_exists%', v);
  v := q1t.keep('SL', $q$select public.create_internal_sales_lead('Q1 SL Contact', 'sl@q1.invalid', null, 'SL Co', null, null, null, null, null)::text$q$);
  if v like 'val:%' then insert into q1t.ids values ('sl_lead', substr(v, 5)::uuid); end if;
  v := q1t.try('SL', format('select public.convert_lead_to_opportunity(%L, %L, null, null)', q1t.id('sl_lead'), 'x'));
  perform q1t.check('T-10 M-05 gate: sales_leads edit without sales_opportunities edit -> forbidden', v like 'err:42501:forbidden%', v);
  v := q1t.try('SS', format('select public.convert_lead_to_opportunity(%L, %L, null, null)', gen_random_uuid(), 'x'));
  perform q1t.check('T-10 unknown lead -> lead_not_found', v like 'err:P0001:lead_not_found%', v);
  perform q1t.check('T-16 Sales lead gets intake_channel sales_manual (post) / column absent (pre)',
    case when v_stage = 'post'
         then (select to_jsonb(s) ->> 'intake_channel' = 'sales_manual' from public.sales_lead_metadata m join public.sales_internal_lead_sources s on s.id = m.source_id where m.id = q1t.id('sales_lead'))
         else not exists (select 1 from information_schema.columns where table_name = 'sales_internal_lead_sources' and column_name = 'intake_channel') end);
  perform q1t.check('T-16 lead core + wrapper signatures and bodies unchanged (cd779aa7 local pin)',
    md5(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure)) = 'cd779aa7e31bbf78352d0454aa84e4b1'
    and to_regprocedure('public.create_internal_sales_lead(text,text,text,text,text,text,text,uuid,text)') is not null);

  -- ===== T-11 / T-27: Finance still cannot read or update opportunities/leads directly (Q0b + M-C0 unchanged).
  v := q1t.try('FT', format('update public.sales_opportunities set stage = %L where id = %L', 'negotiation', q1t.id('opp_open')));
  v2 := q1t.try('FT', format('update public.sales_lead_metadata set status = %L where id = %L', 'archived', q1t.id('sales_lead')));
  perform q1t.check('T-11 FT UPDATE opportunity / lead via RLS -> 0 rows', v = 'rows:0' and v2 = 'rows:0', v || ' | ' || v2);
  v := q1t.val('FT', 'select count(*)::text from public.sales_opportunities');
  v2 := q1t.val('FT', 'select count(*)::text from public.sales_lead_metadata');
  perform q1t.check('T-27 FT SELECT opportunities / lead metadata -> 0 rows', v = 'val:0' and v2 = 'val:0', v || ' | ' || v2);

  -- ===== T-26: Q0 picker and refs still work for Finance and expose no contact columns.
  v := q1t.val('FT', 'select count(*)::text from public.list_quotable_opportunities(null, 50, 0)');
  v2 := q1t.val('FT', format('select count(*)::text from public.get_opportunity_refs(array[%L]::uuid[])', q1t.id('opp_open')));
  perform q1t.check('T-26 FT list_quotable_opportunities / get_opportunity_refs allowed', v not like 'err:%' and v2 = 'val:1', v || ' | ' || v2);
  perform q1t.check('T-26 picker/refs columns carry no contact field',
    (select bool_and(n not in ('contact_person', 'contact_email', 'contact_phone')) from unnest(
       (select p.proargnames from pg_proc p where p.oid = to_regprocedure('public.list_quotable_opportunities(text,integer,integer)'))
       || (select p.proargnames from pg_proc p where p.oid = to_regprocedure('public.get_opportunity_refs(uuid[])'))) as n));

  -- ===== T-15 / T-18.
  perform q1t.check('T-15 callers of convert_lead_to_opportunity_core = {_unguarded, intake}',
    (select array_agg(p.proname::text order by p.proname::text) from pg_proc p
     where p.prosrc like '%convert_lead_to_opportunity_core(%' and p.proname <> 'convert_lead_to_opportunity_core')
    = array['convert_lead_to_opportunity_unguarded', 'create_finance_quotation_intake']);
  perform q1t.check('T-18 lead core 9-argument signature present and called with NULL attribution',
    to_regprocedure('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)') is not null
    and (select p.prosrc like '%create_internal_sales_lead_unguarded(v_contact, v_email_in, v_phone_in, v_company_name, v_course, null,%NULL::text, NULL::uuid, NULL::text)%'
         from pg_proc p where p.oid = to_regprocedure('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)')));

  -- ===== T-19 / T-20 / T-23: contact rules before any write.
  c0 := q1t.counts();
  foreach k in array array['{"company_name":"Pi Sdn Bhd","contact_name":"Q1 Buyer"}',
                           '{"company_name":"Pi Sdn Bhd","contact_name":"Q1 Buyer","email":"  ","phone":" "}',
                           '{"company_name":"Pi Sdn Bhd","contact_name":"Q1 Buyer","email":"not-an-email"}',
                           '{"company_id":"eeeeeeee-2000-4000-8000-000000000003"}',
                           '{"company_name":"Pi Sdn Bhd","contact_name":"   ","email":"pi@q1.invalid"}',
                           '{"company_name":"Pi Sdn Bhd","contact_name":"\t\n ","email":"pi@q1.invalid"}',
                           '{"company_name":"Pi Sdn Bhd","email":"pi@q1.invalid"}',
                           '{"company_name":"!!!","contact_name":"Q1 Buyer","email":"pi@q1.invalid"}'] loop
    v := q1t.try('FT', q1t.intake(k::jsonb));
    perform q1t.check('T-19/T-20/T-23 ' || k || ' -> invalid_input:customer', v like 'err:P0001:invalid_input:customer%', v);
  end loop;
  v := q1t.try('FT', q1t.intake(q1t.cust('Pi Sdn Bhd'), p_title => '   '));
  perform q1t.check('title blank -> invalid_input:title', v like 'err:P0001:invalid_input:title%', v);
  perform q1t.check('T-19/T-20 refused calls left no rows', q1t.counts() = c0);

  -- ===== T-24 (N534-1): 12 e-mails, intake pre-check outcome = lead core outcome.
  v_n := 0;
  for e in select * from (values (1, 'a@b.co'), (2, 'A.B@Example.COM'), (3, '  pad@q1.invalid  '), (4, 'a@b'), (5, 'ab.co'),
                                 (6, 'a@@b.co'), (7, 'a b@c.co'), (8, 'a@b c.co'), (9, '@b.co'), (10, 'a@.co'),
                                 (11, U&'\00FCser@ex\00E4mple.my'), (12, U&'a\00A0b@c.co')) as t(n, email) loop
    begin
      perform q1t.claims('SS');
      perform public.create_internal_sales_lead_unguarded('Q1 Parity', e.email, null, 'Parity Co', null, null, null, null, null);
      v_core := 'ok';
      raise exception 'q1_undo';
    exception when others then
      v_core := case when sqlerrm = 'q1_undo' then 'ok' when sqlerrm = 'invalid_email' then 'invalid' else 'other:' || sqlerrm end;
    end;
    perform q1t.unclaim();
    v := q1t.try('FT', q1t.intake(jsonb_build_object('company_name', 'Parity ' || e.n || ' Sdn Bhd', 'contact_name', 'Q1 Parity', 'email', e.email)));
    v_int := case when v like 'rows:1' then 'ok' when v like 'err:P0001:invalid_input:customer%' then 'invalid' else v end;
    if v_core = v_int then v_n := v_n + 1; else v_bad := v_bad || e.n || ':' || v_core || '/' || v_int || ' '; end if;
  end loop;
  perform q1t.check('T-24 e-mail parity intake vs lead core 12/12', v_n = 12, v_n || '/12 ' || v_bad);

  -- ===== T-21 (local injection): a P0001 input error from the lead core after the pre-check is mapped; others are not.
  foreach k in array array['invalid_email', 'contact_method_required', 'something_else'] loop
    begin
      execute replace(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure),
                      (select prosrc from pg_proc where oid = 'public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure),
                      format(E'\nbegin raise exception %L using errcode = %L; end;\n', k, 'P0001'));
      v := q1t.try('FT', q1t.intake(q1t.cust('Rho ' || k || ' Sdn Bhd')));
      raise exception 'q1_undo';
    exception when others then
      if sqlerrm <> 'q1_undo' then v := 'harness:' || sqlerrm; end if;
    end;
    if k = 'something_else' then
      perform q1t.check('T-21 injected unmapped P0001 passes through unchanged', v like 'err:P0001:something_else%', v);
    else
      perform q1t.check('T-21 injected ' || k || ' -> invalid_input:customer, core message not leaked',
        v like 'err:P0001:invalid_input:customer%' and v not like '%' || k || '%', v);
    end if;
  end loop;
  -- T-25 (mocked companion; the real two-session path is in conc.sh): a 42501 from the lead core is not translated.
  begin
    execute replace(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure),
                    (select prosrc from pg_proc where oid = 'public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure),
                    E'\nbegin raise exception ''forbidden'' using errcode = ''42501''; end;\n');
    v := q1t.try('FT', q1t.intake(q1t.cust('Tau Mock Sdn Bhd')));
    raise exception 'q1_undo';
  exception when others then
    if sqlerrm <> 'q1_undo' then v := 'harness:' || sqlerrm; end if;
  end;
  perform q1t.check('T-25 (mocked) 42501 from the lead core stays forbidden', v like 'err:42501:forbidden%', v);
  perform q1t.check('T-21/T-25 injections were undone (lead core md5 back to cd779aa7)',
    md5(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure)) = 'cd779aa7e31bbf78352d0454aa84e4b1');

  -- ===== company_id path: company linked, registration no and billing fall back to the company, contact = entered.
  v := q1t.keep('FT', q1t.intake(jsonb_build_object('company_id', q1t.id('co_eps'), 'contact_name', 'Q1 Eps Buyer', 'phone', '+60-1-300003')));
  if v like 'val:%' then r := substr(v, 5)::jsonb; insert into q1t.ids values ('eps_opp', (r ->> 'opportunity_id')::uuid), ('eps_qt', (r ->> 'quotation_id')::uuid); end if;
  perform q1t.check('company_id intake: opportunity linked, QT company/reg no from company, contact/phone as entered, billing falls back to address',
    (select o.company_id = q1t.id('co_eps') and o.company_name = 'Epsilon Works' from public.sales_opportunities o where o.id = q1t.id('eps_opp'))
    and (select q.customer_company_name = 'Epsilon Works' and q.customer_registration_no = 'Q1-REG-3' and q.customer_contact_name = 'Q1 Eps Buyer'
                and q.customer_email is null and q.customer_phone = '+60-1-300003' and q.billing_address = 'Q1 Office 3'
         from public.sales_quotations q where q.id = q1t.id('eps_qt')), v);
  v := q1t.try('FT', q1t.intake(jsonb_build_object('company_id', q1t.id('co_eps'), 'contact_name', 'Q1 Eps Buyer', 'phone', '+60-1-300003')));
  perform q1t.check('T-5 second intake for the same company (now open) -> open_opportunity_exists', v like 'err:P0001:open_opportunity_exists%', v);

  -- ===== T-30 (QC-2): eligibility helper = picker predicate.
  v := q1t.val('FT', format('select public.is_quotable_opportunity(%L)::text', q1t.id('opp_open')));
  v2 := q1t.val('FT', format('select public.is_quotable_opportunity(%L)::text || public.is_quotable_opportunity(%L)::text || public.is_quotable_opportunity(%L)::text || public.is_quotable_opportunity(%L)::text',
                             q1t.id('opp_archived'), q1t.id('opp_test'), q1t.id('opp_won'), q1t.id('opp_lost')));
  perform q1t.check('T-30 open -> true; archived/test/won/lost -> false', v = 'val:true' and v2 = 'val:falsefalsefalsefalse', v || ' | ' || v2);
  -- Parity over every opportunity in the fixture: helper(id) = (id is listed by the Q0a picker).
  v2 := q1t.val('FT', 'select coalesce(string_agg(id::text, '',''), '''') from public.list_quotable_opportunities(null, 50, 0)');
  v_n := 0; v_ok := v2 like 'val:%';
  for e in select o.id from public.sales_opportunities o loop
    v := q1t.val('FT', format('select public.is_quotable_opportunity(%L)::text', e.id));
    if (v = 'val:true') is distinct from (position(e.id::text in v2) > 0) then v_n := v_n + 1; end if;
  end loop;
  perform q1t.check('T-30 helper = picker membership on every fixture opportunity', v_ok and v_n = 0 and v2 <> 'val:', v_n || ' mismatches');
  foreach k in array array['FB', 'NM', 'TR'] loop
    v := q1t.try(k, format('select public.is_quotable_opportunity(%L)', q1t.id('opp_open')));
    perform q1t.check('T-30 helper gate: ' || k || ' -> forbidden', v like 'err:42501:forbidden%', v);
  end loop;
  v := q1t.try('FT', 'select public.is_quotable_opportunity(null)');
  perform q1t.check('T-30 helper null -> invalid_input:opportunity', v like 'err:P0001:invalid_input:opportunity%', v);
  perform q1t.check('T-30 archived opportunity still archived (helper changes nothing)',
    (select o.stage = 'archived' from public.sales_opportunities o where o.id = q1t.id('opp_archived')));

  -- ===== normalize_company_name table.
  v_n := 0; v_bad := '';
  if to_regprocedure('app.normalize_company_name(text)') is not null then
  for e in select * from (values ('ABC Sdn. Bhd.', 'abc'), ('abc sdn bhd', 'abc'), (' A.B.C  SDN BHD ', 'abc'), ('O''Neil Sdn.Bhd.', 'oneil'), ('XYZ Enterprise PLT', 'xyz'),
                                 ('Omega Berhad', 'omega'), ('Bhd', 'bhd'), ('!!!', null), (null, null), ('Kappa-Tech (M) Sdn Bhd', 'kappa tech m')) as t(i, o) loop
    execute 'select app.normalize_company_name($1)' into v using e.i;
    if v is not distinct from e.o then v_n := v_n + 1; else v_bad := v_bad || coalesce(e.i, '<null>') || '=>' || coalesce(v, '<null>') || ' '; end if;
  end loop;
  end if;
  perform q1t.check('normalize_company_name table 10/10', v_n = 10, v_n || '/10 ' || v_bad);
end;
$suite$;
