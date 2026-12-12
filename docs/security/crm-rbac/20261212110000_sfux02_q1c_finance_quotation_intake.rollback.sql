-- Rollback of SF-UX02 Q1 M-Q1c (20261212110000_sfux02_q1c_finance_quotation_intake.sql). Drops the three functions it
-- added. Rows already created through intake (leads, opportunities, quotations, the intake_channel marker) are business
-- data and stay. Must run before the M-Q1b rollback. Re-running is a no-op.

set local lock_timeout = '5s';

drop function if exists public.create_finance_quotation_intake(jsonb, text, jsonb, jsonb, uuid, text);
drop function if exists public.is_quotable_opportunity(uuid);
drop function if exists app.normalize_company_name(text);

do $q1c_rbk_post$
begin
  if to_regprocedure('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)') is not null
     or to_regprocedure('public.is_quotable_opportunity(uuid)') is not null
     or to_regprocedure('app.normalize_company_name(text)') is not null then
    raise exception 'q1c_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$q1c_rbk_post$;