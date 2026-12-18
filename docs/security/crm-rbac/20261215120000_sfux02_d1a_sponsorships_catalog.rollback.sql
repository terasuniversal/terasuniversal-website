-- Rollback for M-D1a (20261215120000_sfux02_d1a_sponsorships_catalog). Fail-closed: refuses while any
-- staff_module_access row references 'sponsorships' (grants must be removed by Super Admin first).
set local lock_timeout = '5s';
do $d1a_rb$
begin
  if exists (select 1 from public.staff_module_access a where a.module_key = 'sponsorships') then
    raise exception 'd1a_rollback_refused: sponsorships grants exist' using errcode = 'P0001';
  end if;
  delete from public.staff_module_catalog where module_key = 'sponsorships';
  if exists (select 1 from public.staff_module_catalog where module_key = 'sponsorships') then
    raise exception 'd1a_rollback_failed' using errcode = 'P0001';
  end if;
end
$d1a_rb$;