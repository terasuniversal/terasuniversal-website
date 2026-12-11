-- SF-UX02 Q1 M-Q1a (Q1 L-1 v1.1 83fbfdc1 §2 L1-2; readiness v1.1 6e589aab §2.1). Additive, guarded: one column that
-- marks which internal leads came in through Finance quotation intake. Existing rows become 'sales_manual', which is
-- what every one of them is today. Nothing reads or writes the column yet; M-Q1c sets it and M-Q1d reports on it.
-- The column is the only Q1 schema change and stays in place on rollback (no DROP without backup and sign-off).

set local lock_timeout = '5s';

do $q1a$
begin
  if to_regclass('public.sales_internal_lead_sources') is null then
    raise exception 'q1a_precondition_failed: public.sales_internal_lead_sources missing - nothing changed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'sales_internal_lead_sources' and column_name = 'intake_channel') then
    alter table public.sales_internal_lead_sources
      add column intake_channel text not null default 'sales_manual';
  end if;
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.sales_internal_lead_sources'::regclass
                   and conname = 'sales_internal_lead_sources_intake_channel_check') then
    alter table public.sales_internal_lead_sources
      add constraint sales_internal_lead_sources_intake_channel_check
      check (intake_channel in ('sales_manual', 'finance_intake'));
  end if;
end;
$q1a$;

comment on column public.sales_internal_lead_sources.intake_channel is
  'sales_manual: created from the Sales lead form. finance_intake: created by create_finance_quotation_intake. Set by SQL only.';

do $q1a_post$
begin
  if (select format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull || '|' || pg_get_expr(d.adbin, d.adrelid)
      from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = 'public.sales_internal_lead_sources'::regclass and a.attname = 'intake_channel' and not a.attisdropped)
     is distinct from 'text|true|''sales_manual''::text' then
    raise exception 'q1a_postcondition_failed: intake_channel type/not null/default' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sales_internal_lead_sources where intake_channel not in ('sales_manual', 'finance_intake')) then
    raise exception 'q1a_postcondition_failed: unexpected intake_channel value' using errcode = 'P0001';
  end if;
end;
$q1a_post$;
