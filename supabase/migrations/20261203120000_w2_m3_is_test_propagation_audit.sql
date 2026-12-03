-- SF-FT02 W2-M3: the is_test cascade is audited (O-SF-3).
-- Approval: OWNER-CRM-W2-LOCAL-20261203 (O-SF-3, D-W2-4 A; Website R1-5). LOCAL AND DOCKER ONLY until a separate GO.
-- Before: marking a lead (or an opportunity) as test data flipped is_test on its opportunities (or quotations) through
-- the AFTER UPDATE OF is_test row triggers, with no audit row for the rows that disappear from reports.
-- After: the same two trigger functions update exactly the same rows with exactly the same SET list (is_test only: no
-- amount, total, status or updated_at of any child changes) and, in the same transaction, when at least one child row
-- changed, write one audit_logs row through public.log_event_as_service with the verified caller (auth.uid()):
--   entity_type = the parent table, entity_id = the parent id,
--   metadata    = parent_id, is_test_old, is_test_new, child_table, child_count (the rows the update changed).
-- The triggers are FOR EACH ROW, so a lead with N opportunities writes 1 row for the lead plus 1 row for every
-- opportunity whose quotations changed (Website R1-5).
-- Fail closed: log_event_as_service refuses a NULL actor (42501, audit_actor_required) and the whole statement rolls
-- back. Maintenance SQL that flips is_test on a parent with children therefore needs a JWT caller; the only
-- application path today is mark_lead_test (Super Admin, always an actor).
-- search_path is now '' with fully qualified names. Owner, SECURITY DEFINER and ACL (no client EXECUTE) are unchanged.
-- Rollback restores e816b227 / 7d8d2862: docs/security/crm-rbac/20261203120000_w2_m3_is_test_propagation_audit.rollback.sql.

set local lock_timeout = '5s';

do $w2m3_pre$
begin
  if md5(pg_get_functiondef('app.propagate_lead_is_test()'::regprocedure)) <> 'e816b227a4b1012b9c571c6dbf56f302'
     or md5(pg_get_functiondef('app.propagate_opportunity_is_test()'::regprocedure)) <> '7d8d286294c1e34d5374a3b3897b341d' then
    raise exception 'w2_m3_precondition_failed: a propagate function is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure)) <> '940ba62720c4c97239a3e9d2e7c528ee' then
    raise exception 'w2_m3_precondition_failed: log_event_as_service is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger
      where (tgrelid = 'public.sales_lead_metadata'::regclass and tgname = 'trg_lead_is_test_propagate'
             and tgfoid = 'app.propagate_lead_is_test()'::regprocedure)
         or (tgrelid = 'public.sales_opportunities'::regclass and tgname = 'trg_opportunity_is_test_propagate'
             and tgfoid = 'app.propagate_opportunity_is_test()'::regprocedure)) <> 2 then
    raise exception 'w2_m3_precondition_failed: the is_test propagation triggers are not attached as reviewed - nothing changed' using errcode = 'P0001';
  end if;
end;
$w2m3_pre$;

CREATE OR REPLACE FUNCTION app.propagate_lead_is_test()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
  v_actor uuid;
begin
  if old.is_test is distinct from new.is_test then
    update public.sales_opportunities
    set is_test = new.is_test
    where lead_metadata_id = old.id;
    get diagnostics v_count = row_count;
    if v_count > 0 then
      v_actor := auth.uid();
      perform public.log_event_as_service(
        v_actor, (select p.email from public.profiles p where p.id = v_actor), 'update'::public.audit_action,
        'sales_lead_metadata', old.id::text, 'is_test propagated from lead to opportunities',
        jsonb_build_object('parent_id', old.id, 'is_test_old', old.is_test, 'is_test_new', new.is_test,
          'child_table', 'sales_opportunities', 'child_count', v_count));
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.propagate_opportunity_is_test()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
  v_actor uuid;
begin
  if old.is_test is distinct from new.is_test then
    update public.sales_quotations
    set is_test = new.is_test
    where opportunity_id = old.id;
    get diagnostics v_count = row_count;
    if v_count > 0 then
      v_actor := auth.uid();
      perform public.log_event_as_service(
        v_actor, (select p.email from public.profiles p where p.id = v_actor), 'update'::public.audit_action,
        'sales_opportunities', old.id::text, 'is_test propagated from opportunity to quotations',
        jsonb_build_object('parent_id', old.id, 'is_test_old', old.is_test, 'is_test_new', new.is_test,
          'child_table', 'sales_quotations', 'child_count', v_count));
    end if;
  end if;
  return new;
end;
$function$;

do $w2m3_post$
begin
  if md5(pg_get_functiondef('app.propagate_lead_is_test()'::regprocedure)) <> '1ec8fdd88a6a59eb1ac2d4430e4866a1'
     or md5(pg_get_functiondef('app.propagate_opportunity_is_test()'::regprocedure)) <> 'a77ca03657c94ca2e7550d7225c18d88' then
    raise exception 'w2_m3_postcondition_failed: unexpected propagate definition' using errcode = 'P0001';
  end if;
  if has_function_privilege('anon', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('service_role', 'app.propagate_lead_is_test()', 'EXECUTE')
     or has_function_privilege('anon', 'app.propagate_opportunity_is_test()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app.propagate_opportunity_is_test()', 'EXECUTE')
     or has_function_privilege('service_role', 'app.propagate_opportunity_is_test()', 'EXECUTE') then
    raise exception 'w2_m3_postcondition_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$w2m3_post$;
