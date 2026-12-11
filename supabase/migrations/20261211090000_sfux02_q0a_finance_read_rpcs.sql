-- SF-UX02 Q0 M-Q0a (Q0 L-1 v1.2 e589c51e §3.2; Q1 L-1 v1.1 83fbfdc1 §4.1(3) picker; C530-1, R532-1/2, N534-1/2 apply to
-- the later Q1 intake, not here). Additive only: four SECURITY DEFINER read RPCs that give Finance the non-contact
-- opportunity data its pages need, so the later M-Q0b can narrow sales_opportunities_select and
-- sales_lead_metadata_select without breaking Invoices, Quotations or Sales Reports. This migration changes no policy,
-- no table grant and no existing function. Every RPC guards first (42501 'forbidden'), then validates
-- (P0001 'invalid_input:<field>'), the same convention as create_quotation_with_items, so an authorization failure is
-- never reported as bad input. Rollback: docs/security/crm-rbac/20261211090000_sfux02_q0a_finance_read_rpcs.rollback.sql

do $pre$
begin
  if to_regprocedure('app.has_min_role(public.user_role)') is null
     or to_regprocedure('app.has_any_module_access(text[],text)') is null
     or to_regprocedure('app.can_module(text,text)') is null then
    raise exception 'q0a_precondition_failed: permission helpers missing';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and (table_name, column_name) in (
        ('sales_opportunities', 'company_id'), ('sales_opportunities', 'contact_person'), ('sales_opportunities', 'programme'),
        ('sales_opportunities', 'is_test'), ('sales_quotations', 'customer_contact_name'), ('sales_quotations', 'customer_email'),
        ('sales_quotations', 'customer_phone'), ('sales_quotations', 'accepted_at'), ('sales_lead_metadata', 'follow_up_at'),
        ('sales_tasks', 'quotation_id'), ('course_schedules', 'source_opportunity_id'), ('schedule_participants', 'registration_status'))) <> 12 then
    raise exception 'q0a_precondition_failed: expected columns missing';
  end if;
  -- One signature per name, so PostgREST never has to choose between overloads.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and ((p.proname = 'get_opportunity_refs' and pg_get_function_identity_arguments(p.oid) <> 'p_ids uuid[]')
                 or (p.proname = 'get_quotation_customer_fallback' and pg_get_function_identity_arguments(p.oid) <> 'p_quotation_id uuid')
                 or (p.proname = 'get_sales_report_metrics' and pg_get_function_identity_arguments(p.oid) <> 'p_start timestamp with time zone, p_end timestamp with time zone')
                 or (p.proname = 'list_quotable_opportunities' and pg_get_function_identity_arguments(p.oid) <> 'p_search text, p_limit integer, p_offset integer'))) then
    raise exception 'q0a_precondition_failed: unexpected overload present';
  end if;
end;
$pre$;

-- Invoices (list :29, detail :124), quotation list (:52), quotation detail (:53) and the quotation PDF (:52) need only
-- the reference fields. company_id is kept because the quotation pages use it for the company fallback.
create or replace function public.get_opportunity_refs(p_ids uuid[])
returns table (id uuid, opportunity_no text, company_name text, company_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ids uuid[];
begin
  if not (app.has_min_role('editor'::public.user_role)
          and app.has_any_module_access(array['invoices', 'sales_quotations'], 'view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_ids is null then
    raise exception 'invalid_input:ids' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(p_ids) as x where x is not null;
  -- The cap counts distinct ids: a page sends one id per displayed row, at most 200 rows per page.
  if cardinality(v_ids) > 200 then
    raise exception 'invalid_input:ids' using errcode = 'P0001';
  end if;
  return query
    select o.id, o.opportunity_no, o.company_name, o.company_id
    from public.sales_opportunities o
    where o.id = any (v_ids)
    order by o.id;
end;
$$;

-- One quotation per call. An opportunity contact field is returned only where that quotation's own snapshot field is
-- NULL, which is exactly when the detail page and PDF fall through to it today (they use ??, so an empty string in the
-- snapshot is shown as is and never falls back). A quotation with a full snapshot gets one row of NULLs; an unknown id
-- gets no row. There is no way to name a different opportunity.
create or replace function public.get_quotation_customer_fallback(p_quotation_id uuid)
returns table (contact_name text, email text, phone text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (app.has_min_role('editor'::public.user_role)
          and app.has_any_module_access(array['sales_quotations'], 'view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_quotation_id is null then
    raise exception 'invalid_input:quotation' using errcode = 'P0001';
  end if;
  return query
    select case when q.customer_contact_name is null then o.contact_person end,
           case when q.customer_email is null then o.contact_email end,
           case when q.customer_phone is null then o.contact_phone end
    from public.sales_quotations q
    left join public.sales_opportunities o on o.id = q.opportunity_id
    where q.id = p_quotation_id;
end;
$$;

-- Q1 picker: open opportunities to quote against, without contact columns. Same gate as create_quotation_with_items
-- and the createQuotation action (sales_quotations edit), so it is granted only by an explicit sales_quotations:edit
-- assignment, never by the Finance preset (view). Search text is matched literally: \ % _ are escaped and , ( ) are
-- removed, the same characters the app-side ILIKE sanitiser treats as structural.
create or replace function public.list_quotable_opportunities(p_search text, p_limit integer, p_offset integer)
returns table (id uuid, opportunity_no text, company_name text, title text, programme text, stage text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_search text;
  v_limit integer := coalesce(p_limit, 20);
  v_offset integer := coalesce(p_offset, 0);
begin
  if not app.can_module('sales_quotations', 'edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_search is not null and length(p_search) > 200 then
    raise exception 'invalid_input:search' using errcode = 'P0001';
  end if;
  if v_limit < 1 or v_limit > 50 then
    raise exception 'invalid_input:limit' using errcode = 'P0001';
  end if;
  if v_offset < 0 or v_offset > 10000 then
    raise exception 'invalid_input:offset' using errcode = 'P0001';
  end if;
  v_search := nullif(btrim(translate(coalesce(p_search, ''), ',()', '')), '');
  if v_search is not null then
    v_search := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return query
    select o.id, o.opportunity_no, o.company_name, o.title, o.programme, o.stage
    from public.sales_opportunities o
    where o.stage not in ('won', 'lost', 'cancelled', 'archived')
      -- Test/demo chains are never quotable from the Finance picker: a real quotation on a test opportunity would be
      -- excluded from Booked/Billed reporting (N538).
      and o.is_test = false
      and (v_search is null
           or o.opportunity_no ilike v_search escape '\'
           or o.company_name ilike v_search escape '\'
           or o.title ilike v_search escape '\')
    order by o.created_at desc, o.id
    limit v_limit offset v_offset;
end;
$$;

-- Sales Reports page and CSV export, one source so they cannot diverge. Mirrors app/admin/(protected)/sales/reports/
-- page.tsx at 46486032 and lib/sales/reports.ts + lib/sales/active-state.ts qualifiedNowLeadIds: same filters
-- (is_test = false), same event timestamps, Malaysia months as a fixed +08:00 offset, the same qualified-now estimate,
-- archive-exclusion rules and owner summary. Returns counts, sums, month keys, programme text and staff display names
-- only: no lead, opportunity, contact or e-mail value. Ratios and labels stay in the app.
create or replace function public.get_sales_report_metrics(p_start timestamptz, p_end timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_first date;
  v_last date;
  v_result jsonb;
begin
  if not (app.has_min_role('editor'::public.user_role)
          and app.has_any_module_access(array['sales_reports'], 'view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_start >= p_end then
    raise exception 'invalid_input:range' using errcode = 'P0001';
  end if;
  v_first := date_trunc('month', (p_start at time zone 'UTC') + interval '8 hours')::date;
  v_last := date_trunc('month', ((p_end - interval '1 millisecond') at time zone 'UTC') + interval '8 hours')::date;
  -- monthKeysInRange (lib/sales/reports.ts:154) stops after 241 keys; up to 241 months is identical to the page,
  -- longer ranges are refused instead of being cut short silently.
  if (extract(year from age(v_last, v_first)) * 12 + extract(month from age(v_last, v_first)) + 1) > 241 then
    raise exception 'invalid_input:range' using errcode = 'P0001';
  end if;

  with
  l as (
    select m.id, m.created_at, m.status, m.lead_source, m.assigned_to, m.follow_up_at
    from public.sales_lead_metadata m
    where m.is_test = false and m.created_at >= p_start and m.created_at < p_end
  ),
  o as (
    select s.id, s.created_at, s.stage, s.lead_metadata_id, s.assigned_to
    from public.sales_opportunities s
    where s.is_test = false and s.created_at >= p_start and s.created_at < p_end
  ),
  qc as (
    select q.status from public.sales_quotations q
    where q.is_test = false and q.created_at >= p_start and q.created_at < p_end
  ),
  qs as (
    select q.opportunity_id, q.status, q.sent_at from public.sales_quotations q
    where q.is_test = false and q.sent_at is not null and q.sent_at >= p_start and q.sent_at < p_end
  ),
  qa as (
    select q.opportunity_id, coalesce(q.total, 0) as total, q.accepted_at from public.sales_quotations q
    where q.is_test = false and q.status = 'accepted' and q.accepted_at is not null
      and q.accepted_at >= p_start and q.accepted_at < p_end
  ),
  w as (
    select s.id, s.won_at, s.lead_metadata_id, s.assigned_to, s.programme from public.sales_opportunities s
    where s.is_test = false and s.stage = 'won' and s.won_at is not null and s.won_at >= p_start and s.won_at < p_end
  ),
  lo as (
    select s.id, s.lost_at, s.lost_reason from public.sales_opportunities s
    where s.is_test = false and s.stage = 'lost' and s.lost_at is not null and s.lost_at >= p_start and s.lost_at < p_end
  ),
  td as (
    select t.assigned_to, t.lead_metadata_id, t.opportunity_id, t.quotation_id from public.sales_tasks t
    where t.deleted_at is null and t.due_at is not null and t.due_at >= p_start and t.due_at < p_end
      and t.status not in ('completed', 'cancelled')
  ),
  staff as (
    select p.id, p.full_name from public.profiles p where p.is_active = true
  ),
  -- qualifiedNowLeadIds
  lwo as (
    select s.id, s.stage, s.lead_metadata_id from public.sales_opportunities s
    where s.is_test = false and s.lead_metadata_id in (select l.id from l)
  ),
  qual as (
    select l.id from l
    where l.status is distinct from 'archived'
      and (exists (select 1 from lwo where lwo.lead_metadata_id = l.id and lwo.stage is distinct from 'archived')
           or (not exists (select 1 from lwo where lwo.lead_metadata_id = l.id)
               and l.status in ('qualified', 'proposal_sent', 'negotiation', 'won', 'lost')))
  ),
  -- resolveReportArchiveState inputs
  tq as (
    select q.id, q.opportunity_id from public.sales_quotations q
    where q.is_test = false
      and q.id in (select td.quotation_id from td where td.quotation_id is not null and td.opportunity_id is null)
  ),
  wopp as (
    select o.id from o
    union select td.opportunity_id from td where td.opportunity_id is not null
    union select tq.opportunity_id from tq where tq.opportunity_id is not null
  ),
  oor_o as (
    select s.id, s.stage, s.lead_metadata_id from public.sales_opportunities s
    where s.is_test = false and s.id in (select wopp.id from wopp where not exists (select 1 from o where o.id = wopp.id))
  ),
  wlead as (
    select l.id from l
    union select td.lead_metadata_id from td where td.lead_metadata_id is not null
    union select oor_o.lead_metadata_id from oor_o where oor_o.lead_metadata_id is not null
  ),
  oor_l as (
    select m.id, m.status from public.sales_lead_metadata m
    where m.is_test = false and m.id in (select wlead.id from wlead where not exists (select 1 from l where l.id = wlead.id))
  ),
  arch_lead as (
    select l.id from l where l.status = 'archived'
    union select oor_l.id from oor_l where oor_l.status = 'archived'
  ),
  opp_all as (
    select distinct on (x.id) x.id, x.stage, x.lead_metadata_id
    from (select o.id, o.stage, o.lead_metadata_id from o
          union all select lwo.id, lwo.stage, lwo.lead_metadata_id from lwo
          union all select oor_o.id, oor_o.stage, oor_o.lead_metadata_id from oor_o) x
    where nullif(x.stage, '') is not null
    order by x.id
  ),
  excl_opp as (
    select opp_all.id from opp_all where opp_all.stage = 'archived'
    union
    select opp_all.id from opp_all
    where opp_all.stage <> 'archived' and opp_all.lead_metadata_id in (select arch_lead.id from arch_lead)
  ),
  awl as (select l.* from l where not exists (select 1 from arch_lead a where a.id = l.id)),
  awo as (select o.* from o where not exists (select 1 from excl_opp e where e.id = o.id)),
  awt as (
    select td.* from td
    where not (td.lead_metadata_id is not null and exists (select 1 from arch_lead a where a.id = td.lead_metadata_id))
      and not (td.opportunity_id is not null and exists (select 1 from excl_opp e where e.id = td.opportunity_id))
      and not exists (select 1 from tq join excl_opp e on e.id = tq.opportunity_id where tq.id = td.quotation_id)
  ),
  -- buildAcceptedQuotationOwnerSummary (owner lookup is not is_test-filtered on the page either)
  ao as (
    select s.id, s.assigned_to,
           coalesce(regexp_replace(p.full_name,
             E'^[ \\t\\n\\r\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[ \\t\\n\\r\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$',
             '', 'g'), '') as owner_name
    from public.sales_opportunities s
    left join public.profiles p on p.id = s.assigned_to
    where s.id in (select qa.opportunity_id from qa)
  ),
  aq as (
    select case when ao.assigned_to is not null and ao.owner_name <> '' then 'owner:' || ao.assigned_to::text
                when ao.id is not null and ao.assigned_to is null then 'unassigned'
                else 'owner-unavailable' end as key,
           case when ao.assigned_to is not null and ao.owner_name <> '' then ao.assigned_to end as owner_id,
           case when ao.assigned_to is not null and ao.owner_name <> '' then ao.owner_name
                when ao.id is not null and ao.assigned_to is null then 'Unassigned'
                else 'Owner unavailable' end as name,
           qa.total
    from qa left join ao on ao.id = qa.opportunity_id
  ),
  aq_sum as (
    select aq.key, aq.owner_id, aq.name, sum(aq.total) as value from aq group by aq.key, aq.owner_id, aq.name
  ),
  staff_rows as (
    select s.id::text as owner_key, s.full_name as name,
           (select count(*) from awl where awl.assigned_to = s.id) as leads,
           (select count(*) from awo where awo.assigned_to = s.id) as opportunities,
           (select count(*) from awl where awl.assigned_to = s.id and awl.follow_up_at is not null
              and (awl.status is null or awl.status not in ('won', 'lost', 'archived'))) as follow_ups,
           (select count(*) from awt where awt.assigned_to = s.id) as tasks_due,
           (select count(*) from w where w.assigned_to = s.id) as won,
           coalesce((select aq_sum.value from aq_sum where aq_sum.owner_id = s.id), 0) as accepted_value,
           0 as grp
    from staff s
  ),
  extra_rows as (
    select aq_sum.key as owner_key, aq_sum.name, 0::bigint as leads, 0::bigint as opportunities, 0::bigint as follow_ups,
           0::bigint as tasks_due, 0::bigint as won, aq_sum.value as accepted_value, 1 as grp
    from aq_sum
    where aq_sum.owner_id is null or not exists (select 1 from staff s where s.id = aq_sum.owner_id)
  ),
  owner_rows as (
    select * from staff_rows union all select * from extra_rows
  ),
  -- Top programmes (won opportunities only)
  prog as (
    select coalesce(nullif(regexp_replace(w.programme,
             E'^[ \\t\\n\\r\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+|[ \\t\\n\\r\\f\\v\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+$',
             '', 'g'), ''), '(No programme recorded)') as programme,
           coalesce((select sum(qa.total) from qa where qa.opportunity_id = w.id), 0) as value,
           (select count(*) from public.course_schedules cs
              join public.schedule_participants sp on sp.schedule_id = cs.id
            where cs.source_opportunity_id = w.id and sp.deleted_at is null and sp.registration_status <> 'cancelled') as participants
    from w
  ),
  months as (
    select to_char(m, 'YYYY-MM') as month from generate_series(v_first, v_last, interval '1 month') as m
  )
  select jsonb_build_object(
    'funnel', jsonb_build_object(
      'lead_count', (select count(*) from l),
      'qualified_count', (select count(*) from qual),
      'opportunity_count', (select count(*) from o),
      -- new Set(map(opportunity_id)).size: a NULL opportunity_id is one more distinct value on the page
      'quotation_sent_opp_count', (select count(distinct qs.opportunity_id) + case when exists (select 1 from qs where qs.opportunity_id is null) then 1 else 0 end from qs),
      'won_count', (select count(*) from w),
      'lost_count', (select count(*) from lo)),
    'lead_sources', (
      select jsonb_agg(jsonb_build_object(
               'source', src.source,
               'total', (select count(*) from l where l.lead_source = src.source),
               'qualified', (select count(*) from l join qual on qual.id = l.id where l.lead_source = src.source),
               'opportunities', (select count(*) from o where o.lead_metadata_id in (select l.id from l where l.lead_source = src.source)),
               'won', (select count(*) from w where w.lead_metadata_id in (select l.id from l where l.lead_source = src.source)))
             order by src.ord)
      from (values (1, 'enquiry'), (2, 'proposal_request'), (3, 'marketing_contact'), (4, 'internal')) as src(ord, source)),
    'stage_counts', coalesce((select jsonb_object_agg(x.stage, x.n) from (select o.stage, count(*) as n from o where o.stage is not null group by o.stage) x), '{}'::jsonb),
    'quotations', jsonb_build_object(
      'sent_count', (select count(*) from qs),
      'accepted_among_sent', (select count(*) from qs where qs.status = 'accepted'),
      'rejected_among_sent', (select count(*) from qs where qs.status = 'rejected'),
      'accepted_count', (select count(*) from qa),
      'accepted_value', (select coalesce(sum(qa.total), 0) from qa),
      'created_status_counts', coalesce((select jsonb_object_agg(x.status, x.n) from (select qc.status, count(*) as n from qc where qc.status is not null group by qc.status) x), '{}'::jsonb)),
    'lost_reason_counts', coalesce((select jsonb_object_agg(x.lost_reason, x.n) from (select lo.lost_reason, count(*) as n from lo where lo.lost_reason is not null group by lo.lost_reason) x), '{}'::jsonb),
    'top_programmes', coalesce((
      select jsonb_agg(jsonb_build_object('programme', x.programme, 'count', x.n, 'value', x.value, 'participants', x.participants)
                       order by x.value desc, x.programme)
      from (select prog.programme, count(*) as n, sum(prog.value) as value, sum(prog.participants) as participants
            from prog group by prog.programme) x), '[]'::jsonb),
    'monthly_trend', (
      select jsonb_agg(jsonb_build_object(
               'month', months.month,
               'leads', (select count(*) from l where to_char((l.created_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'qualified', (select count(*) from l join qual on qual.id = l.id where to_char((l.created_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'opportunities', (select count(*) from o where to_char((o.created_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'quotations_sent', (select count(distinct qs.opportunity_id) from qs where to_char((qs.sent_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'won', (select count(*) from w where to_char((w.won_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'lost', (select count(*) from lo where to_char((lo.lost_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month),
               'accepted_value', (select coalesce(sum(qa.total), 0) from qa where to_char((qa.accepted_at at time zone 'UTC') + interval '8 hours', 'YYYY-MM') = months.month))
             order by months.month)
      from months),
    'owner_rows', coalesce((
      select jsonb_agg(jsonb_build_object('owner_key', r.owner_key, 'name', r.name, 'leads', r.leads, 'opportunities', r.opportunities,
                                          'follow_ups', r.follow_ups, 'tasks_due', r.tasks_due, 'won', r.won, 'accepted_value', r.accepted_value)
                       order by r.grp, r.name nulls last, r.owner_key)
      from owner_rows r
      where r.leads > 0 or r.opportunities > 0 or r.follow_ups > 0 or r.tasks_due > 0 or r.won > 0 or r.accepted_value > 0), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

alter function public.get_opportunity_refs(uuid[]) owner to postgres;
alter function public.get_quotation_customer_fallback(uuid) owner to postgres;
alter function public.list_quotable_opportunities(text, integer, integer) owner to postgres;
alter function public.get_sales_report_metrics(timestamptz, timestamptz) owner to postgres;

revoke all on function public.get_opportunity_refs(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.get_quotation_customer_fallback(uuid) from public, anon, authenticated, service_role;
revoke all on function public.list_quotable_opportunities(text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.get_sales_report_metrics(timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.get_opportunity_refs(uuid[]) to authenticated;
grant execute on function public.get_quotation_customer_fallback(uuid) to authenticated;
grant execute on function public.list_quotable_opportunities(text, integer, integer) to authenticated;
grant execute on function public.get_sales_report_metrics(timestamptz, timestamptz) to authenticated;

do $post$
declare
  v_name text;
begin
  foreach v_name in array array['public.get_opportunity_refs(uuid[])', 'public.get_quotation_customer_fallback(uuid)',
                                 'public.list_quotable_opportunities(text,integer,integer)',
                                 'public.get_sales_report_metrics(timestamptz,timestamptz)'] loop
    if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
            from pg_proc p where p.oid = to_regprocedure(v_name)) then
      raise exception 'q0a_postcondition_failed: % definer/owner/search_path', v_name;
    end if;
    if has_function_privilege('anon', v_name, 'EXECUTE') or not has_function_privilege('authenticated', v_name, 'EXECUTE') then
      raise exception 'q0a_postcondition_failed: % execute grants', v_name;
    end if;
  end loop;
end;
$post$;
