-- Rollback for 20261213090000_sfux02_onb1a_link_opportunity_company.sql (SF-UX02 ONB-1). LOCAL FILE ONLY; runs only under its own Owner GO.
-- Drops public.link_opportunity_company(uuid,uuid) only. No table, column, policy or data is touched: rows linked while the function existed keep their
-- company_id, and companies created through it remain (soft-delete or relink is a separate, GO-gated data decision).
-- Guarded: refuses unless the function is exactly the reviewed post-state (f028fd06e7b717877775137ceafb17dc); absent = no-op (re-run safe).
set local lock_timeout = '5s';

do $onb1a_rb$
declare v_md5 text := md5(pg_get_functiondef(to_regprocedure('public.link_opportunity_company(uuid,uuid)')));
begin
  if v_md5 is null then
    raise notice 'onb1a_rollback: public.link_opportunity_company(uuid,uuid) absent - nothing to do';
    return;
  end if;
  if v_md5 <> 'f028fd06e7b717877775137ceafb17dc' then
    raise exception 'onb1a_rollback_refused: public.link_opportunity_company(uuid,uuid) is not the reviewed post-state' using errcode = 'P0001';
  end if;
  execute 'drop function public.link_opportunity_company(uuid,uuid)';
  if to_regprocedure('public.link_opportunity_company(uuid,uuid)') is not null then
    raise exception 'onb1a_rollback_postcondition_failed: function still present' using errcode = 'P0001';
  end if;
end
$onb1a_rb$;