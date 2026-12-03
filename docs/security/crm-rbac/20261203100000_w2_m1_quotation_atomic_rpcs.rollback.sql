-- Rollback of 20261203100000_w2_m1_quotation_atomic_rpcs (SF-FT02 W2-M1), as approved in the W2 design (section 6).
-- Drops trg_guard_quotation_lifecycle and trg_guard_quotation_item_draft_only (quotation items and status are again
-- governed by RLS alone, as before W2) and revokes EXECUTE on the four RPCs from authenticated. Forward-only by design:
-- the request ledger public.sales_quotation_requests and the functions stay, with no client privilege (CLAUDE.md 11.5).
-- Run as ONE transaction as postgres, AFTER the application rollback (the W2 application calls these RPCs) and after
-- the W2-M2 rollback (W2-M2 calls app.quotation_assert_items_consistent). Refuses with nothing changed otherwise.
set local lock_timeout = '5s';

do $rb$
begin
  if (select count(*) from pg_trigger where tgname in ('trg_guard_quotation_lifecycle', 'trg_guard_quotation_item_draft_only')) <> 2
     or md5(pg_get_functiondef('public.accept_quotation_unguarded(uuid)'::regprocedure)) <> 'a60e0633611c98b9606afd4676b8121b' then
    raise exception 'w2_m1_rollback_refused: W2-M1 triggers not in place, or W2-M2 not rolled back first - nothing changed' using errcode = 'P0001';
  end if;
end;
$rb$;

drop trigger trg_guard_quotation_lifecycle on public.sales_quotations;
drop trigger trg_guard_quotation_item_draft_only on public.sales_quotation_items;
revoke execute on function public.create_quotation_with_items(uuid,jsonb,jsonb,uuid) from authenticated;
revoke execute on function public.replace_quotation_draft(uuid,jsonb,jsonb,timestamptz) from authenticated;
revoke execute on function public.create_quotation_revision(uuid,uuid) from authenticated;
revoke execute on function public.mark_quotation_sent(uuid) from authenticated;

do $rb$
begin
  if exists (select 1 from pg_trigger where tgname in ('trg_guard_quotation_lifecycle', 'trg_guard_quotation_item_draft_only'))
     or has_function_privilege('anon', 'public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.replace_quotation_draft(uuid,jsonb,jsonb,timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.replace_quotation_draft(uuid,jsonb,jsonb,timestamptz)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.replace_quotation_draft(uuid,jsonb,jsonb,timestamptz)', 'EXECUTE')
     or has_function_privilege('anon', 'public.create_quotation_revision(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.create_quotation_revision(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.create_quotation_revision(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_quotation_sent(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.mark_quotation_sent(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.mark_quotation_sent(uuid)', 'EXECUTE') then
    raise exception 'w2_m1_rollback_failed: a trigger or a client EXECUTE remains' using errcode = 'P0001';
  end if;
end;
$rb$;
