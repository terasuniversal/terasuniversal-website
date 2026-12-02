-- SF-FT02 W1 B1 (O-1): marking a lead as test data is audited.
-- Approval: OWNER-CRM-SF-FT02-20261202 (W1 B1). LOCAL AND DOCKER ONLY until a separate GO.
-- Before: public.mark_lead_test_unguarded (Super Admin only, reached through public.mark_lead_test) flipped
-- sales_lead_metadata.is_test - which hides the lead and, through trg_lead_is_test_propagate, its opportunity and
-- quotation chain from every report and export - with no audit row and no timeline entry (sales_lead_metadata has no
-- audit trigger, SF-08).
-- After: the same function, in the same transaction as the update, writes one audit_logs row through
-- public.log_event_as_service with the verified caller (auth.uid()) as actor. If the audit write fails (for example
-- no authenticated caller) the whole call fails and nothing changes (fail closed). Signature, SECURITY DEFINER,
-- search_path, guard, error codes and ACL are unchanged; CREATE OR REPLACE keeps owner and grants. No grant to
-- log_event / log_event_as_service is added: they stay service_role / postgres only.

set local lock_timeout = '5s';

-- Pre-state pin: the function and its audit dependency must be exactly the reviewed definitions
-- (md5(pg_get_functiondef), identical on Production and Staging, 2 Dec 2026).
do $o1_pre$
begin
  if to_regprocedure('public.mark_lead_test_unguarded(uuid,boolean)') is null
     or md5(pg_get_functiondef('public.mark_lead_test_unguarded(uuid,boolean)'::regprocedure)) <> '3637c045180110685c6f2b2f2994393c' then
    raise exception 'sfft02_o1_precondition_failed: mark_lead_test_unguarded is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)') is null
     or md5(pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure)) <> '940ba62720c4c97239a3e9d2e7c528ee' then
    raise exception 'sfft02_o1_precondition_failed: log_event_as_service is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE') then
    raise exception 'sfft02_o1_precondition_failed: log_event_as_service is executable by a client role - nothing changed' using errcode = 'P0001';
  end if;
end;
$o1_pre$;

CREATE OR REPLACE FUNCTION public.mark_lead_test_unguarded(p_lead_metadata_id uuid, p_is_test boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_previous boolean;
  v_new boolean := coalesce(p_is_test, false);
begin
  if app.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_lead_metadata_id is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  select is_test into v_previous from public.sales_lead_metadata where id = p_lead_metadata_id for update;
  update public.sales_lead_metadata
  set is_test = v_new,
      updated_at = now()
  where id = p_lead_metadata_id;
  if not found then
    raise exception 'lead_not_found' using errcode = 'P0001';
  end if;
  -- O-1: audited in the same transaction; log_event_as_service rejects a null actor (42501), which aborts the change.
  perform public.log_event_as_service(
    v_actor,
    (select email from public.profiles where id = v_actor),
    'update'::public.audit_action,
    'sales_lead_metadata',
    p_lead_metadata_id::text,
    case when v_new then 'Lead marked as test data' else 'Lead test-data mark removed' end,
    jsonb_build_object('is_test', v_new, 'previous_is_test', v_previous)
  );
end;
$function$;

-- Post-state pin: new definition, unchanged ACLs (no client role can call the unguarded function or the audit RPCs;
-- the guarded wrapper stays callable by authenticated only).
do $o1_post$
begin
  if md5(pg_get_functiondef('public.mark_lead_test_unguarded(uuid,boolean)'::regprocedure)) <> '1f23f6b6d5557f1b77d8a1b1584e7b8c' then
    raise exception 'sfft02_o1_postcondition_failed: unexpected mark_lead_test_unguarded definition' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_lead_test(uuid,boolean)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mark_lead_test(uuid,boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.log_event(public.audit_action,text,text,text,jsonb)', 'EXECUTE') then
    raise exception 'sfft02_o1_postcondition_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$o1_post$;
