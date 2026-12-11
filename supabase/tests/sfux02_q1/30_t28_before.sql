-- SF-UX02 Q1 T-28 part 1 (QC-1, N639-1). Runs after 10_seed.sql and M-Q1a..c, BEFORE M-Q1d, in the caller's
-- transaction. Creates two Finance intake chains in the report window (one ordinary; one whose lead is then archived,
-- so its opportunity is in the archive-exclusion set) plus one ordinary Sales lead, assigns the ordinary intake lead and
-- the Sales lead to SS, and stores the report as it is without M-Q1d. 31_t28_after.sql stores it again after M-Q1d v2
-- and lists every output key that changed.
\set ON_ERROR_STOP on
create function q1t.flat(p jsonb) returns table (path text, val text) language sql immutable as $$
  with recursive t(path, v) as (
    select ''::text, p
    union all
    select t.path || '/' || coalesce(o.key, a.idx::text), coalesce(o.value, a.value)
    from t
    left join lateral jsonb_each(case when jsonb_typeof(t.v) = 'object' then t.v end) as o on true
    left join lateral jsonb_array_elements(case when jsonb_typeof(t.v) = 'array' then t.v end) with ordinality as a(value, idx) on true
    where jsonb_typeof(t.v) in ('object', 'array') and (o.key is not null or a.idx is not null))
  select t.path, t.v::text from t where jsonb_typeof(t.v) not in ('object', 'array');
$$;
create table q1t.t28 (k text primary key, report jsonb);
create function q1t.report() returns jsonb language plpgsql as $$
declare v text;
begin
  v := q1t.val('SA', format('select public.get_sales_report_metrics(%L::timestamptz, %L::timestamptz)::text', now() - interval '400 days', now() + interval '1 day'));
  if v not like 'val:%' then raise exception 't28 report call failed: %', v; end if;
  return substr(v, 5)::jsonb;
end $$;

do $t28a$
declare v text; r jsonb; v_n int;
begin
  v := q1t.keep('FT', format('select public.create_finance_quotation_intake(%L::jsonb, %L, %L::jsonb, %L::jsonb, gen_random_uuid(), null)::text',
         '{"company_name":"T28 Alpha Sdn Bhd","contact_name":"Q1 T28 A","email":"t28a@q1.invalid"}', 'T28 A', '{"valid_until":"2099-12-31"}', q1t.items()));
  if v not like 'val:%' then raise exception 't28 chain A failed: %', v; end if;
  v := q1t.keep('FT', format('select public.create_finance_quotation_intake(%L::jsonb, %L, %L::jsonb, %L::jsonb, gen_random_uuid(), null)::text',
         '{"company_name":"T28 Beta Sdn Bhd","contact_name":"Q1 T28 B","phone":"+60-1-282828"}', 'T28 B', '{"valid_until":"2099-12-31"}', q1t.items()));
  if v not like 'val:%' then raise exception 't28 chain B failed: %', v; end if;
  r := substr(v, 5)::jsonb;
  update public.sales_lead_metadata set status = 'archived', updated_at = now()
  where id = (select o.lead_metadata_id from public.sales_opportunities o where o.id = (r ->> 'opportunity_id')::uuid);
  v := q1t.keep('SS', $q$select public.create_internal_sales_lead('Q1 T28 Sales', 't28s@q1.invalid', null, 'T28 Sales Co', null, null, null, null, null)::text$q$);
  if v not like 'val:%' then raise exception 't28 sales lead failed: %', v; end if;
  -- Leads are created unassigned. Assign the non-archived intake lead and the Sales lead to SS, so owner_rows has an
  -- SS row that keeps its Sales lead after M-Q1d (the row stays, only its leads count can move).
  update public.sales_lead_metadata m set assigned_to = 'eeeeeeee-1000-4000-8000-000000000004'::uuid, updated_at = now()
  from public.sales_internal_lead_sources s
  where s.id = m.source_id and m.lead_source = 'internal' and s.contact_name in ('Q1 T28 A', 'Q1 T28 Sales');
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 't28 owner assignment touched % rows', v_n; end if;
  insert into q1t.t28 values ('before', q1t.report());
end $t28a$;