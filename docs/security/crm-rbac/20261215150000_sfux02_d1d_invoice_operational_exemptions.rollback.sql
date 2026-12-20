-- Rollback for M-D1d (20261215150000_sfux02_d1d_invoice_operational_exemptions). First in the reverse order (d -> a).
-- Fail-closed (CLAUDE.md section 11 rule 5): refuses while any exemption row exists, active or revoked (audit history;
-- export + Owner sign-off first, never a forced drop).
set local lock_timeout = '5s';
do $d1d_rb$
begin
  -- Nested IF, not AND: PL/pgSQL plans the EXISTS when the statement first runs, so the table check must come first
  -- (a re-run after a completed rollback, when the table is gone, is a no-op).
  if to_regclass('public.invoice_operational_exemptions') is not null then
    if exists (select 1 from public.invoice_operational_exemptions) then
      raise exception 'd1d_rollback_refused: invoice_operational_exemptions has rows' using errcode = 'P0001';
    end if;
  end if;
  drop function if exists public.grant_operational_exemption(uuid, text, text, uuid);
  drop function if exists public.revoke_operational_exemption(uuid, text);
  drop table if exists public.invoice_operational_exemptions;
  if to_regclass('public.invoice_operational_exemptions') is not null
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                and p.proname in ('grant_operational_exemption', 'revoke_operational_exemption')) then
    raise exception 'd1d_rollback_failed: D1d objects remain' using errcode = 'P0001';
  end if;
end
$d1d_rb$;
