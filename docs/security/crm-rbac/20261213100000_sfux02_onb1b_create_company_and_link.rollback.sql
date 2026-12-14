-- Rollback for 20261213100000_sfux02_onb1b_create_company_and_link.sql (SF-UX02 ONB-1). LOCAL FILE ONLY; runs only under its own Owner GO.
-- Drops public.create_company_and_link_opportunity(uuid,jsonb) only. No table, column, policy or data is touched: rows linked while the function existed keep their
-- company_id, and companies created through it remain (soft-delete or relink is a separate, GO-gated data decision).
-- Guarded: refuses unless the function is exactly the reviewed post-state (4b52326b05b1f8dc9db01a252563a021); absent = no-op (re-run safe).
set local lock_timeout = '5s';

do $onb1b_rb$
declare v_md5 text := md5(pg_get_functiondef(to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)')));
begin
  if v_md5 is null then
    raise notice 'onb1b_rollback: public.create_company_and_link_opportunity(uuid,jsonb) absent - nothing to do';
    return;
  end if;
  if v_md5 <> '4b52326b05b1f8dc9db01a252563a021' then
    raise exception 'onb1b_rollback_refused: public.create_company_and_link_opportunity(uuid,jsonb) is not the reviewed post-state' using errcode = 'P0001';
  end if;
  execute 'drop function public.create_company_and_link_opportunity(uuid,jsonb)';
  if to_regprocedure('public.create_company_and_link_opportunity(uuid,jsonb)') is not null then
    raise exception 'onb1b_rollback_postcondition_failed: function still present' using errcode = 'P0001';
  end if;
end
$onb1b_rb$;