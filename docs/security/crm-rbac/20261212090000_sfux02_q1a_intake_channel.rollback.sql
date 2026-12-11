-- Rollback of SF-UX02 Q1 M-Q1a (20261212090000_sfux02_q1a_intake_channel.sql): intentionally keeps the column.
-- CLAUDE.md §11 rule 5: no DROP COLUMN without an explicit backup step and sign-off. The column is additive with a
-- default; once M-Q1c/M-Q1d are rolled back nothing reads or writes it, so keeping it is safe for the old app and the
-- old functions. This script only verifies that no newer Q1 object still depends on it.

do $q1a_rbk$
begin
  if to_regprocedure('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)') is not null then
    raise exception 'q1a_rollback_refused: roll back M-Q1c first' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p where p.oid = to_regprocedure('public.get_sales_report_metrics(timestamptz,timestamptz)')
             and p.prosrc like '%intake_channel%') then
    raise exception 'q1a_rollback_refused: roll back M-Q1d first' using errcode = 'P0001';
  end if;
  raise notice 'q1a rollback: column public.sales_internal_lead_sources.intake_channel kept by design; nothing changed';
end;
$q1a_rbk$;