-- Rollback of 20261203120000_w2_m3_is_test_propagation_audit (SF-FT02 W2-M3).
-- Restores app.propagate_lead_is_test (e816b227) and app.propagate_opportunity_is_test (7d8d2862) exactly: the is_test
-- cascade runs again without audit rows. Run as ONE transaction as postgres. Refuses with nothing changed unless both
-- W2-M3 definitions are in place. Audit rows already written stay (audit_logs is append-only).
set local lock_timeout = '5s';

do $rb$
begin
  if md5(pg_get_functiondef('app.propagate_lead_is_test()'::regprocedure)) <> '1ec8fdd88a6a59eb1ac2d4430e4866a1'
     or md5(pg_get_functiondef('app.propagate_opportunity_is_test()'::regprocedure)) <> 'a77ca03657c94ca2e7550d7225c18d88' then
    raise exception 'w2_m3_rollback_refused: the W2-M3 definitions are not in place - nothing changed' using errcode = 'P0001';
  end if;
end;
$rb$;

CREATE OR REPLACE FUNCTION app.propagate_lead_is_test()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if old.is_test is distinct from new.is_test then
    update public.sales_opportunities
    set is_test = new.is_test
    where lead_metadata_id = old.id;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.propagate_opportunity_is_test()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if old.is_test is distinct from new.is_test then
    update public.sales_quotations
    set is_test = new.is_test
    where opportunity_id = old.id;
  end if;
  return new;
end;
$function$;

do $rb$
begin
  if md5(pg_get_functiondef('app.propagate_lead_is_test()'::regprocedure)) <> 'e816b227a4b1012b9c571c6dbf56f302'
     or md5(pg_get_functiondef('app.propagate_opportunity_is_test()'::regprocedure)) <> '7d8d286294c1e34d5374a3b3897b341d'
     or has_function_privilege('anon', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('service_role', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('anon', 'app.propagate_opportunity_is_test()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app.propagate_opportunity_is_test()', 'EXECUTE')
     or has_function_privilege('service_role', 'app.propagate_opportunity_is_test()', 'EXECUTE') then
    raise exception 'w2_m3_rollback_failed: unexpected definition or ACL after the restore' using errcode = 'P0001';
  end if;
end;
$rb$;
