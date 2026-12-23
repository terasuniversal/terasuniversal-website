-- SF-UX02 D1 M-D1a: staff_module_catalog row 'sponsorships' (catalog only; no user grant, no backfill).
-- Approval: OWNER GO D1-G2 LOCAL (as-received 5cd8cbd4) - LOCAL FILE ONLY until a separate GO-Staging / GO-Prod.
-- Design: D1 v1.1 section 4 (M-D1a) + v1.2.1 a5cbb886. Production pins: D1-G1 baseline 75522259.
-- Preconditions: app.can_module is the reviewed state (Prod 50ea917f); the catalog row is absent or already the
--   reviewed post-state (re-run = no-op). Anything else = STOP.
-- Rollback: docs/security/crm-rbac/20261215120000_sfux02_d1a_sponsorships_catalog.rollback.sql.

set local lock_timeout = '5s';

do $d1a_pre$
begin
  if md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure)) <> '50ea917fdb67c57330874adebe94af76' then
    raise exception 'd1a_precondition_failed: app.can_module is not the reviewed state' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff_module_catalog c
             where c.module_key = 'sponsorships'
               and (c.label, c.group_key, c.min_role::text, c.is_active) is distinct from ('Sponsorships', 'sales', 'editor', true)) then
    raise exception 'd1a_precondition_failed: sponsorships catalog row exists with a different definition' using errcode = 'P0001';
  end if;
end
$d1a_pre$;

insert into public.staff_module_catalog (module_key, label, group_key, min_role, is_active)
values ('sponsorships', 'Sponsorships', 'sales', 'editor', true)
on conflict (module_key) do nothing;

do $d1a_post$
begin
  if (select count(*) from public.staff_module_catalog c
      where c.module_key = 'sponsorships' and c.label = 'Sponsorships' and c.group_key = 'sales'
        and c.min_role = 'editor' and c.is_active) <> 1 then
    raise exception 'd1a_postcondition_failed: sponsorships catalog row' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff_module_access a where a.module_key = 'sponsorships') then
    raise exception 'd1a_postcondition_failed: unexpected sponsorships grants (no backfill allowed)' using errcode = 'P0001';
  end if;
end
$d1a_post$;